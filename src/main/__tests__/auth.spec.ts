import { afterEach, describe, expect, it, vi } from 'vitest'

import { browser, startTestIssuer, type TestIssuer } from '../../../e2e/test-issuer'
import { AuthRequiredError, AuthUnavailableError, initials } from '@shared/auth'
import type { ServiceSecrets } from '@shared/define-service'
import { HOST_CHANNELS } from '@shared/ipc'

import { setupAuthIpc } from '../auth/ipc'
import { type IssuerSource, resolveIssuer } from '../auth/issuer'
import { tokenUser } from '../auth/oidc'
import { AuthSession, type AuthSessionOptions } from '../auth/session'
import { SettingsValidationError } from '../settings-store'
import { FakeIpc, silentLogger } from './helpers'

describe('login server', () => {
  const env = 'https://env.example.org/realms/a'
  const settings = 'https://settings.example.org/realms/b'
  const build = 'https://build.example.org/realms/c'

  it('takes the variable first, then the app setting, then the build default', () => {
    expect(resolveIssuer({ env, settings, build })).toEqual({ url: env, source: 'env' })
    expect(resolveIssuer({ env: undefined, settings, build })).toEqual({
      url: settings,
      source: 'settings',
    })
    expect(resolveIssuer({ env: undefined, settings: undefined, build: `${build}/` })).toEqual({
      url: build,
      source: 'build',
    })
  })

  it('knows no server without any of them or with an invalid build default', () => {
    expect(resolveIssuer({ env: undefined, settings: undefined, build: '' })).toBeNull()
    expect(resolveIssuer({ env: undefined, settings: undefined, build: 'not a url' })).toBeNull()
  })
})

const jwt = (claims: Record<string, unknown>) =>
  `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`

describe('token user', () => {
  it('reads the profile from the ID token, else from the access token', () => {
    const id = jwt({ sub: 's1', name: 'Ada Lovelace', preferred_username: 'ada', email: 'a@x' })
    expect(tokenUser({ idToken: id, accessToken: 'opaque' })).toEqual({
      sub: 's1',
      name: 'Ada Lovelace',
      username: 'ada',
      email: 'a@x',
    })
    expect(
      tokenUser({ idToken: null, accessToken: jwt({ sub: 's2', preferred_username: 'tester' }) }),
    ).toEqual({ sub: 's2', name: null, username: 'tester', email: null })
    expect(tokenUser({ idToken: null, accessToken: 'opaque' })).toBeNull()
    expect(tokenUser({ idToken: null, accessToken: jwt({ name: 'no sub' }) })).toBeNull()
  })

  it('makes initials from the name, else from the user name', () => {
    expect(initials({ name: 'Patrick Kuckelsberg', username: 'pk' })).toBe('PK')
    expect(initials({ name: 'Anna Maria von Berg', username: null })).toBe('AB')
    expect(initials({ name: 'ada', username: null })).toBe('A')
    expect(initials({ name: null, username: 'tester' })).toBe('T')
    expect(initials({ name: null, username: null })).toBe('?')
  })
})

// ---------- session ----------

function fakeSecrets(available = true) {
  const data = new Map<string, string>()
  const secrets: ServiceSecrets = {
    available: () => available,
    get: async (key) => data.get(key),
    set: async (key, value) => {
      if (!available && value !== undefined) throw new Error('secure storage is not available')
      if (value === undefined) data.delete(key)
      else data.set(key, value)
    },
  }
  return { secrets, data }
}

function logger() {
  const lines: string[] = []
  const log = {
    info: (m: string) => lines.push(`info ${m}`),
    warn: (m: string) => lines.push(`warn ${m}`),
    error: (m: string) => lines.push(`error ${m}`),
  }
  return { log, lines }
}

let issuers: TestIssuer[] = []
afterEach(async () => {
  await Promise.all(issuers.map((i) => i.close()))
  issuers = []
})

async function issuer() {
  const started = await startTestIssuer()
  issuers.push(started)
  return started
}

/** A session against `url`; `fetch` counts token requests and can simulate a dead network. */
function session(
  url: string | null,
  over: Partial<AuthSessionOptions> & { secrets?: ServiceSecrets; source?: IssuerSource } = {},
) {
  const { log, lines } = logger()
  const net = { down: false, tokenRequests: 0 }
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    if (net.down) throw new TypeError('fetch failed')
    if (String(input).endsWith('/token')) net.tokenRequests++
    return fetch(input, init)
  }) as typeof fetch
  const opened: string[] = []
  const auth = new AuthSession({
    issuer: () => (url ? { url, source: over.source ?? 'env' } : null),
    secrets: over.secrets ?? fakeSecrets().secrets,
    fetch: fetchFn,
    openExternal: async (target) => {
      opened.push(target)
      await browser(target)
    },
    pages: { done: 'done', failed: 'failed' },
    log,
    ...over,
  })
  return { auth, lines, net, opened }
}

