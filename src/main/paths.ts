import { constants, copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import type { AppEnv } from './app-env'

/** Name of the userData folder of `pnpm dev`, so dev never shares settings with the installed app. */
export const DEV_USER_DATA_NAME = 'LUNA Desktop Dev'

/**
 * userData folders of the app's former identity (Tricorder), most likely first: `Tricorder` is
 * the packaged app 1.0.x, `tricorder` its package name. On a case-insensitive file system both
 * name the same folder.
 */
export const LEGACY_USER_DATA_NAMES = {
  packaged: ['Tricorder', 'tricorder'],
  dev: ['Tricorder Dev'],
} as const

const USER_DATA_ARG = '--user-data-dir='
const SETTINGS_FILE = 'settings.json'

/**
 * userData directory, or `undefined` for Electron's default. Order: env `TRICORDER_USER_DATA`,
 * then `--user-data-dir=<dir>`, then a separate dev folder when not packaged.
 */
export function resolveUserData(options: {
  env: Partial<Pick<AppEnv, 'TRICORDER_USER_DATA'>>
  argv: readonly string[]
  isPackaged: boolean
  appData: string
}): string | undefined {
  const fromEnv = options.env.TRICORDER_USER_DATA
  if (fromEnv) return fromEnv
  const fromArg = options.argv
    .find((arg) => arg.startsWith(USER_DATA_ARG))
    ?.slice(USER_DATA_ARG.length)
  if (fromArg) return resolve(fromArg)
  if (!options.isPackaged) return join(options.appData, DEV_USER_DATA_NAME)
  return undefined
}

/**
 * Folders to take `settings.json` from on the first start under the new identity. Empty when the
 * env or `--user-data-dir` chose the folder: an explicit folder never inherits anything.
 */
export function legacyUserDataCandidates(options: {
  env: Partial<Pick<AppEnv, 'TRICORDER_USER_DATA'>>
  argv: readonly string[]
  isPackaged: boolean
  appData: string
}): string[] {
  if (options.env.TRICORDER_USER_DATA) return []
  if (options.argv.some((arg) => arg.startsWith(USER_DATA_ARG))) return []
  const names = options.isPackaged ? LEGACY_USER_DATA_NAMES.packaged : LEGACY_USER_DATA_NAMES.dev
  return names.map((name) => join(options.appData, name))
}

export type AdoptResult = { kind: 'adopted'; from: string } | { kind: 'present' } | { kind: 'none' }

/**
 * Copies `settings.json` from the first candidate that has one into `userData`, unless
 * `userData` already has its own. Never overwrites and never touches the old file. Secrets are
 * left behind: `safeStorage` ties them to the old app name, so they could not be decrypted.
 */
export function adoptLegacySettings(userData: string, candidates: readonly string[]): AdoptResult {
  const target = join(userData, SETTINGS_FILE)
  if (existsSync(target)) return { kind: 'present' }
  const from = candidates.find((dir) => existsSync(join(dir, SETTINGS_FILE)))
  if (!from) return { kind: 'none' }
  mkdirSync(userData, { recursive: true })
  try {
    copyFileSync(join(from, SETTINGS_FILE), target, constants.COPYFILE_EXCL)
  } catch (error) {
    // A second instance won the race: its copy is just as good.
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return { kind: 'present' }
    throw error
  }
  return { kind: 'adopted', from }
}

/** True when the app was started by the login item (autostart): stay in the tray. */
export function startedHidden(argv: readonly string[], openedAtLogin: boolean): boolean {
  return openedAtLogin || argv.includes(HIDDEN_ARG)
}

/** Passed by the Windows and Linux login items; macOS reports `wasOpenedAtLogin` instead. */
export const HIDDEN_ARG = '--hidden'
