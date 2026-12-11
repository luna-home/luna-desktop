import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

import type { TricorderBridge } from '../src/shared/api'
import { startTestIssuer, type TestIssuer } from './test-issuer'

const CLI = resolve(__dirname, '../bin/logbuch')

export interface LaunchOptions {
  /** Runs before the app starts, e.g. to fill the database with {@link logbuchCli}. */
  seed?(dbPath: string): void
  env?: Record<string, string>
  /** System locale the main process sees (`--lang`). The e2e assertions are German by default. */
  lang?: string
  /**
   * Signs in before returning (default), through the real login: the browser is replaced by a
   * fetch of the authorize URL, which the issuer answers with a redirect to the app's loopback.
   * `false` leaves the app on the login page (the browser is replaced all the same).
   */
  signedIn?: boolean
  /**
   * Login server. Default: a fresh test issuer (e2e/test-issuer.ts), closed with the app. Pass
   * one to keep the login across a restart, or a URL (e.g. the issuer of notes-api's dev stack).
   */
  issuer?: TestIssuer | string
}

export interface LaunchedApp {
  app: ElectronApplication
  /** The main window; signed in unless `signedIn: false`. */
  page: Page
  /** The test issuer started for this app; absent when `issuer` was passed. */
  issuer?: TestIssuer
  /** Temp directory holding the test database and the app's userData. */
  dir: string
  /** `LOGBUCH_DB` of the app. The file only exists if `seed` created it. */
  dbPath: string
  close(): Promise<void>
}

/** Runs the Python CLI `bin/logbuch` against `dbPath` and returns its output. */
export function logbuchCli(dbPath: string, ...args: string[]): string {
  return execFileSync('python3', [CLI, ...args], {
    env: { ...process.env, LOGBUCH_DB: dbPath },
    encoding: 'utf8',
  })
}

/**
 * Replaces the system browser in the main process: `shell.openExternal` fetches the URL instead,
 * so a test issuer's authorize redirect lands at the app's loopback callback.
 */
export async function stubBrowser(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url: string) => {
      await (await fetch(url)).text()
    }
  })
}

/** Signs the app in (unless it already is, e.g. after a restart) and waits for the avatar. */
/** Opens the avatar menu and picks a look (`Konsole` or `Portal`), then closes the menu. */
export async function chooseTheme(page: Page, name: 'Konsole' | 'Portal') {
  await page.locator('.account__avatar').click()
  await page.getByRole('menuitemradio', { name }).click()
  await page.keyboard.press('Escape')
}

export async function signIn(page: Page): Promise<void> {
  await page.waitForFunction(() => 'tricorder' in window)
  const signedIn = await page.evaluate(async () => {
    const tricorder = (window as unknown as { tricorder: TricorderBridge }).tricorder
    const result = await tricorder.auth.state()
    return result.ok && result.data.state === 'signedIn'
  })
  if (!signedIn) {
    await page.evaluate(async () => {
      await (window as unknown as { tricorder: TricorderBridge }).tricorder.auth.login()
    })
  }
  await page.locator('.account__avatar').waitFor()
}

/**
 * Starts the built app against a fresh temp directory and a test login server, and signs in.
 * Never touches ~/.logbuch/logbuch.db, the real userData or a real Keycloak.
 */
export async function launchApp({
  seed,
  env = {},
  lang = 'de-DE',
  signedIn = true,
  issuer,
}: LaunchOptions = {}): Promise<LaunchedApp> {
  const ownIssuer = issuer === undefined ? await startTestIssuer() : undefined
  const issuerUrl = typeof issuer === 'string' ? issuer : (issuer ?? ownIssuer)!.issuer
  const dir = mkdtempSync(join(tmpdir(), 'tricorder-e2e-'))
  const dbPath = join(dir, 'logbuch.db')
  seed?.(dbPath)
  const baseEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && entry[0] !== 'ELECTRON_RUN_AS_NODE',
    ),
  )
  // Set explicitly, so values from .env.* (direnv) never leak into a test run; the notes service
  // has no server unless a test passes one.
  const app = await electron.launch({
    args: ['.', `--lang=${lang}`],
    env: {
      ...baseEnv,
      LOGBUCH_DB: dbPath,
      TRICORDER_USER_DATA: join(dir, 'userData'),
      NOTES_API_URL: '',
      LUNA_AUTH_ISSUER: issuerUrl,
      ...env,
    },
  })
  const close = async () => {
    await app.close()
    await ownIssuer?.close()
    rmSync(dir, { recursive: true, force: true })
  }
  try {
    await stubBrowser(app)
    const page = await app.firstWindow()
    if (signedIn) await signIn(page)
    return { app, page, issuer: ownIssuer, dir, dbPath, close }
  } catch (error) {
    await close()
    throw error
  }
}