describe('auth session', () => {
  it('starts signed out on a first start and signs in through the browser', async () => {
    const idp = await issuer()
    const { secrets, data } = fakeSecrets()
    const { auth, opened } = session(idp.issuer, { secrets })
    const states: string[] = []
    auth.onStatus((s) => states.push(s.state))
    await auth.init()
    expect(auth.status()).toEqual({
      state: 'signedOut',
      issuer: idp.issuer,
      issuerSource: 'env',
      persistent: true,
    })

    const status = await auth.login()
    expect(status).toMatchObject({
      state: 'signedIn',
      user: {
        sub: 'test-user',
        name: 'Patrick Kuckelsberg',
        username: 'tester',
        email: 'tester@example.org',
      },
    })
    expect(status.reason).toBeUndefined()
    expect(states).toEqual(['signedOut', 'signingIn', 'signedIn'])
    const authorize = new URL(opened[0]!)
    expect(authorize.searchParams.get('client_id')).toBe('tricorder')
    expect(authorize.searchParams.get('scope')).toBe('openid profile email offline_access')
    expect([...data.keys()]).toEqual([`auth@${idp.issuer}`])
    expect(await auth.accessToken()).toMatch(/^ey/)
  })

  it('stays signed in across a restart, also without the login server', async () => {
    const idp = await issuer()
    const { secrets } = fakeSecrets()
    const first = session(idp.issuer, { secrets })
    await first.auth.init()
    await first.auth.login()

    const second = session(idp.issuer, { secrets })
    second.net.down = true
    await second.auth.init()
    expect(second.auth.status()).toMatchObject({
      state: 'signedIn',
      user: { name: 'Patrick Kuckelsberg' },
    })
    await expect(second.auth.accessToken()).rejects.toBeInstanceOf(AuthUnavailableError)
    expect(second.auth.status().state).toBe('signedIn')

    second.net.down = false
    expect(await second.auth.accessToken()).toMatch(/^ey/)
  })

  it('without OS encryption keeps the login only until the app quits', async () => {
    const idp = await issuer()
    const { secrets, data } = fakeSecrets(false)
    const first = session(idp.issuer, { secrets })
    await first.auth.init()
    expect(first.auth.status().persistent).toBe(false)
    expect((await first.auth.login()).state).toBe('signedIn')
    expect(data.size).toBe(0)
    expect(first.lines.some((l) => l.startsWith('warn no OS encryption'))).toBe(true)

    const second = session(idp.issuer, { secrets })
    await second.auth.init()
    expect(second.auth.status()).toMatchObject({ state: 'signedOut', persistent: false })
  })

  it('signs out with "expired" when the login server rejects the stored login', async () => {
    const idp = await issuer()
    const { secrets, data } = fakeSecrets()
    const { auth } = session(idp.issuer, { secrets })
    await auth.init()
    await auth.login()
    const users: (string | null)[] = []
    auth.onUserChange((u) => users.push(u?.sub ?? null))

    idp.revokeAll()
    await expect(auth.accessToken({ force: true })).rejects.toBeInstanceOf(AuthRequiredError)
    expect(auth.status()).toMatchObject({
      state: 'signedOut',
      reason: { code: 'expired', detail: expect.stringContaining('invalid_grant') },
    })
    expect(data.size).toBe(0)
    expect(users).toEqual([null])
    await expect(auth.accessToken()).rejects.toBeInstanceOf(AuthRequiredError)
  })

  it('refreshes once for concurrent callers and keeps the user on refresh', async () => {
    const idp = await issuer()
    const { auth, net } = session(idp.issuer)
    await auth.init()
    await auth.login()
    const users: unknown[] = []
    auth.onUserChange((u) => users.push(u))
    const before = net.tokenRequests

    const [a, b] = await Promise.all([
      auth.accessToken({ force: true }),
      auth.accessToken({ force: true }),
    ])
    expect(a).toBe(b)
    expect(net.tokenRequests - before).toBe(1)
    expect(users).toEqual([])
  })

  it('logs out at the login server and stays signed out after a restart', async () => {
    const idp = await issuer()
    const { secrets, data } = fakeSecrets()
    const { auth } = session(idp.issuer, { secrets })
    await auth.init()
    await auth.login()
    const users: (string | null)[] = []
    auth.onUserChange((u) => users.push(u?.sub ?? null))

    expect(await auth.logout()).toMatchObject({ state: 'signedOut' })
    expect(idp.calls).toContain('POST /protocol/openid-connect/logout')
    expect(data.size).toBe(0)
    expect(users).toEqual([null])

    const again = session(idp.issuer, { secrets })
    await again.auth.init()
    expect(again.auth.status().state).toBe('signedOut')
  })

  it('logs out locally when the login server cannot be reached, and logs that', async () => {
    const idp = await issuer()
    const { secrets, data } = fakeSecrets()
    const { auth } = session(idp.issuer, { secrets })
    await auth.init()
    await auth.login()
    // A fresh session knows no endpoints yet, so ending the session needs the network.
    const offline = session(idp.issuer, { secrets })
    offline.net.down = true
    await offline.auth.init()

    expect((await offline.auth.logout()).state).toBe('signedOut')
    expect(data.size).toBe(0)
    expect(offline.lines).toContain('warn could not end the session at the login server')
  })

  it('reports a missing login server', async () => {
    const { auth } = session(null)
    await auth.init()
    expect(auth.status()).toEqual({
      state: 'signedOut',
      reason: { code: 'issuerMissing' },
      issuer: null,
      issuerSource: null,
      persistent: true,
    })
    expect((await auth.login()).reason).toEqual({ code: 'issuerMissing' })
  })

  it('reports an unreachable login server, a refused and an unfinished login', async () => {
    const idp = await issuer()
    const down = session(idp.issuer)
    down.net.down = true
    await down.auth.init()
    expect((await down.auth.login()).reason).toMatchObject({ code: 'issuerUnreachable' })

    const { auth } = session(idp.issuer)
    await auth.init()
    idp.denyNext()
    expect(await auth.login()).toMatchObject({
      state: 'signedOut',
      reason: { code: 'loginFailed', detail: 'access_denied' },
    })

    const never = session(idp.issuer, { openExternal: async () => {}, loginTimeoutMs: 50 })
    await never.auth.init()
    expect((await never.auth.login()).reason).toMatchObject({ code: 'loginTimeout' })
  })

  it('a second login cancels a pending one', async () => {
    const idp = await issuer()
    let first = true
    const { auth } = session(idp.issuer, {
      openExternal: async (url) => {
        if (first) {
          first = false // the user closed this tab
          return
        }
        await browser(url)
      },
    })
    await auth.init()
    const pending = auth.login()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(auth.status().state).toBe('signingIn')
    const second = await auth.login()
    expect(second.state).toBe('signedIn')
    // The cancelled login leaves no failure behind.
    expect((await pending).reason).toBeUndefined()
    expect(auth.status()).toMatchObject({ state: 'signedIn' })
    expect(auth.status().reason).toBeUndefined()
  })

  it('never reuses the login of another login server', async () => {
    const idp = await issuer()
    const other = await issuer()
    const { secrets } = fakeSecrets()
    let url = idp.issuer
    const { auth } = session(null, {
      secrets,
      issuer: () => ({ url, source: 'settings' }),
    })
    await auth.init()
    await auth.login()
    const users: (string | null)[] = []
    auth.onUserChange((u) => users.push(u?.sub ?? null))

    url = other.issuer
    await auth.reload()
    expect(auth.status()).toMatchObject({ state: 'signedOut', issuer: other.issuer })
    expect(users).toEqual([null])

    url = idp.issuer
    await auth.reload()
    expect(auth.status()).toMatchObject({ state: 'signedIn', issuer: idp.issuer })
  })
})

