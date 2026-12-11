import { describe, expect, it } from 'vitest'

import { type Card, notesContract } from '../contract'
import { dueReminders, formatWallClock, MAX_SINGLE } from '../main/reminders'
import { startNotes } from '../main/runtime'
import { fakeAuth, fakeContext, texts } from './helpers'

const card = (over: Partial<Card> = {}): Card => ({
  id: crypto.randomUUID(),
  kind: 'task',
  title: 'Karte',
  note: null,
  column: 'new',
  readAt: null,
  color: 'cream',
  label: null,
  url: null,
  dueAt: null,
  position: 1,
  archivedAt: null,
  createdAt: '2026-12-03T08:00:00.000Z',
  updatedAt: '2026-12-03T08:00:00.000Z',
  version: 1,
  ...over,
})

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })

/** A fake notes-api + issuer: routes by path, records requests. */
function fakeServer(routes: Record<string, (init: RequestInit) => Response | Promise<Response>>) {
  const calls: string[] = []
  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const key = `${init.method ?? 'GET'} ${url.pathname}`
    calls.push(key)
    const route = routes[key]
    if (!route) throw new TypeError(`fetch failed: ${key}`)
    return route(init)
  }) as typeof fetch
  return { fetchFn, calls }
}

const SERVER = 'http://notes.test'
const bearer = (init: RequestInit) => new Headers(init.headers).get('Authorization')

describe('notes runtime', () => {
  it('without a server: unconfigured serverMissing, no network', async () => {
    const h = fakeContext()
    const { fetchFn, calls } = fakeServer({})
    await startNotes(h.ctx, { env: {}, fetch: fetchFn, texts }).ready
    expect(h.lastStatus()).toEqual({ state: 'unconfigured', reason: { code: 'serverMissing' } })
    expect(calls).toEqual([])
  })

  it('NOTES_API_URL overrides the setting', async () => {
    const h = fakeContext({ serverUrl: 'https://other.test' })
    const { fetchFn } = fakeServer({})
    await startNotes(h.ctx, { env: { NOTES_API_URL: SERVER }, fetch: fetchFn, texts }).ready
    expect(await h.call('account')).toEqual({ serverUrl: SERVER, serverSource: 'env' })
  })

  it('sends the app token; on 401 it asks the app for a fresh one once, then retries', async () => {
    const login = fakeAuth()
    const h = fakeContext({ serverUrl: SERVER }, { auth: login.auth })
    const seen: (string | null)[] = []
    const { fetchFn } = fakeServer({
      'GET /api/v1/cards': (init) => {
        seen.push(bearer(init))
        return bearer(init) === 'Bearer a2'
          ? json(200, { cards: [card({ title: 'da' })], revision: 1 }, { ETag: '"r1"' })
          : json(401, { error: { code: 'unauthorized', message: 'expired' } })
      },
    })
    await startNotes(h.ctx, { env: {}, fetch: fetchFn, texts }).ready
    expect(seen).toEqual(['Bearer a1', 'Bearer a2'])
    expect(login.state.issued).toBe(2)
    expect(h.lastStatus()?.state).toBe('online')
    expect((await h.call('list')).cards[0]?.title).toBe('da')
  })

  it('a token rejected twice: yellow alert tokenRejected, the app stays signed in', async () => {
    const login = fakeAuth()
    const h = fakeContext({ serverUrl: SERVER }, { auth: login.auth })
    const { fetchFn } = fakeServer({
      'GET /api/v1/cards': () =>
        json(401, { error: { code: 'unauthorized', message: 'audience' } }),
    })
    await startNotes(h.ctx, { env: {}, fetch: fetchFn, texts }).ready
    expect(h.lastStatus()).toEqual({
      state: 'unconfigured',
      reason: { code: 'tokenRejected', detail: 'notes.test: HTTP 401 unauthorized: audience' },
    })
    expect(login.auth.user()).not.toBeNull()
  })

  it('signed out: unconfigured signedOut without asking the server', async () => {
    const login = fakeAuth()
    login.signOut()
    const h = fakeContext({ serverUrl: SERVER }, { auth: login.auth })
    const { fetchFn, calls } = fakeServer({})
    await startNotes(h.ctx, { env: {}, fetch: fetchFn, texts }).ready
    expect(h.lastStatus()).toEqual({ state: 'unconfigured', reason: { code: 'signedOut' } })
    expect(calls).toEqual([])
  })

  it('login server unreachable: offline, with the cause', async () => {
    const login = fakeAuth()
    login.state.unreachable = true
    const h = fakeContext({ serverUrl: SERVER }, { auth: login.auth })
    const { fetchFn } = fakeServer({})
    await startNotes(h.ctx, { env: {}, fetch: fetchFn, texts }).ready
    expect(h.lastStatus()).toEqual({
      state: 'offline',
      reason: { code: 'unreachable', detail: 'http://sso.test/realms/k: fetch failed' },
    })
  })

  it('signing out drops the cached cards; signing in loads them again', async () => {
    const login = fakeAuth()
    const h = fakeContext({ serverUrl: SERVER }, { auth: login.auth })
    const { fetchFn, calls } = fakeServer({
      'GET /api/v1/cards': () => json(200, { cards: [card({ title: 'meins' })], revision: 1 }),
    })
    await startNotes(h.ctx, { env: {}, fetch: fetchFn, texts }).ready
    expect((await h.call('list')).cards).toHaveLength(1)

    h.events.length = 0
    login.signOut()
    expect(h.events).toEqual(['changed'])
    expect(h.lastStatus()).toEqual({ state: 'unconfigured', reason: { code: 'signedOut' } })
    await expect(h.call('list')).rejects.toThrow('not signed in')

    const before = calls.length
    login.signIn()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls.length).toBeGreaterThan(before)
    expect(h.lastStatus()?.state).toBe('online')
  })

  it('drops the refresh token of its old own login', async () => {
    const h = fakeContext({ serverUrl: SERVER })
    h.secretStore.set(`refreshToken@${SERVER}`, 'r1')
    h.secretStore.set('other', 'kept')
    const { fetchFn } = fakeServer({
      'GET /api/v1/cards': () => json(200, { cards: [], revision: 1 }),
    })
    await startNotes(h.ctx, { env: {}, fetch: fetchFn, texts }).ready
    expect([...h.secretStore.keys()]).toEqual(['other'])
  })

  it('a 5xx answer counts as offline; the first load without cache fails', async () => {
    const h = fakeContext({ serverUrl: SERVER })
    const { fetchFn } = fakeServer({
      'GET /api/v1/cards': () => json(502, {}),
    })
    await startNotes(h.ctx, { env: {}, fetch: fetchFn, texts }).ready
    expect(h.lastStatus()).toEqual({
      state: 'offline',
      reason: { code: 'unreachable', detail: 'notes.test: HTTP 502' },
    })
    await expect(h.call('list')).rejects.toThrow('HTTP 502')
  })

  it('403 means the account may not use notes: unconfigured forbidden', async () => {
    const h = fakeContext({ serverUrl: SERVER })
    const { fetchFn } = fakeServer({
      'GET /api/v1/cards': () => json(403, { error: { code: 'forbidden', message: 'no group' } }),
    })
    await startNotes(h.ctx, { env: {}, fetch: fetchFn, texts }).ready
    expect(h.lastStatus()).toMatchObject({ state: 'unconfigured', reason: { code: 'forbidden' } })
  })

  it('reminds once per card and due time, and remembers it in the settings', async () => {
    const h = fakeContext({ serverUrl: SERVER })
    const due = card({ title: 'Zahnarzt', dueAt: '2026-12-03T09:00:00+01:00' })
    const { fetchFn } = fakeServer({
      'GET /api/v1/cards': () => json(200, { cards: [due], revision: 1 }),
    })
    const now = () => Date.parse('2026-12-03T08:30:00Z')
    await startNotes(h.ctx, { env: {}, fetch: fetchFn, texts, now }).ready
    expect(h.notifications).toEqual([{ title: 'Zahnarzt', body: 'due 2026-12-03T09:00:00+01:00' }])
    expect(h.settings().reminded).toEqual([`${due.id}@${due.dueAt}`])
    await h.tick()
    expect(h.notifications).toHaveLength(1)
  })

  it('settings schema accepts {} and rejects a server URL with a path', () => {
    expect(notesContract.settings.parse({})).toEqual({ serverUrl: null, reminded: [] })
    expect(notesContract.settings.parse({ serverUrl: 'https://n.example/' }).serverUrl).toBe(
      'https://n.example',
    )
    expect(notesContract.settings.safeParse({ serverUrl: 'https://n.example/api' }).success).toBe(
      false,
    )
  })
})

