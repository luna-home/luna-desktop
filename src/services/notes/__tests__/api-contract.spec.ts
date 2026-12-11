// Contract test: the notes service against a real notes-api (../notes-api/tool/dev-stack.ts:
// API + test issuer, temp DB), with the app's own login (AuthSession) as `ctx.auth`. Skipped
// when that checkout is missing.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { ServiceAuth, ServiceSecrets } from '@shared/define-service'

import { AuthSession } from '../../../main/auth/session'
import { startNotes } from '../main/runtime'
import { browser, type DevStack, fakeContext, hasNotesApi, startDevStack, texts } from './helpers'

const memorySecrets = (): ServiceSecrets => {
  const data = new Map<string, string>()
  return {
    available: () => true,
    get: async (key) => data.get(key),
    set: async (key, value) => void (value === undefined ? data.delete(key) : data.set(key, value)),
  }
}

/** The app's login against the dev stack's issuer, as the host hands it to a service. */
function appLogin(issuer: string, secrets = memorySecrets()) {
  const session = new AuthSession({
    issuer: () => ({ url: issuer, source: 'env' }),
    secrets,
    fetch,
    openExternal: browser,
    pages: { done: 'done', failed: 'failed' },
    log: { info() {}, warn() {}, error() {} },
  })
  const auth: ServiceAuth = {
    user: () => session.currentUser(),
    accessToken: (options) => session.accessToken(options),
    onChange: (listener) => session.onUserChange(listener),
  }
  return { session, auth, secrets }
}

describe.skipIf(!hasNotesApi)('notes service against notes-api', () => {
  let stack: DevStack
  let login: ReturnType<typeof appLogin>
  let harness: ReturnType<typeof fakeContext>
  let dispose: () => void

  beforeEach(async () => {
    stack = await startDevStack()
    login = appLogin(stack.issuer)
    await login.session.init()
    harness = fakeContext({ serverUrl: stack.apiUrl }, { auth: login.auth })
    const runtime = startNotes(harness.ctx, { env: {}, texts })
    dispose = runtime.dispose
    await runtime.ready
  })
  afterEach(() => {
    dispose()
    stack.stop()
  })

  it('waits for the app login, then works with the app token', async () => {
    expect(harness.lastStatus()).toEqual({ state: 'unconfigured', reason: { code: 'signedOut' } })
    expect(await harness.call('account')).toEqual({
      serverUrl: stack.apiUrl,
      serverSource: 'settings',
    })
    expect((await login.session.login()).state).toBe('signedIn')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(harness.lastStatus()?.state).toBe('online')
    expect((await harness.call('list')).cards).toEqual([])
  })

  it('creates, moves, edits, archives, restores and removes cards', async () => {
    await login.session.login()
    const a = await harness.call('create', { title: 'Erste' })
    const b = await harness.call('create', { title: 'Zweite', label: 'luna', color: 'peach' })
    const info = await harness.call('create', {
      kind: 'info',
      title: 'Lesen',
      url: 'https://example.org/artikel',
    })
    let list = await harness.call('list')
    expect(list.stale).toBe(false)
    expect(list.cards.map((c) => c.title)).toEqual(['Zweite', 'Erste', 'Lesen'])

    const moved = await harness.call('move', {
      id: a.id,
      version: a.version,
      column: 'doing',
      afterId: null,
    })
    expect(moved).toMatchObject({ status: 'saved', card: { column: 'doing', version: 2 } })

    const stale = await harness.call('update', { id: a.id, version: 1, title: 'zu spät' })
    expect(stale).toMatchObject({ status: 'conflict', card: { title: 'Erste', version: 2 } })

    const read = await harness.call('update', { id: info.id, version: 1, read: true })
    expect(read.status === 'saved' && read.card.readAt).toBeTruthy()

    expect(await harness.call('labels')).toEqual(['luna'])

    const archived = await harness.call('archive', { id: b.id, version: b.version })
    expect(archived.status).toBe('saved')
    expect((await harness.call('archived')).map((c) => c.title)).toEqual(['Zweite'])
    await harness.call('restore', { id: b.id, version: archived.card.version })
    await harness.call('remove', { id: b.id })
    await harness.call('remove', { id: b.id }) // already gone: no error

    list = await harness.call('list')
    expect(list.cards.map((c) => c.title).sort()).toEqual(['Erste', 'Lesen'])
  })

  it('emits changed when another device changes the cards', async () => {
    await login.session.login()
    await harness.call('list')
    await fetch(`${stack.apiUrl}/api/v1/cards`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await stack.token()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'vom Handy' }),
    })
    harness.events.length = 0
    await harness.tick()
    expect(harness.events).toEqual(['changed'])
    await harness.tick() // unchanged: 304, no event
    expect(harness.events).toEqual(['changed'])
  })

  it('goes offline with a readable list, writes fail', async () => {
    await login.session.login()
    await harness.call('create', { title: 'bleibt lesbar' })
    await harness.call('list')
    stack.stop()
    await new Promise((r) => stack.process.once('exit', r))

    const list = await harness.call('list')
    expect(list.stale).toBe(true)
    expect(list.cards.map((c) => c.title)).toEqual(['bleibt lesbar'])
    expect(harness.lastStatus()).toMatchObject({
      state: 'offline',
      reason: { code: 'unreachable' },
    })
    await expect(harness.call('create', { title: 'geht nicht' })).rejects.toThrow('fetch failed')
  })

  it('an ended session signs the app out, and notes with it', async () => {
    await login.session.login()
    await harness.call('list')
    await stack.revoke()
    // drop the in-memory access token, as after an app restart
    dispose()
    const restarted = appLogin(stack.issuer, login.secrets)
    await restarted.session.init()
    expect(restarted.session.status().state).toBe('signedIn')
    harness = fakeContext({ serverUrl: stack.apiUrl }, { auth: restarted.auth })
    const again = startNotes(harness.ctx, { env: {}, texts })
    dispose = again.dispose
    await again.ready
    expect(restarted.session.status()).toMatchObject({
      state: 'signedOut',
      reason: { code: 'expired' },
    })
    expect(harness.lastStatus()).toEqual({ state: 'unconfigured', reason: { code: 'signedOut' } })
  })

  it('signing out of the app ends the notes session too', async () => {
    await login.session.login()
    await harness.call('list')
    await login.session.logout()
    expect(harness.lastStatus()).toEqual({ state: 'unconfigured', reason: { code: 'signedOut' } })
    await expect(harness.call('list')).rejects.toThrow('not signed in')
  })
})
