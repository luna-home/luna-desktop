import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { chooseTheme, launchApp, logbuchCli } from './app'
import { hasNotesApi, notesStack } from './notes-api'

// The second look (docs/plan-portal-theme.md): chosen in the avatar menu, stored in settings.json,
// so a restart opens in the same look before the first paint, the login page included.

const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme)

test('theme: switch to portal in the avatar menu, keep it across a restart, switch back', async () => {
  const testInfo = test.info()
  // One userData for both launches; launchApp's own temp dir is removed on close.
  const userData = mkdtempSync(join(tmpdir(), 'tricorder-e2e-theme-'))
  const env = { TRICORDER_USER_DATA: userData }
  try {
    const first = await launchApp({
      env,
      seed: (db) => logbuchCli(db, 'merk', 'Portal', 'Look gewechselt', '--projekt', 'luna'),
    })
    try {
      const page = await first.app.firstWindow()
      await expect(page.locator('.lc-panel')).toBeVisible()
      expect(await theme(page)).toBe('console')

      await chooseTheme(page, 'Portal')
      await expect(page.locator('.portal-shell')).toBeVisible()
      expect(await theme(page)).toBe('portal')

      // Navigation runs through the header pills; the page content is the same.
      await page.locator('.portal-shell__nav-item', { hasText: 'Logbuch' }).click()
      await expect(page.locator('.page-head__title')).toHaveText('Wo war ich')
    } finally {
      await first.close()
    }

    // Without a login server: the login page is a yellow alert in the portal frame.
    const signedOut = await launchApp({ env, issuer: '', signedIn: false })
    try {
      const page = signedOut.page
      await expect(page.locator('.portal-shell')).toHaveAttribute('data-mode', 'yellow-alert')
      await expect(page.locator('.login')).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('portal-login-alert.png') })
    } finally {
      await signedOut.close()
    }

    const second = await launchApp({ env })
    try {
      const page = second.page
      await expect(page.locator('.portal-shell')).toBeVisible()
      expect(await theme(page)).toBe('portal')
      await page.locator('.account__avatar').click()
      await expect(page.getByRole('menuitemradio', { name: 'Portal' })).toHaveAttribute(
        'aria-checked',
        'true',
      )
      await page.getByRole('menuitemradio', { name: 'Konsole' }).click()
      await expect(page.locator('.lc-panel')).toBeVisible()
      expect(await theme(page)).toBe('console')
    } finally {
      await second.close()
    }
  } finally {
    rmSync(userData, { recursive: true, force: true })
  }
})

test('theme: the notes board in the portal look', async () => {
  const testInfo = test.info()
  test.skip(!hasNotesApi, 'needs ../notes-api with dependencies installed')
  test.setTimeout(90_000)
  const stack = await notesStack()
  const { page, close } = await launchApp({
    env: { NOTES_API_URL: stack.apiUrl },
    issuer: stack.issuer,
  })
  try {
    // Cards first (as the test user, like another device): the board's first fetch shows them,
    // without waiting for its poll, which pauses while the window is hidden.
    for (const [title, column, color] of [
      ['Portal-Theme bauen', 'doing', 'orange'],
      ['Screenshots prüfen', 'new', 'peach'],
      ['Keycloak-Theme', 'blocked', 'mauve'],
    ] as const) {
      const created = await stack.api('/cards', { method: 'POST', json: { title, column, color } })
      expect(created.ok, await created.clone().text()).toBe(true)
    }
    const info = await stack.api('/cards', {
      method: 'POST',
      json: { title: 'Portal ist das zweite Design', kind: 'info', color: 'lavender' },
    })
    expect(info.ok, await info.clone().text()).toBe(true)
    await chooseTheme(page, 'Portal')
    await expect(page.locator('.portal-shell')).toBeVisible()

    await page.locator('.portal-shell__nav-item', { hasText: 'Notizen' }).click()
    await expect(page.locator('.page-head__title')).toHaveText('Tafel')

    await expect(page.locator('[data-lane="blocked"] .note-card')).toHaveText([/Keycloak/])
    await page.screenshot({ path: testInfo.outputPath('portal-notes-board.png') })

    await page.getByRole('button', { name: 'Neue Karte' }).click()
    await expect(page.locator('.page-head__title')).toHaveText('Neue Karte')
    await page.screenshot({ path: testInfo.outputPath('portal-notes-form.png') })
  } finally {
    await close()
    await stack.dispose()
  }
})