describe('reminders', () => {
  const now = Date.parse('2026-12-03T12:00:00Z')
  const past = '2026-12-03T10:00:00+01:00'

  it('skips future, done, read, archived and undated cards', () => {
    const cards = [
      card({ title: 'due', dueAt: past }),
      card({ title: 'future', dueAt: '2026-12-04T10:00:00+01:00' }),
      card({ title: 'done', dueAt: past, column: 'done' }),
      card({ title: 'read', kind: 'info', column: null, dueAt: past, readAt: past }),
      card({ title: 'unread', kind: 'info', column: null, dueAt: past }),
      card({ title: 'archived', dueAt: past, archivedAt: past }),
      card({ title: 'undated' }),
    ]
    const { notifications } = dueReminders(cards, new Set(), now, texts)
    expect(notifications.map((n) => n.title)).toEqual(['due', 'unread'])
  })

  it(`sums up more than ${MAX_SINGLE} reminders`, () => {
    const cards = Array.from({ length: MAX_SINGLE + 1 }, () => card({ dueAt: past }))
    const { notifications, keys } = dueReminders(cards, new Set(), now, texts)
    expect(notifications).toEqual([{ title: 'many', body: `${MAX_SINGLE + 1} due` }])
    expect(keys).toHaveLength(MAX_SINGLE + 1)
  })

  it('formats the due time on its own clock', () => {
    expect(formatWallClock('2026-12-03T09:05:00+01:00', 'de')).toBe('Do., 03.12., 09:05')
  })
})