describe('auth ipc', () => {
  it('serves state, login, logout and the login server, and pushes every change', async () => {
    const idp = await issuer()
    let saved: string | undefined
    const { auth } = session(null, {
      issuer: () => (saved ? { url: saved, source: 'settings' } : null),
    })
    await auth.init()
    const ipc = new FakeIpc()
    const broadcast = vi.fn<(channel: string, payload: unknown) => void>()
    const { dispose } = setupAuthIpc({
      ipc,
      session: auth,
      saveIssuer: async (url) => {
        if (!url.startsWith('http')) throw new SettingsValidationError('not a URL')
        saved = url
      },
      broadcast,
      log: silentLogger(),
    })

    expect(await ipc.invoke(HOST_CHANNELS.authState)).toMatchObject({
      ok: true,
      data: { state: 'signedOut', reason: { code: 'issuerMissing' } },
    })
    expect(await ipc.invoke(HOST_CHANNELS.authSetIssuer, 'nope')).toMatchObject({
      ok: false,
      error: { code: 'invalid-input' },
    })
    expect(await ipc.invoke(HOST_CHANNELS.authSetIssuer, idp.issuer)).toMatchObject({
      ok: true,
      data: { state: 'signedOut', issuer: idp.issuer, issuerSource: 'settings' },
    })
    expect(await ipc.invoke(HOST_CHANNELS.authLogin)).toMatchObject({
      ok: true,
      data: { state: 'signedIn', user: { username: 'tester' } },
    })
    expect(broadcast).toHaveBeenLastCalledWith(
      HOST_CHANNELS.authChanged,
      expect.objectContaining({ state: 'signedIn' }),
    )
    expect(await ipc.invoke(HOST_CHANNELS.authLogout)).toMatchObject({
      ok: true,
      data: { state: 'signedOut' },
    })

    dispose()
    expect(ipc.handlers.size).toBe(0)
  })

  it('rejects calls from untrusted frames', async () => {
    const { auth } = session(null)
    const ipc = new FakeIpc()
    setupAuthIpc({
      ipc,
      session: auth,
      saveIssuer: async () => {},
      broadcast: () => {},
      isTrustedSender: () => false,
      log: silentLogger(),
    })
    expect(await ipc.invoke(HOST_CHANNELS.authLogin)).toEqual({
      ok: false,
      error: { code: 'failed', message: 'untrusted sender' },
    })
  })
})
