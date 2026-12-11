/// <reference types="vite/client" />
/// <reference types="electron-vite/node" />

/**
 * `LUNA_AUTH_ISSUER_DEFAULT` at build time (empty when unset): the login server built into the app.
 * Replaced by `define` in the main build (electron.vite.config.mts); read only in `index.ts`.
 */
declare const __LUNA_AUTH_ISSUER__: string

declare namespace NodeJS {
  interface ProcessEnv {
    /** Overrides the userData directory (settings, secrets, logs). Validated in `src/main/app-env.ts`. */
    readonly TRICORDER_USER_DATA?: string
    /** Logbuch database, overrides the setting `dbPath`. Validated in `src/main/app-env.ts`. */
    readonly LOGBUCH_DB?: string
    /** notes-api server, overrides the setting `serverUrl`. Validated in `src/main/app-env.ts`. */
    readonly NOTES_API_URL?: string
    /** Login server (OpenID Connect issuer), overrides the setting `authIssuer`. Validated in `src/main/app-env.ts`. */
    readonly LUNA_AUTH_ISSUER?: string
  }
}
