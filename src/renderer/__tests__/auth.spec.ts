import type { VueWrapper } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import { authStatus, installBridge, mountApp, settle } from './helpers'

function button(wrapper: VueWrapper, text: string) {
  const found = wrapper.findAll('button').find((item) => item.text() === text)
  if (!found)
    throw new Error(`no button "${text}" in ${wrapper.findAll('button').map((b) => b.text())}`)
  return found
}

const hasButton = (wrapper: VueWrapper, text: string) =>
  wrapper.findAll('button').some((item) => item.text() === text)

const signedOut = (over: Parameters<typeof authStatus>[0] = {}) =>
  authStatus({ state: 'signedOut', ...over })

describe('login screen', () => {
  it('shows only the login page on a first start: no rail, no service data', async () => {
    const mock = installBridge({ auth: signedOut() })
    const { wrapper } = await mountApp('/')
    expect(wrapper.findAll('.lc-nav')).toHaveLength(0)
    expect(wrapper.find('.lc-tile').exists()).toBe(false)
    expect(wrapper.find('.page-head__title').text()).toBe('Anmeldung')
    expect(wrapper.find('.login__server').text()).toContain('https://auth.example.org/realms/luna')
    expect(mock.invoke).not.toHaveBeenCalled()
    expect(wrapper.find('.lc-panel').classes()).not.toContain('lc-yellow-alert')
  })

  it('signs in and then shows START with the rail', async () => {
    const mock = installBridge({ auth: signedOut() })
    const { wrapper } = await mountApp('/')
    await button(wrapper, 'Anmelden').trigger('click')
    await settle()
    expect(mock.authLogin).toHaveBeenCalledOnce()
    expect(wrapper.findAll('.lc-nav').map((nav) => nav.text())).toEqual([
      'Start',
      'Logbuch',
      'Ports',
      'Notizen',
    ])
    expect(wrapper.find('.lc-tile').exists()).toBe(true)
  })

  it('keeps a deep link and opens it after the login', async () => {
    installBridge({
      auth: signedOut(),
      handlers: { 'logbuch.projects': () => [], 'logbuch.openTopics': () => [] },
    })
    const { wrapper, router } = await mountApp('/logbuch')
    expect(wrapper.find('.page-head__title').text()).toBe('Anmeldung')
    await button(wrapper, 'Anmelden').trigger('click')
    await settle()
    expect(router.currentRoute.value.name).toBe('logbuch')
    expect(wrapper.find('.lc-nav[aria-current="page"]').text()).toBe('Logbuch')
  })

  it('while the browser is open: says so and offers to open it again', async () => {
    installBridge({ auth: signedOut({ state: 'signingIn' }) })
    const { wrapper } = await mountApp('/')
    expect(wrapper.text()).toContain('Browser geöffnet: Anmeldung dort abschließen')
    expect(hasButton(wrapper, 'Browser erneut öffnen')).toBe(true)
  })

  it.each([
    ['loginTimeout', 'Anmeldung nicht abgeschlossen', '5 Minuten'],
    ['loginFailed', 'Anmeldung nicht abgeschlossen', 'abgelehnt'],
    ['expired', 'Anmeldung abgelaufen', 'kennt diese Anmeldung nicht mehr'],
    ['issuerUnreachable', 'Anmeldeserver nicht erreichbar', 'Netz prüfen'],
  ] as const)('names %s with cause and detail and offers ANMELDEN', async (code, title, cause) => {
    installBridge({
      auth: signedOut({ reason: { code, detail: 'invalid_grant: Session not active' } }),
    })
    const { wrapper } = await mountApp('/')
    const failure = wrapper.find('.login__failure')
    expect(failure.attributes('role')).toBe('alert')
    expect(failure.text()).toContain(title)
    expect(failure.text()).toContain(cause)
    expect(failure.find('.lc-verbatim').text()).toBe('invalid_grant: Session not active')
    expect(hasButton(wrapper, 'Anmelden')).toBe(true)
  })

  it('without a login server: yellow alert with a field, saving it offers ANMELDEN', async () => {
    const mock = installBridge({
      auth: signedOut({ issuer: null, issuerSource: null, reason: { code: 'issuerMissing' } }),
    })
    const { wrapper } = await mountApp('/')
    expect(wrapper.find('.lc-panel').classes()).toContain('lc-yellow-alert')
    expect(wrapper.find('.lc-notice--yellow .lc-notice__title').text()).toBe('Anmeldeserver fehlt')
    expect(hasButton(wrapper, 'Anmelden')).toBe(false)

    await wrapper.find('input[name="issuer"]').setValue('https://auth.example.org/realms/x')
    await button(wrapper, 'Speichern').trigger('click')
    await settle()
    expect(mock.authSetIssuer).toHaveBeenCalledWith('https://auth.example.org/realms/x')
    expect(wrapper.find('.lc-panel').classes()).not.toContain('lc-yellow-alert')
    expect(wrapper.find('.login__server').text()).toContain('aus den Einstellungen')
    expect(hasButton(wrapper, 'Anmelden')).toBe(true)
  })

  it('rejects an invalid login server address at the field', async () => {
    const mock = installBridge({
      auth: signedOut({ issuer: null, issuerSource: null, reason: { code: 'issuerMissing' } }),
    })
    mock.authSetIssuer.mockResolvedValueOnce({
      ok: false,
      error: { code: 'invalid-input', message: 'authIssuer: must be an http(s) URL' },
    })
    const { wrapper } = await mountApp('/')
    await wrapper.find('input[name="issuer"]').setValue('auth.example.org')
    await button(wrapper, 'Speichern').trigger('click')
    await settle()
    expect(wrapper.text()).toContain('Nur eine http(s)-Adresse ohne Abfrage')
    expect(wrapper.find('.lc-panel').classes()).toContain('lc-yellow-alert')
  })

  it('a server from LUNA_AUTH_ISSUER cannot be changed here', async () => {
    installBridge({ auth: signedOut({ issuerSource: 'env' }) })
    const { wrapper } = await mountApp('/')
    expect(wrapper.find('.login__server').text()).toContain('aus LUNA_AUTH_ISSUER')
    expect(hasButton(wrapper, 'Server ändern')).toBe(false)
  })

  it('explains that the login only lasts until quitting without a keyring', async () => {
    installBridge({ auth: signedOut({ persistent: false }) })
    const { wrapper } = await mountApp('/')
    expect(wrapper.text()).toContain('Kein Schlüsselbund')
  })

  it('drops cached service data and shows the login page when signed out', async () => {
    let calls = 0
    const mock = installBridge({
      handlers: {
        'logbuch.projects': () => [],
        'logbuch.openTopics': () => {
          calls++
          return []
        },
      },
    })
    const { wrapper, queryClient } = await mountApp('/logbuch')
    expect(calls).toBe(1)
    expect(queryClient.getQueryCache().getAll().length).toBeGreaterThan(0)

    mock.pushAuth(signedOut({ reason: { code: 'expired' } }))
    await settle()
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(wrapper.find('.login__failure').text()).toContain('Anmeldung abgelaufen')
    expect(wrapper.findAll('.lc-nav')).toHaveLength(0)
  })

  it('renders in English', async () => {
    installBridge({ auth: signedOut({ reason: { code: 'expired' } }) })
    const { wrapper } = await mountApp('/', 'en')
    expect(wrapper.find('.page-head__title').text()).toBe('Sign in')
    expect(wrapper.find('.login__failure').text()).toContain('Login expired')
  })
})
