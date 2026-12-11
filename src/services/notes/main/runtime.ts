/**
 * Runtime of the notes service: talks to notes-api with the app's access token (`ctx.auth`),
 * keeps the last card list for read-only use while the server is unreachable, keeps the service
 * status in sync (unconfigured: no server / token rejected / no access; offline: server or login
 * server unreachable; online) and shows reminders for due cards. Electron-free: fetch and texts
 * are passed in. notes has no login of its own: the user signs in to the app.
 */
import { AuthRequiredError, AuthUnavailableError } from '@shared/auth'
import type { Dispose, ServiceContext } from '@shared/define-service'
import type { SettableServiceState, StatusReason } from '@shared/service'

import {
  type Card,
  cardSchema,
  type NotesContract,
  type WriteResult,
  serverUrlSchema,
} from '../contract'
import { dueReminders, type ReminderTexts } from './reminders'

/** Server unreachable, or it answered 5xx: red alert, last list stays readable. */
export class OfflineError extends Error {}
/** Nobody is signed in to the app (the app shows its login page). */
export class SignedOutError extends Error {}
/** notes-api rejected the app's token even after a refresh: yellow alert, app stays signed in. */
export class TokenRejectedError extends Error {}
/** Signed in, but the account may not use notes-api (group missing). */
export class ForbiddenError extends Error {}
/** No server URL set. */
export class ServerMissingError extends Error {}

export type NotesTexts = ReminderTexts

export interface NotesRuntimeOptions {
  /** Defaults to `process.env`; only `NOTES_API_URL` is read. */
  env?: NodeJS.ProcessEnv
  fetch?: typeof fetch
  texts: NotesTexts
  now?: () => number
  /** Interval of the background check (list, status, reminders). */
  checkMs?: number
  requestTimeoutMs?: number
}

export const CHECK_MS = 60_000
const REQUEST_TIMEOUT_MS = 10_000
const MAX_REMINDED = 500

