import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/** The notes-api checkout next to this repo; its dev stack serves the notes e2e test. */
export const NOTES_API_DIR = resolve(__dirname, '../../notes-api')
export const hasNotesApi = existsSync(join(NOTES_API_DIR, 'node_modules/jose'))

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address() as { port: number }
  await new Promise((r) => server.close(r))
  return port
}

export interface NotesStack {
  apiUrl: string
  /** The stack's test issuer: the app signs in there (`launchApp({ issuer: stack.issuer })`). */
  issuer: string
  /** Starts the stack (again) on the same ports and data dir. A restart forgets every login. */
  start(): Promise<void>
  stop(): Promise<void>
  /** Calls the API as the test user, like another device would. */
  api(path: string, init?: { method?: string; json?: unknown }): Promise<Response>
  dispose(): Promise<void>
}

/** notes-api + test issuer (tool/dev-stack.ts) on fixed free ports with a temp data dir. */
export async function notesStack(): Promise<NotesStack> {
  const port = await freePort()
  const issuerPort = await freePort()
  const dataDir = mkdtempSync(join(tmpdir(), 'tricorder-e2e-notes-'))
  const apiUrl = `http://127.0.0.1:${port}`
  let child: ChildProcess | null = null

  const stack: NotesStack = {
    apiUrl,
    issuer: '',
    async start() {
      child = spawn(
        process.execPath,
        [
          'tool/dev-stack.ts',
          '--port',
          String(port),
          '--issuer-port',
          String(issuerPort),
          '--data-dir',
          dataDir,
        ],
        { cwd: NOTES_API_DIR, stdio: ['ignore', 'pipe', 'inherit'] },
      )
      // The stack prints one JSON line once both listen: {"apiUrl", "issuer", "dataDir"}.
      const line = await new Promise<string>((resolveStart, reject) => {
        child!.stdout!.once('data', (chunk: Buffer) => resolveStart(chunk.toString()))
        child!.once('exit', (code) => reject(new Error(`dev-stack exited ${code}`)))
      })
      stack.issuer = (JSON.parse(line) as { issuer: string }).issuer
    },
    async stop() {
      const running = child
      child = null
      if (!running || running.exitCode !== null) return
      const exited = new Promise((r) => running.once('exit', r))
      running.kill('SIGTERM')
      await exited
    },
    async api(path, init = {}) {
      const { token } = (await (
        await fetch(`${apiUrl}/test/token`, { method: 'POST' })
      ).json()) as {
        token: string
      }
      return fetch(`${apiUrl}/api/v1${path}`, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(init.json === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: init.json === undefined ? undefined : JSON.stringify(init.json),
      })
    },
    async dispose() {
      await stack.stop()
      rmSync(dataDir, { recursive: true, force: true })
    },
  }
  await stack.start()
  return stack
}

/** Realm of the local Keycloak in ../notes-api (`pnpm kc:up`, docker-compose.dev.yml). */
export const LOCAL_ISSUER = 'http://localhost:8182/realms/kuckelsberg'

/** True when the local Keycloak answers; the Keycloak e2e test skips itself otherwise. */
export async function localKeycloakUp(): Promise<boolean> {
  try {
    const res = await fetch(`${LOCAL_ISSUER}/.well-known/openid-configuration`, {
      signal: AbortSignal.timeout(2000),
    })
    return res.ok
  } catch {
    return false
  }
}

export interface KeycloakApi {
  apiUrl: string
  dispose(): Promise<void>
}

/** The real notes-api (src/server.ts) against the local Keycloak, free port, temp data dir. */
export async function keycloakApi(): Promise<KeycloakApi> {
  const port = await freePort()
  const dataDir = mkdtempSync(join(tmpdir(), 'tricorder-e2e-notes-kc-'))
  const child = spawn(process.execPath, ['src/server.ts'], {
    cwd: NOTES_API_DIR,
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: dataDir,
      OIDC_ISSUER_URL: LOCAL_ISSUER,
      REQUIRED_GROUP: '/luna/portal-users',
    },
  })
  await new Promise<void>((resolveStart, reject) => {
    child.stdout!.once('data', () => resolveStart())
    child.once('exit', (code) => reject(new Error(`notes-api exited ${code}`)))
  })
  return {
    apiUrl: `http://127.0.0.1:${port}`,
    async dispose() {
      if (child.exitCode === null) {
        const exited = new Promise((r) => child.once('exit', r))
        child.kill('SIGTERM')
        await exited
      }
      rmSync(dataDir, { recursive: true, force: true })
    },
  }
}

const KEYCLOAK_ORIGIN = new URL(LOCAL_ISSUER).origin

/** Admin REST API of the local Keycloak (fixed dev credentials admin/admin). */
async function keycloakAdmin(path: string, init: RequestInit = {}): Promise<Response> {
  const login = await fetch(`${KEYCLOAK_ORIGIN}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: 'admin',
      password: 'admin',
    }),
  })
  const { access_token } = (await login.json()) as { access_token: string }
  const res = await fetch(`${KEYCLOAK_ORIGIN}/admin/realms/kuckelsberg${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${access_token}` },
  })
  if (!res.ok) throw new Error(`Keycloak admin ${path}: HTTP ${res.status}`)
  return res
}

export interface OfflineSession {
  id: string
  start: number
}

/** Offline sessions (refresh tokens with offline_access) of a user at the client `tricorder`. */
export async function offlineSessions(username: string): Promise<OfflineSession[]> {
  const [user] = (await (await keycloakAdmin(`/users?username=${username}&exact=true`)).json()) as {
    id: string
  }[]
  const [client] = (await (await keycloakAdmin('/clients?clientId=tricorder')).json()) as {
    id: string
  }[]
  return (await (
    await keycloakAdmin(`/users/${user!.id}/offline-sessions/${client!.id}`)
  ).json()) as OfflineSession[]
}

/** Ends an offline session, as "Sign out" in the admin console (Users → Sessions) does. */
export async function endOfflineSession(id: string): Promise<void> {
  await keycloakAdmin(`/sessions/${id}?isOffline=true`, { method: 'DELETE' })
}

/** Ends every offline session of a test user, so a broken run leaves nothing for the next. */
export async function endAllOfflineSessions(username: string): Promise<void> {
  for (const session of await offlineSessions(username)) await endOfflineSession(session.id)
}
