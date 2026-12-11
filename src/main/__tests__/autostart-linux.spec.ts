import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { applyLoginItem } from '../app-settings'
import {
  AUTOSTART_NAME,
  autostartDir,
  desktopEntry,
  quoteExecArg,
  removeLegacyAutostart,
  xdgLoginItems,
} from '../autostart-linux'
import { tempDir } from './helpers'

describe('xdg autostart', () => {
  const temp = tempDir()
  afterEach(() => temp.cleanup())

  const items = () =>
    xdgLoginItems({
      name: AUTOSTART_NAME,
      title: 'LUNA Desktop',
      execPath: '/opt/LUNA Desktop/luna-desktop',
      args: ['--hidden'],
      env: { XDG_CONFIG_HOME: temp.dir },
    })
  const file = () => join(temp.dir, 'autostart', 'luna-desktop.desktop')

  it('writes and removes the desktop file, and applyLoginItem sees the change', () => {
    expect(items().get().openAtLogin).toBe(false)

    applyLoginItem(items(), true)
    expect(readFileSync(file(), 'utf8')).toBe(
      [
        '[Desktop Entry]',
        'Type=Application',
        'Name=LUNA Desktop',
        'Exec="/opt/LUNA Desktop/luna-desktop" --hidden',
        'Terminal=false',
        'X-GNOME-Autostart-enabled=true',
        '',
      ].join('\n'),
    )
    expect(items().get().openAtLogin).toBe(true)

    applyLoginItem(items(), false)
    expect(existsSync(file())).toBe(false)
    // Removing an absent entry is fine.
    items().set(false)
  })

  it('removes the Tricorder login item, but only one that starts the Tricorder', () => {
    const env = { XDG_CONFIG_HOME: temp.dir }
    const legacy = join(temp.dir, 'autostart', 'tricorder.desktop')
    const write = (exec: string) => {
      mkdirSync(join(temp.dir, 'autostart'), { recursive: true })
      writeFileSync(legacy, desktopEntry({ title: 'Tricorder', execPath: exec, args: ['--hidden'] }))
    }

    expect(removeLegacyAutostart(env)).toBe(false)

    write('/opt/Tricorder/tricorder')
    expect(removeLegacyAutostart(env)).toBe(true)
    expect(existsSync(legacy)).toBe(false)

    write('/home/a b/Tricorder/tricorder')
    expect(removeLegacyAutostart(env)).toBe(true)

    write('/usr/bin/something-else')
    expect(removeLegacyAutostart(env)).toBe(false)
    expect(existsSync(legacy)).toBe(true)

    write('/opt/tricorder-tools/run')
    expect(removeLegacyAutostart(env)).toBe(false)
  })

  it('falls back to ~/.config without or with a relative XDG_CONFIG_HOME', () => {
    const fallback = join(homedir(), '.config', 'autostart')
    expect(autostartDir({})).toBe(fallback)
    expect(autostartDir({ XDG_CONFIG_HOME: '' })).toBe(fallback)
    expect(autostartDir({ XDG_CONFIG_HOME: 'relative/dir' })).toBe(fallback)
    expect(autostartDir({ XDG_CONFIG_HOME: '/x/y' })).toBe('/x/y/autostart')
  })

  it('quotes Exec arguments with reserved characters', () => {
    expect(quoteExecArg('/opt/Tricorder/tricorder')).toBe('/opt/Tricorder/tricorder')
    expect(quoteExecArg('/home/a b/tricorder')).toBe('"/home/a b/tricorder"')
    expect(quoteExecArg('/x/$HOME"`\\')).toBe('"/x/\\$HOME\\"\\`\\\\"')
    expect(desktopEntry({ title: 'T', execPath: '/a b/t', args: ['--hidden'] })).toContain(
      'Exec="/a b/t" --hidden',
    )
  })
})
