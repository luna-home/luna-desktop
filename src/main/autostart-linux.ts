/**
 * Autostart on Linux: Electron's `setLoginItemSettings` does nothing there, so the login item is
 * an XDG autostart entry, `$XDG_CONFIG_HOME/autostart/<name>.desktop` (default `~/.config`).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import type { LoginItems } from './app-settings'

export interface XdgAutostartOptions {
  /** Desktop file name without `.desktop`. */
  name: string
  /** Shown by session managers that list autostart entries. */
  title: string
  execPath: string
  args: string[]
  env?: NodeJS.ProcessEnv
}

/** The autostart directory as the XDG Base Directory spec defines it; relative values are ignored. */
export function autostartDir(env: NodeJS.ProcessEnv = process.env): string {
  const configHome = env.XDG_CONFIG_HOME
  const base = configHome?.startsWith('/') ? configHome : join(homedir(), '.config')
  return join(base, 'autostart')
}

/** Quotes an `Exec` argument per the Desktop Entry spec when it holds reserved characters. */
export function quoteExecArg(arg: string): string {
  if (!/[\s"'\\><~|&;$*?#()`]/.test(arg)) return arg
  return `"${arg.replace(/(["`$\\])/g, '\\$1')}"`
}

export function desktopEntry(options: Omit<XdgAutostartOptions, 'name' | 'env'>): string {
  const exec = [options.execPath, ...options.args].map(quoteExecArg).join(' ')
  return [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${options.title}`,
    `Exec=${exec}`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n')
}

export function xdgLoginItems(options: XdgAutostartOptions): LoginItems {
  const dir = autostartDir(options.env)
  const file = join(dir, `${options.name}.desktop`)
  return {
    get: () => ({ openAtLogin: existsSync(file) }),
    set: (enabled) => {
      if (!enabled) return rmSync(file, { force: true })
      mkdirSync(dir, { recursive: true })
      writeFileSync(file, desktopEntry(options))
    },
  }
}

/** Desktop file name of the login item, without `.desktop`. */
export const AUTOSTART_NAME = 'luna-desktop'
/** Login item written by the app under its former name (Tricorder 1.0.x). */
export const LEGACY_AUTOSTART_NAME = 'tricorder'

/**
 * Removes the Tricorder login item when the app adopts its settings, so the old app does not
 * start next to the new one. Only a file whose `Exec=` starts a `tricorder` binary is removed;
 * anything else under that name was not written by the app. True when a file was removed.
 */
export function removeLegacyAutostart(env: NodeJS.ProcessEnv = process.env): boolean {
  const file = join(autostartDir(env), `${LEGACY_AUTOSTART_NAME}.desktop`)
  let content: string
  try {
    content = readFileSync(file, 'utf8')
  } catch {
    return false
  }
  const exec = /^Exec=(.*)$/m.exec(content)?.[1] ?? ''
  if (!/(^|[/"\s])tricorder("|\s|$)/i.test(exec)) return false
  rmSync(file, { force: true })
  return true
}
