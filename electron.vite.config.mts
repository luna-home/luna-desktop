import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'electron-vite'

// Terminals inside VS Code (and Claude Code) export ELECTRON_RUN_AS_NODE=1. electron-vite
// passes its own environment to the Electron it spawns, which would then start as plain Node.
delete process.env.ELECTRON_RUN_AS_NODE

const dir = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export const alias = {
  '@renderer': dir('./src/renderer'),
  '@shared': dir('./src/shared'),
  '@services': dir('./src/services'),
}

// The login server built into the app: LUNA_AUTH_ISSUER_DEFAULT, set only in .env.prod, so a
// local or test build never ships the local Keycloak. Only the main build gets it; at run time
// LUNA_AUTH_ISSUER and the app setting win. Release builds: `LUNA_ENV=prod direnv exec . pnpm build:mac`.
const buildIssuer = process.env.LUNA_AUTH_ISSUER_DEFAULT?.trim().replace(/\/+$/, '') ?? ''
if (buildIssuer && !/^https?:\/\/[^/?#\s]+(\/[^?#\s]*)?$/.test(buildIssuer)) {
  throw new Error(
    `LUNA_AUTH_ISSUER_DEFAULT must be an http(s) URL of an OpenID Connect issuer: ${buildIssuer}`,
  )
}

// No .env files: direnv loads .env.$LUNA_ENV into the process (see .envrc).
export default defineConfig({
  main: {
    envDir: false,
    resolve: { alias },
    define: { __LUNA_AUTH_ISSUER__: JSON.stringify(buildIssuer) },
  },
  preload: {
    envDir: false,
    resolve: { alias },
  },
  renderer: {
    envDir: false,
    resolve: { alias },
    plugins: [vue(), tailwindcss()],
    // Renderer warnings, errors and unhandled rejections (Vue warnings too) in the dev terminal.
    // Vite only turns this on by itself when it detects a coding agent.
    server: { forwardConsole: true },
  },
})
