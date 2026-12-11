/**
 * OpenID Connect for a native app (RFC 8252): authorization code + PKCE S256 in the system
 * browser, redirect to a loopback server on 127.0.0.1 with a random port, then refresh tokens.
 * Electron-free: `openExternal` and `fetch` are passed in. Used by the app's login
 * (`./session.ts`); services get tokens through `ctx.auth`, never from here.
 */
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface OidcEndpoints {
  authorization_endpoint: string
  token_endpoint: string
  end_session_endpoint?: string
}

export interface TokenSet {
  accessToken: string
  /** Epoch ms after which the access token should not be used any more. */
  expiresAt: number
  refreshToken: string | null
  /** ID token of the last token response (Keycloak sends one with scope `openid`). */
  idToken: string | null
}

/** Who is logged in, from the token claims (display only, nothing is verified here). */
export interface TokenUser {
  sub: string
  name: string | null
  username: string | null
  email: string | null
}

/** The issuer refused the refresh token (session ended, revoked): log in again. */
export class InvalidGrantError extends Error {}
/** The login in the browser did not complete (cancelled, timed out, refused). */
export class LoginFailedError extends Error {}
/** The browser login did not finish in time (tab closed, never logged in). */
export class LoginTimeoutError extends LoginFailedError {}

type Fetch = typeof fetch

const b64url = (buf: Buffer) => buf.toString('base64url')
/** Refresh this long before the access token really expires. */
const EXPIRY_MARGIN_MS = 30_000

export async function discover(issuer: string, fetchFn: Fetch): Promise<OidcEndpoints> {
  const url = `${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`
  const res = await fetchFn(url, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`discovery ${url}: HTTP ${res.status}`)
  const doc = (await res.json()) as Partial<OidcEndpoints>
  if (!doc.authorization_endpoint || !doc.token_endpoint)
    throw new Error(`discovery ${url}: endpoints missing`)
  return doc as OidcEndpoints
}

async function tokenRequest(
  endpoint: string,
  params: Record<string, string>,
  fetchFn: Fetch,
  now: () => number,
): Promise<TokenSet> {
  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(15_000),
  })
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string
    expires_in?: number
    refresh_token?: string
    id_token?: string
    error?: string
    error_description?: string
  }
  if (!res.ok || !body.access_token) {
    const detail = `${body.error ?? `HTTP ${res.status}`}${body.error_description ? `: ${body.error_description}` : ''}`
    if (body.error === 'invalid_grant') throw new InvalidGrantError(detail)
    throw new Error(`token endpoint: ${detail}`)
  }
  return {
    accessToken: body.access_token,
    expiresAt: now() + (body.expires_in ?? 60) * 1000 - EXPIRY_MARGIN_MS,
    refreshToken: body.refresh_token ?? params.refresh_token ?? null,
    idToken: body.id_token ?? null,
  }
}

export function refreshTokens(
  endpoints: OidcEndpoints,
  clientId: string,
  refreshToken: string,
  fetchFn: Fetch,
  now: () => number = Date.now,
): Promise<TokenSet> {
  return tokenRequest(
    endpoints.token_endpoint,
    { grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken },
    fetchFn,
    now,
  )
}

export interface LoginOptions {
  endpoints: OidcEndpoints
  clientId: string
  scope: string
  openExternal: (url: string) => Promise<void>
  fetch: Fetch
  /** HTML shown in the browser tab after the redirect. */
  pages: { done: string; failed: string }
  timeoutMs?: number
  /** Aborts a pending login (a new one was started); rejects with {@link LoginFailedError}. */
  signal?: AbortSignal
  now?: () => number
}

/**
 * Runs one browser login and resolves with the tokens. The loopback server only listens on
 * 127.0.0.1, accepts exactly one callback with the matching `state`, and closes afterwards.
 */
export async function login(options: LoginOptions): Promise<TokenSet> {
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))

  let settle!: { resolve: (code: string) => void; reject: (error: Error) => void }
  const code = new Promise<string>((resolve, reject) => (settle = { resolve, reject }))
  // A timeout may reject before anyone awaits `code`; the await below still sees the error.
  code.catch(() => {})

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname !== '/callback') {
      res.writeHead(404).end()
      return
    }
    const ok = url.searchParams.get('state') === state && url.searchParams.get('code')
    res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(ok ? options.pages.done : options.pages.failed)
    if (ok) settle.resolve(url.searchParams.get('code')!)
    else
      settle.reject(
        new LoginFailedError(
          url.searchParams.get('error_description') ??
            url.searchParams.get('error') ??
            'state mismatch',
        ),
      )
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`
  const timer = setTimeout(
    () => settle.reject(new LoginTimeoutError('login timed out')),
    options.timeoutMs ?? 5 * 60_000,
  )
  const abort = () => settle.reject(new LoginFailedError('login cancelled'))
  if (options.signal?.aborted) abort()
  options.signal?.addEventListener('abort', abort, { once: true })

  try {
    const authorize = new URL(options.endpoints.authorization_endpoint)
    authorize.search = new URLSearchParams({
      response_type: 'code',
      client_id: options.clientId,
      redirect_uri: redirectUri,
      scope: options.scope,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString()
    await options.openExternal(authorize.toString())
    return await tokenRequest(
      options.endpoints.token_endpoint,
      {
        grant_type: 'authorization_code',
        client_id: options.clientId,
        code: await code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      },
      options.fetch,
      options.now ?? Date.now,
    )
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', abort)
    server.closeAllConnections()
    server.close()
  }
}

/** Ends the session at the issuer (Keycloak accepts the refresh token of a public client). */
export async function endSession(
  endpoints: OidcEndpoints,
  clientId: string,
  refreshToken: string,
  fetchFn: Fetch,
): Promise<void> {
  if (!endpoints.end_session_endpoint) return
  await fetchFn(endpoints.end_session_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, refresh_token: refreshToken }).toString(),
    signal: AbortSignal.timeout(10_000),
  })
}

/** The payload of a JWT, without checking it; null when it is not one. */
export function jwtClaims(token: string | null): Record<string, unknown> | null {
  if (!token) return null
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    )
    return payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * The user of a token set: from the ID token, else from the access token (Keycloak puts the
 * same profile claims into both; test issuers may send no ID token). Null without `sub`.
 */
export function tokenUser(tokens: Pick<TokenSet, 'accessToken' | 'idToken'>): TokenUser | null {
  const claims = jwtClaims(tokens.idToken) ?? jwtClaims(tokens.accessToken)
  const text = (key: string) => {
    const value = claims?.[key]
    return typeof value === 'string' && value.trim() ? value.trim() : null
  }
  const sub = text('sub')
  if (!sub) return null
  return { sub, name: text('name'), username: text('preferred_username'), email: text('email') }
}
