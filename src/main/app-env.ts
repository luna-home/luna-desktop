import { isAbsolute } from 'node:path'

import { z } from 'zod'

// An unset or empty variable means "not set". Paths must be absolute: a relative LOGBUCH_DB
// would resolve against the cwd, which differs between `pnpm dev`, the packaged app and the
// Python CLI, so app and CLI would silently use different files.
const absolutePath = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined)
  .refine((value) => value === undefined || isAbsolute(value), {
    message: 'must be an absolute path',
  })

// An unset or empty variable means "not set"; otherwise an http(s) URL without path, query or
// hash (the notes-api base, e.g. a local dev stack on http://127.0.0.1:3080).
const serverUrl = z
  .string()
  .optional()
  .transform((value) => value?.trim().replace(/\/+$/, '') || undefined)
  .refine((value) => value === undefined || /^https?:\/\/[^/?#\s]+$/.test(value), {
    message: 'must be an http(s) URL without path, e.g. https://notes.example.org',
  })

/**
 * http(s) URL of an OpenID Connect issuer, usually with a path (a Keycloak realm, e.g.
 * https://auth.example.org/realms/luna), without query or hash. Shared by the variable
 * `LUNA_AUTH_ISSUER`, the app setting `authIssuer` and the build default
 * (`LUNA_AUTH_ISSUER_DEFAULT`, read only by electron.vite.config.mts, so not in this schema).
 */
export const ISSUER_URL_PATTERN = /^https?:\/\/[^/?#\s]+(\/[^?#\s]*)?$/
export const ISSUER_URL_MESSAGE =
  'must be an http(s) URL of an OpenID Connect issuer, e.g. https://auth.example.org/realms/luna'

/** Trims and drops trailing slashes (discovery appends its own path); empty becomes undefined. */
export const normalizeIssuer = (value: string | undefined): string | undefined =>
  value?.trim().replace(/\/+$/, '') || undefined

// An unset or empty variable means "not set".
const issuerUrl = z
  .string()
  .optional()
  .transform(normalizeIssuer)
  .refine((value) => value === undefined || ISSUER_URL_PATTERN.test(value), {
    message: ISSUER_URL_MESSAGE,
  })

/** Environment variables the main process reads. Validated once at startup. */
export const envSchema = z.object({
  /** Logbuch database; overrides the setting `dbPath`. The Python CLI reads the same variable. */
  LOGBUCH_DB: absolutePath,
  /** userData folder (settings, secrets, logs), e.g. for tests. */
  TRICORDER_USER_DATA: absolutePath,
  /** Server of the notes service; overrides the setting `serverUrl`. */
  NOTES_API_URL: serverUrl,
  /** Login server (Keycloak realm); overrides the app setting `authIssuer` and the build default. */
  LUNA_AUTH_ISSUER: issuerUrl,
})

export type AppEnv = z.output<typeof envSchema>

export type EnvResult = { ok: true; env: AppEnv } | { ok: false; message: string }

export function parseEnv(source: NodeJS.ProcessEnv): EnvResult {
  const parsed = envSchema.safeParse(source)
  if (parsed.success) return { ok: true, env: parsed.data }
  return { ok: false, message: z.prettifyError(parsed.error) }
}
