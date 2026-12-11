import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import type {
  ArgsFor,
  MethodInput,
  MethodName,
  MethodResult,
  SettingsOf,
  SettingsPatch,
} from '@shared/contract'
import { AuthRequiredError, AuthUnavailableError, type AuthUser } from '@shared/auth'
import type { ServiceAuth, ServiceContext } from '@shared/define-service'
import type { SettableServiceState, StatusReason } from '@shared/service'

import { type NotesContract, notesContract } from '../contract'
import { manifest } from '../manifest'
import type { NotesTexts } from '../main/runtime'

type C = NotesContract
type Handler = (input: unknown) => unknown

export const FAKE_USER: AuthUser = { sub: 'u1', name: null, username: 'patrick', email: null }

/**
 * The app's login as notes sees it (`ctx.auth`): signed in as {@link FAKE_USER}, tokens `a1`,
 * `a2`, ... (a new one per forced refresh). `signOut`/`signIn` notify like the app does.
 */
export function fakeAuth() {
  let user: AuthUser | null = FAKE_USER
  let current: string | null = null
  const listeners = new Set<(user: AuthUser | null) => void>()
  const state = { issued: 0, unreachable: false }
  const set = (next: AuthUser | null) => {
    user = next
    current = null
    for (const listener of listeners) listener(next)
  }
  const auth: ServiceAuth = {
    user: () => user,
    accessToken: async ({ force = false } = {}) => {
      if (!user) throw new AuthRequiredError()
      if (state.unreachable)
        throw new AuthUnavailableError('http://sso.test/realms/k: fetch failed')
      if (force || !current) current = `a${++state.issued}`
      return current
    },
    onChange: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  return {
    auth,
    state,
    signOut: () => set(null),
    signIn: (next: AuthUser = FAKE_USER) => set(next),
  }
}

/** A `ServiceContext` that records handlers, events, status and notifications, like the host. */
export function fakeContext(
  initial: SettingsPatch<C> = {},
  { secrets = true, auth = fakeAuth().auth }: { secrets?: boolean; auth?: ServiceAuth } = {},
) {
  const handlers = new Map<string, Handler>()
  const events: string[] = []
  const statuses: { state: SettableServiceState; reason?: StatusReason }[] = []
  const notifications: { title: string; body: string }[] = []
  const listeners = new Set<(next: SettingsOf<C>, previous: SettingsOf<C>) => void>()
  const scheduled = new Set<() => void | Promise<void>>()
  const secretStore = new Map<string, string>()
  let settings = notesContract.settings.parse(initial)

  const ctx: ServiceContext<C> = {
    manifest,
    handle(method, fn) {
      handlers.set(method, fn as Handler)
    },
    emit(event, ..._data) {
      events.push(event)
    },
    settings: {
      get: () => settings,
      async set(patch) {
        const previous = settings
        settings = notesContract.settings.parse({ ...settings, ...patch })
        for (const listener of listeners) listener(settings, previous)
        return settings
      },
      onChange(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
    secrets: {
      available: () => secrets,
      get: async (key) => secretStore.get(key),
      async set(key, value) {
        if (value === undefined) secretStore.delete(key)
        else secretStore.set(key, value)
      },
    },
    auth,
    status: {
      set(state, reason) {
        statuses.push({ state, reason })
      },
    },
    schedule(_ms, fn) {
      scheduled.add(fn)
      return () => scheduled.delete(fn)
    },
    notify(title, body) {
      notifications.push({ title, body })
    },
    log: { info() {}, warn() {}, error() {} },
  }

  /** Calls a method like the host: input and output pass the contract schemas. */
  async function call<K extends MethodName<C>>(
    method: K,
    ...args: ArgsFor<MethodInput<C, K>>
  ): Promise<MethodResult<C, K>> {
    const spec = notesContract.methods[method]
    const handler = handlers.get(method)
    if (!handler) throw new Error(`no handler for ${method}`)
    const output = await handler(spec.input.parse(args[0]))
    return spec.output.parse(output) as MethodResult<C, K>
  }

  return {
    ctx,
    call,
    events,
    statuses,
    notifications,
    secretStore,
    settings: () => settings,
    lastStatus: () => statuses.at(-1),
    tick: async () => {
      for (const fn of scheduled) await fn()
    },
  }
}

export const texts: NotesTexts = {
  due: (when) => `due ${when}`,
  manyTitle: 'many',
  many: (count) => `${count} due`,
  formatDue: (dueAt) => dueAt,
}

/** Follows the authorize redirect like a browser would, which ends at the loopback callback. */
export const browser = async (url: string) => {
  const res = await fetch(url)
  await res.text()
}

export const NOTES_API_DIR = fileURLToPath(new URL('../../../../../notes-api', import.meta.url))

/** notes-api checkout with dependencies next to this repo (for the contract tests). */
export const hasNotesApi = existsSync(`${NOTES_API_DIR}/node_modules/jose`)

export interface DevStack {
  apiUrl: string
  issuer: string
  /** Ends every login at the test issuer. */
  revoke(): Promise<void>
  /** A fresh access token of the test user, for calls straight to the API. */
  token(): Promise<string>
  stop(): void
  process: ChildProcess
}

/** Starts `notes-api/tool/dev-stack.ts` (API + test issuer, temp DB). */
export async function startDevStack(args: string[] = []): Promise<DevStack> {
  const child = spawn(process.execPath, ['tool/dev-stack.ts', ...args], {
    cwd: NOTES_API_DIR,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const line = await new Promise<string>((resolve, reject) => {
    child.stdout!.once('data', (d: Buffer) => resolve(d.toString().split('\n')[0]!))
    child.once('exit', (code) => reject(new Error(`dev-stack exited ${code}`)))
  })
  const { apiUrl, issuer } = JSON.parse(line) as { apiUrl: string; issuer: string }
  return {
    apiUrl,
    issuer,
    revoke: async () => void (await fetch(`${apiUrl}/test/revoke`, { method: 'POST' })),
    token: async () =>
      (
        (await (await fetch(`${apiUrl}/test/token`, { method: 'POST' })).json()) as {
          token: string
        }
      ).token,
    stop: () => child.kill('SIGTERM'),
    process: child,
  }
}
