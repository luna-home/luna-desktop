import type { DOMWrapper, VueWrapper } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import { authStatus, installBridge, mountApp, serviceInfos, settle, TEST_USER } from './helpers'

const avatar = (wrapper: VueWrapper) => wrapper.find<HTMLButtonElement>('.account__avatar')
const menu = (wrapper: VueWrapper) => wrapper.find('[role="menu"]')
const items = (wrapper: VueWrapper) =>
  wrapper.findAll<HTMLElement>('[role^="menuitem"]').map((item) => item.text())

function item(wrapper: VueWrapper, text: string): DOMWrapper<HTMLElement> {
  const found = wrapper.findAll<HTMLElement>('[role^="menuitem"]').find((i) => i.text() === text)
  if (!found) throw new Error(`no menu item "${text}"`)
  return found
}

async function openMenu(wrapper: VueWrapper) {
  await avatar(wrapper).trigger('click')
  await settle()
}

describe('avatar', () => {
  it('shows the initials top right, with the full name as accessible name', async () => {
    installBridge()
    const { wrapper } = await mountApp('/')
    expect(avatar(wrapper).text()).toBe('PK')
    expect(avatar(wrapper).attributes('aria-label')).toBe('Patrick Kuckelsberg')
    expect(avatar(wrapper).attributes('aria-haspopup')).toBe('menu')
    expect(avatar(wrapper).attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('.app-shell').attributes('data-account')).toBe('true')
  })

  it('takes the user name when the token has no name', async () => {
    installBridge({
      auth: authStatus({
        user: { sub: 's', name: null, username: 'tester', email: null },
      }),
    })
    const { wrapper } = await mountApp('/')
    expect(avatar(wrapper).text()).toBe('T')
    expect(avatar(wrapper).attributes('aria-label')).toBe('tester')
  })

  it('is not there while signed out', async () => {
    installBridge({ auth: authStatus({ state: 'signedOut' }) })
    const { wrapper } = await mountApp('/')
    expect(avatar(wrapper).exists()).toBe(false)
    expect(wrapper.find('.app-shell').attributes('data-account')).toBeUndefined()
  })

  it('stays visible and usable in red alert', async () => {
    installBridge({ services: serviceInfos('error', { code: 'setupFailed', detail: 'boom' }) })
    const { wrapper } = await mountApp('/logbuch')
    expect(wrapper.find('.lc-panel').classes()).toContain('lc-red-alert')
    await openMenu(wrapper)
    expect(menu(wrapper).exists()).toBe(true)
  })

  it('sits in the header pill in the portal theme', async () => {
    installBridge({ theme: 'portal' })
    const { wrapper } = await mountApp('/')
    expect(wrapper.find('.portal-shell__meta .account__avatar').text()).toBe('PK')
    expect(wrapper.findAll('.account__avatar')).toHaveLength(1)
  })
})

describe('account menu', () => {
  it('opens with Enter on the focused first entry and closes with Escape back on the avatar', async () => {
    installBridge()
    const { wrapper } = await mountApp('/')
    avatar(wrapper).element.focus()
    // Enter on a focused button is a click.
    await avatar(wrapper).trigger('click')
    await settle()
    expect(avatar(wrapper).attributes('aria-expanded')).toBe('true')
    expect(document.activeElement?.textContent?.trim()).toBe('Konsole')

    await menu(wrapper).trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement?.textContent?.trim()).toBe('Portal')
    await menu(wrapper).trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement?.textContent?.trim()).toBe('Abmelden')
    await menu(wrapper).trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement?.textContent?.trim()).toBe('Konsole')

    await menu(wrapper).trigger('keydown', { key: 'Escape' })
    await settle()
    expect(menu(wrapper).exists()).toBe(false)
    expect(document.activeElement).toBe(avatar(wrapper).element)
  })

  it('opens with ArrowDown, closes on a second click and on a click outside', async () => {
    installBridge()
    const { wrapper } = await mountApp('/')
    await avatar(wrapper).trigger('keydown', { key: 'ArrowDown' })
    await settle()
    expect(menu(wrapper).exists()).toBe(true)
    await avatar(wrapper).trigger('click')
    await settle()
    expect(menu(wrapper).exists()).toBe(false)

    await openMenu(wrapper)
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await settle()
    expect(menu(wrapper).exists()).toBe(false)
    expect(document.activeElement).toBe(avatar(wrapper).element)
  })

  it('shows name and e-mail of the login, verbatim', async () => {
    installBridge()
    const { wrapper } = await mountApp('/')
    await openMenu(wrapper)
    const user = wrapper.find('.account-menu__user')
    expect(user.text()).toContain(TEST_USER.name)
    expect(user.text()).toContain(TEST_USER.email)
    expect(user.findAll('.lc-verbatim').length).toBeGreaterThanOrEqual(2)
    expect(items(wrapper)).toEqual(['Konsole', 'Portal', 'Abmelden'])
    expect(item(wrapper, 'Konsole').attributes('aria-checked')).toBe('true')
  })

  it('switches the look right away, stores it and keeps the menu open', async () => {
    const mock = installBridge()
    const { wrapper } = await mountApp('/')
    await openMenu(wrapper)
    await item(wrapper, 'Portal').trigger('click')
    await settle()
    expect(mock.appSettingsSet).toHaveBeenCalledWith({ theme: 'portal' })
    expect(document.documentElement.dataset.theme).toBe('portal')
    expect(wrapper.find('.portal-shell').exists()).toBe(true)
    expect(menu(wrapper).exists()).toBe(true)
    expect(item(wrapper, 'Portal').attributes('aria-checked')).toBe('true')
    expect(document.activeElement?.textContent?.trim()).toBe('Portal')
  })

  it('switches back and names the error when storing fails', async () => {
    const mock = installBridge()
    mock.appSettingsSet.mockResolvedValue({
      ok: false,
      error: { code: 'failed', message: 'EACCES settings.json' },
    })
    const { wrapper } = await mountApp('/')
    await openMenu(wrapper)
    await item(wrapper, 'Portal').trigger('click')
    await settle()
    expect(document.documentElement.dataset.theme).toBe('console')
    expect(wrapper.find('.lc-panel').exists()).toBe(true)
    const error = menu(wrapper).find('[role="alert"]')
    expect(error.text()).toContain('Design nicht gespeichert')
    expect(error.text()).toContain('Dienst meldet einen Fehler')
    expect(error.find('.lc-verbatim').text()).toBe('EACCES settings.json')
  })

  it('START has no DESIGN row any more', async () => {
    installBridge()
    const { wrapper } = await mountApp('/')
    expect(wrapper.text()).not.toContain('Design')
    expect(wrapper.find('.home__design').exists()).toBe(false)
  })

  it('ABMELDEN closes the menu and shows the login page', async () => {
    const mock = installBridge()
    const { wrapper } = await mountApp('/')
    await openMenu(wrapper)
    await item(wrapper, 'Abmelden').trigger('click')
    await settle()
    expect(mock.authLogout).toHaveBeenCalledOnce()
    expect(menu(wrapper).exists()).toBe(false)
    expect(avatar(wrapper).exists()).toBe(false)
    expect(wrapper.find('.page-head__title').text()).toBe('Anmeldung')
  })

  it('renders in English', async () => {
    installBridge()
    const { wrapper } = await mountApp('/', 'en')
    await openMenu(wrapper)
    expect(items(wrapper)).toEqual(['Console', 'Portal', 'Sign out'])
  })
})
