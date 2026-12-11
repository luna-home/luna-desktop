/**
 * A tiny OpenID provider for the app's own tests (Vitest and Playwright), never for production.
 * Every authorize request logs in at once as the configured user (no login page) and redirects
 * to the loopback callback. Supports authorization code + PKCE S256, refresh tokens, an
 * end-session endpoint and an ID token with profile claims.
 *
 * Tokens are signed with HS256 and a random key: the app never checks signatures (servers do),
 * so no JWT library is needed. For notes-api, which verifies tokens, use the issuer of
 * `../notes-api/tool/dev-stack.ts`.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface TestUser {
  sub: string
  name?: string
  preferred_username?: string
  email?: string
}

export interface TestIssuerOptions {
  /** Path of the issuer below the server, like a Keycloak realm. */
  path?: string
  user?: TestUser
  /** Lifetime of access tokens in seconds. */
  accessTtl?: number
}

export interface TestIssuer {
  issuer: string
  /** Invalidates every refresh token (like ending the session in Keycloak). */
  revokeAll(): void
  /** The user of the next login. */
  setUser(user: TestUser): void
  /** Refuse the next authorize request with `access_denied` instead of logging in. */
  denyNext(): void
  /** Requests seen, as `METHOD /path` without the issuer path. */
  calls: string[]
  close(): Promise<void>
  server: Server
}

export const TEST_USER: TestUser = {
  sub: 'test-user',
  name: 'Patrick Kuckelsberg',
  preferred_username: 'tester',
  email: 'tester@example.org',
}

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString('base64url')

export async function startTestIssuer(options: TestIssuerOptions = {}): Promise<TestIssuer> {
  const path = options.path ?? '/realms/test'
  const accessTtl = options.accessTtl ?? 300
  const key = randomBytes(32)
  let user = options.user ?? TEST_USER
  let deny = false
  let issuer = ''
  const calls: string[] = []
  const codes = new Map<string, { challenge: string; redirectUri: string; clientId: string }>()
  const refreshTokens = new Map<string, TestUser>()

  const sign = (claims: Record<string, unknown>, ttl: number) => {
    const now = Math.floor(Date.now() / 1000)
    const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
    const body = b64url(JSON.stringify({ iss: issuer, iat: now, exp: now + ttl, ...claims }))
    const signature = b64url(createHmac('sha256', key).update(`${head}.${body}`).digest())
    return `${head}.${body}.${signature}`
  }

  const tokens = (who: TestUser) => {
    const refresh = b64url(randomBytes(24))
    refreshTokens.set(refresh, who)
    return {
      access_token: sign({ ...who, aud: ['notes-api', 'account'], typ: 'Bearer' }, accessTtl),
      id_token: sign({ ...who, aud: 'tricorder', typ: 'ID' }, accessTtl),
      token_type: 'Bearer',
      expires_in: accessTtl,
      refresh_token: refresh,
      scope: 'openid profile email offline_access',
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const route = url.pathname.startsWith(path) ? url.pathname.slice(path.length) : url.pathname
    calls.push(`${req.method} ${route}`)
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    try {
      if (route === '/.well-known/openid-configuration')
        return json(200, {
          issuer,
          authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
          token_endpoint: `${issuer}/protocol/openid-connect/token`,
          end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
          code_challenge_methods_supported: ['S256'],
        })
      if (route === '/protocol/openid-connect/auth') {
        const p = url.searchParams
        const redirectUri = p.get('redirect_uri') ?? ''
        if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(redirectUri))
          return json(400, { error: 'invalid_request', error_description: 'loopback only' })
        if (p.get('code_challenge_method') !== 'S256' || !p.get('code_challenge'))
          return json(400, { error: 'invalid_request', error_description: 'PKCE S256 required' })
        const target = new URL(redirectUri)
        target.searchParams.set('state', p.get('state') ?? '')
        if (deny) {
          deny = false
          target.searchParams.set('error', 'access_denied')
        } else {
          const code = b64url(randomBytes(16))
          codes.set(code, {
            challenge: p.get('code_challenge')!,
            redirectUri,
            clientId: p.get('client_id') ?? '',
          })
          target.searchParams.set('code', code)
        }
        res.writeHead(302, { Location: target.toString() })
        return res.end()
      }
      if (route === '/protocol/openid-connect/token' && req.method === 'POST') {
        let raw = ''
        for await (const chunk of req) raw += String(chunk)
        const p = new URLSearchParams(raw)
        if (p.get('grant_type') === 'authorization_code') {
          const entry = codes.get(p.get('code') ?? '')
          codes.delete(p.get('code') ?? '')
          const challenge = b64url(
            createHash('sha256')
              .update(p.get('code_verifier') ?? '')
              .digest(),
          )
          if (
            !entry ||
            entry.challenge !== challenge ||
            entry.redirectUri !== p.get('redirect_uri') ||
            entry.clientId !== p.get('client_id')
          )
            return json(400, { error: 'invalid_grant', error_description: 'bad code' })
          return json(200, tokens(user))
        }
        if (p.get('grant_type') === 'refresh_token') {
          const old = p.get('refresh_token') ?? ''
          const who = refreshTokens.get(old)
          refreshTokens.delete(old)
          if (!who)
            return json(400, { error: 'invalid_grant', error_description: 'Session not active' })
          return json(200, tokens(who))
        }
        return json(400, { error: 'unsupported_grant_type' })
      }
      if (route === '/protocol/openid-connect/logout' && req.method === 'POST') {
        let raw = ''
        for await (const chunk of req) raw += String(chunk)
        refreshTokens.delete(new URLSearchParams(raw).get('refresh_token') ?? '')
        res.writeHead(204)
        return res.end()
      }
      json(404, { error: 'not found' })
    } catch (error) {
      json(500, { error: String(error) })
    }
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`

  return {
    issuer,
    revokeAll: () => refreshTokens.clear(),
    setUser: (next) => {
      user = next
    },
    denyNext: () => {
      deny = true
    },
    calls,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
    server,
  }
}

/** Follows the authorize redirect like a browser would, which ends at the loopback callback. */
export async function browser(url: string): Promise<void> {
  const res = await fetch(url)
  await res.text()
}
