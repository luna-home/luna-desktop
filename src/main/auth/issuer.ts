/**
 * Which login server (OpenID Connect issuer) the app uses: `LUNA_AUTH_ISSUER` > the app setting
 * `authIssuer` > the default built into the app (`LUNA_AUTH_ISSUER_DEFAULT` at build time).
 */
import { ISSUER_URL_PATTERN, normalizeIssuer } from '../app-env'

export type IssuerSource = 'env' | 'settings' | 'build'

export interface ResolvedIssuer {
  url: string
  source: IssuerSource
}

export function resolveIssuer(inputs: {
  /** Already validated by `parseEnv`. */
  env: string | undefined
  /** Already validated by the app settings schema. */
  settings: string | undefined
  /** Baked in at build time; checked again here, an invalid value counts as none. */
  build: string | undefined
}): ResolvedIssuer | null {
  if (inputs.env) return { url: inputs.env, source: 'env' }
  if (inputs.settings) return { url: inputs.settings, source: 'settings' }
  const build = normalizeIssuer(inputs.build)
  if (build && ISSUER_URL_PATTERN.test(build)) return { url: build, source: 'build' }
  return null
}
