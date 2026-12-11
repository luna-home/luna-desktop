/**
 * The app's one login (OpenID Connect against Keycloak): state for the renderer, browser login,
 * token refresh (one at a time), logout and the stored login. Electron-free: secrets, fetch and
 * the browser are passed in, so it runs under Vitest.
 *
 * Stored per login server as one secret `auth@<issuer>`: the refresh token plus the user of the
 * last login, so an offline start still knows who is signed in. Without OS encryption nothing is
 * stored and the login lasts until the app quits.
 */
import {
  AuthRequiredError,
  type AuthReason,
  type AuthStatus,
  AuthUnavailableError,
  type AuthUser,
} from '@shared/auth'
import type { Dispose, ServiceLogger, ServiceSecrets } from '@shared/define-service'

import type { ResolvedIssuer } from './issuer'
import {
  discover,
  endSession,
  InvalidGrantError,
  login,
  LoginTimeoutError,
  type OidcEndpoints,
  refreshTokens,
  type TokenSet,
  tokenUser,
} from './oidc'

/** The Keycloak client of the desktop app (public, PKCE, loopback redirect). */
export const CLIENT_ID = 'tricorder'
export const SCOPE = 'openid profile email offline_access'

export interface AuthSessionOptions {
  /** The login server in use; asked again on every login and after `reload()`. */
  issuer(): ResolvedIssuer | null
  secrets: ServiceSecrets
  fetch: typeof fetch
  openExternal(url: string): Promise<void>
  /** HTML for the browser tab after the redirect, in the app's language. */
  pages: { done: string; failed: string }
  log: ServiceLogger
  now?: () => number
  loginTimeoutMs?: number
}

