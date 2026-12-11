import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, type ElectronApplication, expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from './app'
import {
  endAllOfflineSessions,
  endOfflineSession,
  hasNotesApi,
  keycloakApi,
  LOCAL_ISSUER,
  localKeycloakUp,
  offlineSessions,
} from './notes-api'

// The app login for real: the app signs in at the LOCAL Keycloak of ../notes-api (`pnpm kc:up`,
// realm kuckelsberg, client tricorder), notes-api (src/server.ts) accepts that token. The app's
// browser is replaced by Playwright's Chromium: shell.openExternal only records the URL, the test
// fills the Keycloak login form, Keycloak redirects to the app's loopback callback. Skipped
// without that Keycloak.
test.skip(!hasNotesApi, 'needs ../notes-api with dependencies installed')

type AuthGlobal = typeof globalThis & { authUrl?: string }

/** Replaces the system browser: remembers the last URL the app wanted to open. */
async function recordBrowser(app: ElectronApplication) {
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url: string) => {
      ;(globalThis as AuthGlobal).authUrl = url
    }
  })
}

/** Logs in at the Keycloak page the app opened, in a fresh browser context. */
async function keycloakLogin(app: ElectronApplication, browser: Browser, username: string) {
  let url: string | undefined
  await expect
    .poll(async () => (url = await app.evaluate(() => (globalThis as AuthGlobal).authUrl)))
    .toBeTruthy()
  await app.evaluate(() => delete (globalThis as AuthGlobal).authUrl)
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(url!)
  await page.locator('#username').fill(username)
  await page.locator('#password').fill('test')
  await page.locator('#kc-login').click()
  await expect(page.getByText('Anmeldung abgeschlossen')).toBeVisible()
  await context.close()
}

test('app login with Keycloak: notes, restart, ended in Keycloak, logout, no group', async () => {
  test.skip(!(await localKeycloakUp()), 'local Keycloak not running (pnpm kc:up in ../notes-api)')
  test.setTimeout(120_000)
  // The browser first: it fails without leaving a server or temp dir behind.
  const browser = await chromium.launch()
  const api = await keycloakApi()
  const userData = mkdtempSync(join(tmpdir(), 'tricorder-e2e-kc-userdata-'))
  const env = { NOTES_API_URL: api.apiUrl, TRICORDER_USER_DATA: userData }
  let launched: LaunchedApp | undefined
  const endTestSessions = () =>
    Promise.all(['tester', 'ohne'].map((username) => endAllOfflineSessions(username)))
  const start = async () => {
    launched = await launchApp({ env, issuer: LOCAL_ISSUER, signedIn: false })
    await recordBrowser(launched.app)
    return launched.page
  }
  const restart = async () => {
    const running = launched
    launched = undefined
    await running?.close()
    return start()
  }
  try {
    await endTestSessions()
    let page = await start()
    const heading = () => page.locator('.page-head__title')
    const avatar = () => page.locator('.account__avatar')

    // First start: the login page; sign in as a member of /luna/portal-users at the real Keycloak.
    await expect(page.locator('.login')).toBeVisible()
    await page.getByRole('button', { name: 'Anmelden' }).click()
    await keycloakLogin(launched!.app, browser, 'tester')
    // Name and email come from the scopes profile and email of the realm's client.
    await expect(avatar()).toHaveText('TN')
    await avatar().click()
    await expect(page.getByRole('menu')).toContainText('tester@example.test')
    await page.keyboard.press('Escape')
    await page.locator('.lc-tile', { hasText: 'Notizen' }).click()
    await expect(heading()).toHaveText('Tafel')

    await page.getByRole('button', { name: 'Neue Karte' }).click()
    await page.getByLabel('Titel').fill('Keycloak Karte')
    await page.getByRole('button', { name: 'Speichern' }).click()
    await expect(page.locator('[data-lane="new"] .note-card')).toHaveText([/Keycloak Karte/])

    // Restart with the same userData: the refresh token (offline_access) keeps the login.
    page = await restart()
    await expect(avatar()).toBeVisible()
    await page.locator('.lc-tile', { hasText: 'Notizen' }).click()
    await expect(heading()).toHaveText('Tafel')
    await expect(page.locator('[data-lane="new"] .note-card')).toHaveText([/Keycloak Karte/])

    // Ended in Keycloak (admin console, Users → Sessions → Sign out): the next refresh is refused.
    // The access token in memory lives on for up to 5 minutes, so the test restarts the app; the
    // check right after the start shows the login page with ANMELDUNG ABGELAUFEN.
    const sessions = await offlineSessions('tester')
    expect(sessions).toHaveLength(1)
    await endOfflineSession(sessions[0]!.id)
    page = await restart()
    await expect(page.locator('.login__failure')).toContainText('Anmeldung abgelaufen', {
      timeout: 20_000,
    })
    await page.getByRole('button', { name: 'Anmelden' }).click()
    await keycloakLogin(launched!.app, browser, 'tester')
    await expect(avatar()).toBeVisible()

    // Logout in the avatar menu ends the offline session in Keycloak too; then a user outside
    // the group: notes shows the yellow alert "no access", the app stays signed in.
    await avatar().click()
    await page.getByRole('menuitem', { name: 'Abmelden' }).click()
    await expect(page.locator('.login')).toBeVisible()
    await expect.poll(async () => (await offlineSessions('tester')).length).toBe(0)
    await page.getByRole('button', { name: 'Anmelden' }).click()
    await keycloakLogin(launched!.app, browser, 'ohne')
    await expect(avatar()).toBeVisible()
    await page.locator('.lc-nav', { hasText: 'Notizen' }).click()
    await expect(page.getByText('Notizen: Kein Zugriff')).toBeVisible({ timeout: 20_000 })
  } finally {
    await launched?.close()
    await endTestSessions().catch(() => {})
    await browser.close()
    await api.dispose()
    rmSync(userData, { recursive: true, force: true })
  }
})
