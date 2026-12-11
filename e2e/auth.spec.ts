import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { launchApp } from './app'
import { startTestIssuer } from './test-issuer'

// The app's mandatory login (openspec/changes/app-login-avatar) against the test issuer: the
// browser is a fetch of the authorize URL, the issuer redirects at once to the loopback.

const avatar = (page: Page) => page.locator('.account__avatar')
const loginTitle = (page: Page) => page.locator('.login .page-head__title')
const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme)

async function withUserData(run: (env: Record<string, string>) => Promise<void>) {
  const userData = mkdtempSync(join(tmpdir(), 'luna-desktop-e2e-auth-'))
  try {
    await run({ TRICORDER_USER_DATA: userData })
  } finally {
    rmSync(userData, { recursive: true, force: true })
  }
}

test('auth: login page, sign in, stay signed in, theme in the menu, sign out', async () => {
  test.setTimeout(120_000)
  const issuer = await startTestIssuer()
  try {
    await withUserData(async (env) => {
      // First start: only the login page, no rail.
      const first = await launchApp({ env, issuer, signedIn: false })
      try {
        const page = first.page
        await expect(loginTitle(page)).toHaveText('Anmeldung')
        await expect(page.locator('.lc-nav')).toHaveCount(0)
        await expect(page.getByText(issuer.issuer)).toBeVisible()

        await page.getByRole('button', { name: 'Anmelden' }).click()
        await expect(avatar(page)).toHaveText('PK')
        await expect(page.locator('.lc-nav')).toHaveText(['Start', 'Logbuch', 'Ports', 'Notizen'])
        await expect(page.locator('.lc-tile').first()).toBeVisible()
      } finally {
        await first.close()
      }

      // Restart: still signed in, no login page.
      const second = await launchApp({ env, issuer, signedIn: false })
      try {
        const page = second.page
        await expect(avatar(page)).toHaveAccessibleName('Patrick Kuckelsberg')
        await expect(page.locator('.login')).toHaveCount(0)

        // The look is chosen in the avatar menu now.
        await avatar(page).click()
        const menu = page.getByRole('menu')
        await expect(menu).toContainText('tester@example.org')
        await menu.getByRole('menuitemradio', { name: 'Portal' }).click()
        await expect(page.locator('.portal-shell')).toBeVisible()
        expect(await theme(page)).toBe('portal')
        await expect(menu.getByRole('menuitemradio', { name: 'Portal' })).toHaveAttribute(
          'aria-checked',
          'true',
        )
        await page.keyboard.press('Escape')
        await expect(menu).toHaveCount(0)
        await expect(avatar(page)).toBeFocused()

        // Sign out: the login page, and the session at the issuer is ended.
        await avatar(page).click()
        await page.getByRole('menuitem', { name: 'Abmelden' }).click()
        await expect(loginTitle(page)).toHaveText('Anmeldung')
        await expect(avatar(page)).toHaveCount(0)
        expect(issuer.calls).toContain('POST /protocol/openid-connect/logout')
      } finally {
        await second.close()
      }

      // Restart after signing out: the login page again, in the stored look.
      const third = await launchApp({ env, issuer, signedIn: false })
      try {
        await expect(loginTitle(third.page)).toHaveText('Anmeldung')
        expect(await theme(third.page)).toBe('portal')
      } finally {
        await third.close()
      }
    })
  } finally {
    await issuer.close()
  }
})

test('auth: a login the server no longer knows shows ANMELDUNG ABGELAUFEN', async () => {
  test.setTimeout(90_000)
  const issuer = await startTestIssuer()
  try {
    await withUserData(async (env) => {
      const first = await launchApp({ env, issuer })
      await first.close()

      issuer.revokeAll()
      const second = await launchApp({ env, issuer, signedIn: false })
      try {
        const page = second.page
        await expect(page.locator('.login__failure')).toContainText('Anmeldung abgelaufen', {
          timeout: 15_000,
        })
        await expect(page.locator('.login__failure .lc-verbatim')).toContainText('invalid_grant')
        await expect(page.locator('.lc-nav')).toHaveCount(0)

        await page.getByRole('button', { name: 'Anmelden' }).click()
        await expect(avatar(page)).toBeVisible()
      } finally {
        await second.close()
      }
    })
  } finally {
    await issuer.close()
  }
})

test('auth: without a login server the login page is a yellow alert with a field', async () => {
  const issuer = await startTestIssuer()
  // An empty variable counts as unset; the build has no default in the test build.
  const { page, close } = await launchApp({ issuer: '', signedIn: false })
  try {
    await expect(page.locator('.lc-panel')).toHaveClass(/lc-yellow-alert/)
    await expect(page.getByText('Anmeldeserver fehlt')).toBeVisible()
    await page.getByLabel('Anmeldeserver').fill(issuer.issuer)
    await page.getByRole('button', { name: 'Speichern' }).click()
    await expect(page.locator('.lc-panel')).not.toHaveClass(/lc-yellow-alert/)
    await expect(page.getByText('aus den Einstellungen')).toBeVisible()
    await page.getByRole('button', { name: 'Anmelden' }).click()
    await expect(avatar(page)).toBeVisible()
  } finally {
    await close()
    await issuer.close()
  }
})