interface Stored {
  refreshToken: string
  user: AuthUser
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export class AuthSession {
  private issuer: ResolvedIssuer | null = null
  private endpoints: OidcEndpoints | null = null
  private user: AuthUser | null = null
  private tokens: TokenSet | null = null
  private refreshToken: string | null = null
  private reason: AuthReason | undefined
  private signingIn: AbortController | null = null
  private pendingRefresh: Promise<string> | null = null
  /** Bumped on every login, logout and reload: a refresh of an older session must not win. */
  private generation = 0
  private readonly statusListeners = new Set<(status: AuthStatus) => void>()
  private readonly userListeners = new Set<(user: AuthUser | null) => void>()
  private readonly now: () => number

  constructor(private readonly options: AuthSessionOptions) {
    this.now = options.now ?? Date.now
  }

  /** Loads the stored login of the current login server; call once at start. */
  async init(): Promise<void> {
    await this.reload()
  }

  /**
   * Re-reads the login server (setting changed) and its stored login. A login of another server
   * is never reused: the stored secret is keyed by the issuer.
   */
  async reload(): Promise<void> {
    const next = this.options.issuer()
    const same = next?.url === this.issuer?.url
    this.issuer = next
    if (same && this.user) {
      this.emitStatus()
      return
    }
    this.generation++
    this.signingIn?.abort()
    this.signingIn = null
    this.endpoints = null
    this.tokens = null
    this.pendingRefresh = null
    this.reason = next ? undefined : { code: 'issuerMissing' }
    const stored = next ? await this.readStored(next.url) : null
    this.refreshToken = stored?.refreshToken ?? null
    this.setUser(stored?.user ?? null)
    this.options.log.info(
      `login server ${next ? `${next.url} (${next.source})` : '(none)'}, ${
        stored ? `signed in as ${describe(stored.user)}` : 'signed out'
      }`,
    )
    this.emitStatus()
  }

  status(): AuthStatus {
    return {
      state: this.signingIn ? 'signingIn' : this.user ? 'signedIn' : 'signedOut',
      ...(this.user ? { user: this.user } : {}),
      ...(this.reason ? { reason: this.reason } : {}),
      issuer: this.issuer?.url ?? null,
      issuerSource: this.issuer?.source ?? null,
      persistent: this.options.secrets.available(),
    }
  }

  currentUser(): AuthUser | null {
    return this.user
  }

  /**
   * Runs the browser login and resolves with the resulting status. A failure is not thrown but
   * ends in `signedOut` with a reason. A second call cancels a pending browser login and starts
   * over (the user closed the tab and tries again).
   */
  async login(): Promise<AuthStatus> {
    this.issuer = this.options.issuer()
    const issuer = this.issuer
    if (!issuer) {
      this.reason = { code: 'issuerMissing' }
      this.emitStatus()
      return this.status()
    }
    this.signingIn?.abort()
    const controller = new AbortController()
    this.signingIn = controller
    const generation = ++this.generation
    this.reason = undefined
    this.emitStatus()

    try {
      const endpoints = await this.discover(issuer.url).catch((error: unknown) => {
        throw new ReasonError({ code: 'issuerUnreachable', detail: message(error) })
      })
      const tokens = await login({
        endpoints,
        clientId: CLIENT_ID,
        scope: SCOPE,
        openExternal: this.options.openExternal,
        fetch: this.options.fetch,
        pages: this.options.pages,
        timeoutMs: this.options.loginTimeoutMs,
        signal: controller.signal,
        now: this.now,
      })
      const user = tokenUser(tokens)
      if (!user) throw new ReasonError({ code: 'loginFailed', detail: 'token without subject' })
      if (generation !== this.generation) return this.status()
      this.tokens = tokens
      this.refreshToken = tokens.refreshToken
      this.signingIn = null
      this.setUser(user)
      await this.store()
      this.options.log.info(`signed in as ${describe(user)}`)
    } catch (error) {
      // A newer login or a reload took over; its outcome counts, not this one.
      if (generation !== this.generation) return this.status()
      this.signingIn = null
      this.reason =
        error instanceof ReasonError
          ? error.reason
          : error instanceof LoginTimeoutError
            ? { code: 'loginTimeout', detail: error.message }
            : { code: 'loginFailed', detail: message(error) }
      this.options.log.warn(`login failed: ${this.reason.code} (${this.reason.detail ?? ''})`)
    }
    this.emitStatus()
    return this.status()
  }

  /**
   * Ends the session at the login server when it can be reached, then forgets the login locally
   * in any case.
   */
  async logout(): Promise<AuthStatus> {
    const refresh = this.refreshToken
    const issuer = this.issuer
    this.generation++
    this.signingIn?.abort()
    this.signingIn = null
    this.tokens = null
    this.refreshToken = null
    this.pendingRefresh = null
    this.reason = undefined
    const user = this.user
    this.setUser(null)
    if (issuer) await this.clearStored(issuer.url)
    this.emitStatus()
    if (refresh && issuer) {
      try {
        await endSession(await this.discover(issuer.url), CLIENT_ID, refresh, this.options.fetch)
      } catch (error) {
        this.options.log.warn('could not end the session at the login server', message(error))
      }
    }
    if (user) this.options.log.info(`signed out ${describe(user)}`)
    return this.status()
  }

  /**
   * A valid access token, refreshed when needed (one refresh at a time, `force` skips the cached
   * one). Throws {@link AuthRequiredError} when signed out or when the login server rejected the
   * stored login (the app then shows "expired"), {@link AuthUnavailableError} when the login
   * server cannot be reached.
   */
  accessToken(options: { force?: boolean } = {}): Promise<string> {
    if (!this.user || !this.issuer) return Promise.reject(new AuthRequiredError())
    if (this.tokens && !options.force && this.tokens.expiresAt > this.now()) {
      return Promise.resolve(this.tokens.accessToken)
    }
    this.pendingRefresh ??= this.refresh().finally(() => {
      this.pendingRefresh = null
    })
    return this.pendingRefresh
  }

  /** Status for the renderer (IPC event). */
  onStatus(listener: (status: AuthStatus) => void): Dispose {
    this.statusListeners.add(listener)
    return () => this.statusListeners.delete(listener)
  }

  /** Called when the signed-in user changes (sign in, sign out, other user); not on refresh. */
  onUserChange(listener: (user: AuthUser | null) => void): Dispose {
    this.userListeners.add(listener)
    return () => this.userListeners.delete(listener)
  }

  private async refresh(): Promise<string> {
    const issuer = this.issuer
    const refresh = this.refreshToken
    const generation = this.generation
    if (!issuer || !refresh) throw new AuthRequiredError()
    let next: TokenSet
    try {
      next = await refreshTokens(
        await this.discover(issuer.url),
        CLIENT_ID,
        refresh,
        this.options.fetch,
        this.now,
      )
    } catch (error) {
      if (generation !== this.generation) throw new AuthRequiredError()
      if (error instanceof InvalidGrantError) {
        this.options.log.warn('the login server rejected the stored login', error.message)
        this.generation++
        this.tokens = null
        this.refreshToken = null
        this.reason = { code: 'expired', detail: error.message }
        this.setUser(null)
        await this.clearStored(issuer.url)
        this.emitStatus()
        throw new AuthRequiredError(`login expired: ${error.message}`)
      }
      throw new AuthUnavailableError(`${issuer.url}: ${message(error)}`)
    }
    if (generation !== this.generation) throw new AuthRequiredError()
    this.tokens = next
    const rotated = next.refreshToken !== null && next.refreshToken !== this.refreshToken
    this.refreshToken = next.refreshToken ?? refresh
    // Keep the profile current (name or e-mail changed in Keycloak); same sub, so no user change.
    const user = tokenUser(next)
    const changed =
      user && user.sub === this.user?.sub && JSON.stringify(user) !== JSON.stringify(this.user)
    if (changed) {
      this.user = user
      this.emitStatus()
    }
    if (rotated || changed) await this.store()
    return next.accessToken
  }

  private async discover(issuer: string): Promise<OidcEndpoints> {
    this.endpoints ??= await discover(issuer, this.options.fetch)
    return this.endpoints
  }

  private secretKey(issuer: string) {
    return `auth@${issuer}`
  }

  private async readStored(issuer: string): Promise<Stored | null> {
    if (!this.options.secrets.available()) return null
    const raw = await this.options.secrets.get(this.secretKey(issuer))
    if (!raw) return null
    try {
      const value = JSON.parse(raw) as Partial<Stored>
      if (typeof value.refreshToken === 'string' && typeof value.user?.sub === 'string') {
        return value as Stored
      }
    } catch {
      // fall through: an unreadable entry counts as no login
    }
    this.options.log.warn('stored login is unreadable, signing out')
    await this.clearStored(issuer)
    return null
  }

  private async store(): Promise<void> {
    if (!this.issuer || !this.user || !this.refreshToken) return
    if (!this.options.secrets.available()) {
      this.options.log.warn('no OS encryption: the login only lasts until the app quits')
      return
    }
    const value: Stored = { refreshToken: this.refreshToken, user: this.user }
    try {
      await this.options.secrets.set(this.secretKey(this.issuer.url), JSON.stringify(value))
    } catch (error) {
      this.options.log.error('saving the login failed', error)
    }
  }

  private async clearStored(issuer: string): Promise<void> {
    if (!this.options.secrets.available()) return
    try {
      await this.options.secrets.set(this.secretKey(issuer), undefined)
    } catch (error) {
      this.options.log.error('removing the stored login failed', error)
    }
  }

  private setUser(user: AuthUser | null): void {
    const before = this.user
    this.user = user
    if (before?.sub === user?.sub) return
    for (const listener of this.userListeners) {
      try {
        listener(user)
      } catch (error) {
        this.options.log.error('auth listener failed', error)
      }
    }
  }

  private emitStatus(): void {
    const status = this.status()
    for (const listener of this.statusListeners) {
      try {
        listener(status)
      } catch (error) {
        this.options.log.error('auth status listener failed', error)
      }
    }
  }
}

class ReasonError extends Error {
  constructor(readonly reason: AuthReason) {
    super(reason.detail ?? reason.code)
  }
}

const describe = (user: AuthUser) => user.username ?? user.sub