interface CachedList {
  cards: Card[]
  etag: string | null
  fetchedAt: number
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function startNotes(
  ctx: ServiceContext<NotesContract>,
  options: NotesRuntimeOptions,
): { ready: Promise<void>; dispose: Dispose } {
  const env = options.env ?? process.env
  const fetchFn = options.fetch ?? fetch
  const now = options.now ?? Date.now
  const timeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS

  let cache: CachedList | null = null
  let lastStatus = ''
  let disposed = false

  // ---------- server ----------

  function server(): { url: string; source: 'env' | 'settings' } | null {
    const fromEnv = serverUrlSchema.safeParse(env.NOTES_API_URL ?? '')
    if (env.NOTES_API_URL?.trim() && fromEnv.success) return { url: fromEnv.data, source: 'env' }
    const url = ctx.settings.get().serverUrl
    return url ? { url, source: 'settings' } : null
  }

  const serverUrl = () => server()?.url

  function requireServer(): string {
    const url = serverUrl()
    if (!url) throw new ServerMissingError('no server URL')
    return url
  }

  /**
   * notes used to log in by itself and kept a refresh token per server. The app's login replaced
   * it; the old tokens are dropped (for the servers this device knows).
   */
  async function dropOldLogins() {
    if (!ctx.secrets.available()) return
    const urls = new Set([server()?.url, ctx.settings.get().serverUrl].filter(Boolean))
    for (const url of urls) {
      if (await ctx.secrets.get(`refreshToken@${url}`)) {
        await ctx.secrets.set(`refreshToken@${url}`, undefined)
        ctx.log.info(`dropped the old notes login for ${url}`)
      }
    }
  }

  // ---------- HTTP ----------

  async function send(url: string, init: RequestInit): Promise<Response> {
    let res: Response
    try {
      res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
    } catch (error) {
      throw new OfflineError(`${new URL(url).host}: ${message(error)}`)
    }
    if (res.status >= 500) throw new OfflineError(`${new URL(url).host}: HTTP ${res.status}`)
    return res
  }

  /** The app's access token; maps a missing or unreachable login to this service's errors. */
  async function accessToken(force = false): Promise<string> {
    try {
      return await ctx.auth.accessToken({ force })
    } catch (error) {
      if (error instanceof AuthRequiredError) throw new SignedOutError(error.message)
      if (error instanceof AuthUnavailableError) throw new OfflineError(error.message)
      throw error
    }
  }

  interface ApiCall {
    method?: string
    json?: unknown
    headers?: Record<string, string>
  }

  /** Authenticated request to `/api/v1<path>`; a 401 refreshes the token once and retries. */
  async function api(path: string, call: ApiCall = {}): Promise<Response> {
    const url = `${requireServer()}/api/v1${path}`
    const attempt = async (token: string) =>
      send(url, {
        method: call.method ?? 'GET',
        headers: {
          ...call.headers,
          Authorization: `Bearer ${token}`,
          ...(call.json === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: call.json === undefined ? undefined : JSON.stringify(call.json),
      })
    let res = await attempt(await accessToken())
    if (res.status === 401) res = await attempt(await accessToken(true))
    if (res.status === 401)
      throw new TokenRejectedError(`${new URL(url).host}: ${await errorText(res)}`)
    if (res.status === 403) throw new ForbiddenError(await errorText(res))
    return res
  }

  async function errorText(res: Response): Promise<string> {
    const body = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string }
    } | null
    return `HTTP ${res.status}${body?.error ? ` ${body.error.code}: ${body.error.message}` : ''}`
  }

  async function expectOk(res: Response): Promise<unknown> {
    if (!res.ok) throw new Error(await errorText(res))
    return res.status === 204 ? undefined : res.json()
  }

  // ---------- status ----------

  function setStatus(state: SettableServiceState, reason?: StatusReason) {
    const key = `${state}|${reason?.code ?? ''}|${reason?.detail ?? ''}`
    if (key === lastStatus || disposed) return
    lastStatus = key
    ctx.status.set(state, reason)
  }

  /** Runs `fn` and reflects its outcome in the status; errors are rethrown. */
  async function guard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      const result = await fn()
      setStatus('online')
      return result
    } catch (error) {
      if (error instanceof ServerMissingError) setStatus('unconfigured', { code: 'serverMissing' })
      else if (error instanceof SignedOutError) setStatus('unconfigured', { code: 'signedOut' })
      else if (error instanceof TokenRejectedError)
        setStatus('unconfigured', { code: 'tokenRejected', detail: error.message })
      else if (error instanceof ForbiddenError)
        setStatus('unconfigured', { code: 'forbidden', detail: error.message })
      else if (error instanceof OfflineError)
        setStatus('offline', { code: 'unreachable', detail: error.message })
      throw error
    }
  }

  // ---------- cards ----------

  const parseCards = (body: unknown) =>
    (body as { cards: unknown[] }).cards.map((card) => cardSchema.parse(card))

  /** Loads the active cards (conditional GET); true when they changed. */
  async function loadList(): Promise<boolean> {
    const res = await api('/cards', {
      headers: cache?.etag ? { 'If-None-Match': cache.etag } : {},
    })
    if (res.status === 304 && cache) {
      cache.fetchedAt = now()
      return false
    }
    const cards = parseCards(await expectOk(res))
    const changed = cache !== null
    cache = { cards, etag: res.headers.get('etag'), fetchedAt: now() }
    return changed
  }

  function listResult(stale: boolean) {
    if (!cache) throw new Error('no cards loaded')
    return { cards: cache.cards, stale, fetchedAt: new Date(cache.fetchedAt).toISOString() }
  }

  async function write(path: string, json: unknown, method = 'POST'): Promise<WriteResult> {
    return guard(async () => {
      const res = await api(path, { method, json })
      if (res.status === 409) {
        const body = (await res.json()) as { card: unknown }
        return { status: 'conflict' as const, card: cardSchema.parse(body.card) }
      }
      return { status: 'saved' as const, card: cardSchema.parse(await expectOk(res)) }
    })
  }

  // ---------- reminders ----------

  async function remind() {
    if (!cache) return
    const reminded = ctx.settings.get().reminded
    const { notifications, keys } = dueReminders(
      cache.cards,
      new Set(reminded),
      now(),
      options.texts,
    )
    if (!keys.length) return
    for (const n of notifications) ctx.notify(n.title, n.body)
    await ctx.settings.set({ reminded: [...reminded, ...keys].slice(-MAX_REMINDED) })
  }

  // ---------- background check ----------

  async function check() {
    if (disposed) return
    try {
      const changed = await guard(loadList)
      if (changed) ctx.emit('changed')
    } catch (error) {
      if (!(error instanceof OfflineError || error instanceof SignedOutError))
        ctx.log.warn('check failed', message(error))
    }
    await remind()
  }

  // ---------- handlers ----------

  ctx.handle('list', async () => {
    try {
      await guard(loadList)
      return listResult(false)
    } catch (error) {
      if (error instanceof OfflineError && cache) return listResult(true)
      throw error
    }
  })
  ctx.handle('archived', () =>
    guard(async () => parseCards(await expectOk(await api('/cards?archived=1')))),
  )
  ctx.handle('labels', () =>
    guard(async () => ((await expectOk(await api('/labels'))) as { labels: string[] }).labels),
  )
  ctx.handle('create', (input) =>
    guard(async () =>
      cardSchema.parse(await expectOk(await api('/cards', { method: 'POST', json: input }))),
    ),
  )
  ctx.handle('update', ({ id, ...patch }) => write(`/cards/${id}`, patch, 'PATCH'))
  ctx.handle('move', ({ id, ...move }) => write(`/cards/${id}/move`, move))
  ctx.handle('archive', ({ id, version }) => write(`/cards/${id}/archive`, { version }))
  ctx.handle('restore', ({ id, version }) => write(`/cards/${id}/restore`, { version }))
  ctx.handle('remove', ({ id }) =>
    guard(async () => {
      const res = await api(`/cards/${id}`, { method: 'DELETE' })
      if (res.status !== 404) await expectOk(res) // already gone counts as removed
    }),
  )

  ctx.handle('account', () => {
    const current = server()
    return { serverUrl: current?.url ?? null, serverSource: current?.source ?? null }
  })

  const stopSettings = ctx.settings.onChange((next, previous) => {
    if (next.serverUrl === previous.serverUrl) return
    ctx.log.info(`server ${next.serverUrl ?? '(none)'}`)
    cache = null
    void check()
  })
  // Another user (or none): the cards of the previous one must not stay visible.
  const stopAuth = ctx.auth.onChange((user) => {
    cache = null
    ctx.emit('changed')
    if (user) void check()
    else setStatus('unconfigured', { code: 'signedOut' })
  })
  const stopSchedule = ctx.schedule(options.checkMs ?? CHECK_MS, check)

  const start = server()
  ctx.log.info(`server ${start ? `${start.url} (${start.source})` : '(none)'}`)

  return {
    ready: dropOldLogins()
      .catch((error: unknown) =>
        ctx.log.warn('dropping the old notes login failed', message(error)),
      )
      .then(check),
    dispose: () => {
      disposed = true
      stopAuth()
      stopSettings()
      stopSchedule()
    },
  }
}
