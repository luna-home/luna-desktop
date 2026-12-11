import { expect, test, type Page } from '@playwright/test'

import { launchApp } from './app'
import { hasNotesApi, notesStack } from './notes-api'

// The notes service against a local notes-api with test issuer (../notes-api/tool/dev-stack.ts).
// The app signs in at that issuer (launchApp stubs the browser with a fetch of the authorize URL:
// the test issuer redirects at once to the app's loopback callback); notes uses the app's token.
test.skip(!hasNotesApi, 'needs ../notes-api with dependencies installed')

const heading = (page: Page) => page.locator('.page-head__title')
const lane = (page: Page, name: string) => page.locator(`[data-lane="${name}"] .note-card`)

async function cardColumn(api: (path: string) => Promise<Response>, title: string) {
  const { cards } = (await (await api('/cards')).json()) as {
    cards: { title: string; column: string | null }[]
  }
  return cards.find((c) => c.title === title)?.column
}

test('notes: app login, new card, drag and drop, live change, offline read-only, archive, delete', async () => {
  test.setTimeout(120_000)
  const stack = await notesStack()
  const { page, close } = await launchApp({
    env: { NOTES_API_URL: stack.apiUrl },
    issuer: stack.issuer,
  })
  try {
    // Signed in to the app: the board opens without a login of its own, and has no ABMELDEN.
    await page.locator('.lc-tile', { hasText: 'Notizen' }).click()
    await expect(heading(page)).toHaveText('Tafel')
    await expect(page.getByRole('button', { name: 'Abmelden' })).toHaveCount(0)

    // NEUE KARTE lands on top of NEU.
    await page.getByRole('button', { name: 'Neue Karte' }).click()
    await expect(heading(page)).toHaveText('Neue Karte')
    await page.getByLabel('Titel').fill('E2E Karte')
    await page.getByLabel('Notiz').fill('- erster Punkt')
    await page.getByRole('button', { name: 'Pfirsich' }).click()
    await page.getByRole('button', { name: 'Speichern' }).click()
    await expect(heading(page)).toHaveText('Tafel')
    await expect(lane(page, 'new')).toHaveText([/E2E Karte/])

    // Drag and drop into BEARBEITUNG; the server knows the new column.
    await lane(page, 'new').first().dragTo(page.locator('[data-lane="doing"]'))
    await expect(lane(page, 'doing')).toHaveText([/E2E Karte/])
    await expect.poll(() => cardColumn(stack.api, 'E2E Karte')).toBe('doing')

    // Another device adds a card: it shows up through the poll.
    await stack.api('/cards', { method: 'POST', json: { title: 'Vom Handy', column: 'blocked' } })
    await expect(lane(page, 'blocked')).toHaveText([/Vom Handy/], { timeout: 20_000 })

    // Server gone: red alert, the last board stays readable without links.
    await stack.stop()
    await expect(page.getByText('Notizen offline')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.lc-panel')).toHaveClass(/lc-red-alert/)
    await expect(lane(page, 'doing')).toHaveText([/E2E Karte/])
    await expect(page.locator('a.note-card')).toHaveCount(0)

    // Back again, but the restart forgot every login: the app asks for a new one and returns to
    // the board afterwards, the cards are still there.
    await stack.start()
    await page.getByRole('button', { name: 'Erneut prüfen' }).click()
    await expect(page.locator('.login__failure')).toContainText('Anmeldung abgelaufen', {
      timeout: 20_000,
    })
    await page.getByRole('button', { name: 'Anmelden' }).click()
    await expect(heading(page)).toHaveText('Tafel')
    await expect(lane(page, 'doing')).toHaveText([/E2E Karte/])

    // Archive from the card page, then delete in the archive with two taps.
    await lane(page, 'doing').first().click()
    await expect(page.getByLabel('Titel')).toHaveValue('E2E Karte')
    await page.locator('.lc-tile', { hasText: '01-ARC' }).click()
    await expect(heading(page)).toHaveText('Tafel')
    await expect(lane(page, 'doing')).toHaveCount(0)
    await page.getByRole('button', { name: 'Archiv' }).click()
    await expect(heading(page)).toHaveText('Archiv')
    await expect(page.locator('.archive-item')).toHaveCount(1)
    await page.getByRole('button', { name: 'Löschen', exact: true }).click()
    await expect(page.locator('.archive-item')).toHaveCount(1)
    await page.getByRole('button', { name: 'Löschen bestätigen' }).click()
    await expect(page.locator('.archive-item')).toHaveCount(0)
    await expect(page.getByText('Archiv leer')).toBeVisible()
  } finally {
    await close()
    await stack.dispose()
  }
})
