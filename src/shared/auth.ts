/**
 * The app's login, as main, preload, renderer and services see it. Zod-free: the preload may
 * import it. The login itself lives in `src/main/auth/`.
 */

/** Who is logged in, from the token claims. Name and e-mail need the scopes `profile`/`email`. */
export interface AuthUser {
  sub: string
  name: string | null
  username: string | null
  email: string | null
}

/**
 * Why the app is signed out or the last login failed; translated as `auth.reasons.<code>`.
 * - `issuerMissing`: no login server (no variable, setting or build default).
 * - `issuerUnreachable`: the login server did not answer (discovery failed).
 * - `loginFailed`: the browser login was refused or cancelled.
 * - `loginTimeout`: the browser login was not finished within 5 minutes.
 * - `expired`: the login server rejected the stored login (session ended, revoked).
 */
export type AuthReasonCode =
  'issuerMissing' | 'issuerUnreachable' | 'loginFailed' | 'loginTimeout' | 'expired'

export interface AuthReason {
  code: AuthReasonCode
  /** Technical detail, shown verbatim. */
  detail?: string
}

export type AuthState = 'signedOut' | 'signingIn' | 'signedIn'

export type IssuerSource = 'env' | 'settings' | 'build'

export interface AuthStatus {
  state: AuthState
  /** Set when signed in (also offline, from the last login). */
  user?: AuthUser
  reason?: AuthReason
  /** The login server in use; null when none is known. */
  issuer: string | null
  issuerSource: IssuerSource | null
  /** False without OS encryption: the login only lasts until the app quits. */
  persistent: boolean
}

/** Thrown by `ctx.auth.accessToken()` when nobody is signed in (or the login just expired). */
export class AuthRequiredError extends Error {
  constructor(message = 'not signed in') {
    super(message)
    this.name = 'AuthRequiredError'
  }
}

/** Thrown by `ctx.auth.accessToken()` when the login server cannot be reached to refresh. */
export class AuthUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AuthUnavailableError'
  }
}

/** Initials for the avatar: from the name, else the user name; at most two, upper case. */
export function initials(user: Pick<AuthUser, 'name' | 'username'>): string {
  const words = (user.name ?? user.username ?? '')
    .split(/[\s._@-]+/)
    .map((word) => word.trim())
    .filter(Boolean)
  if (!words.length) return '?'
  const letters = user.name
    ? [words[0]!, ...(words.length > 1 ? [words.at(-1)!] : [])]
    : [words[0]!]
  return letters
    .map((word) => [...word][0]!)
    .join('')
    .toLocaleUpperCase()
}
