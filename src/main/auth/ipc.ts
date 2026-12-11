/**
 * IPC of the app's login (`host:auth:*`): state, login, logout and the login server, plus the
 * push event on every change. Only the app's own renderer may call it.
 */
import type { ServiceLogger } from '@shared/define-service'
import { HOST_CHANNELS } from '@shared/ipc'

import { errorMessage, fail, ok, type IpcRegistrar } from '../service-host'
import { SettingsValidationError } from '../settings-store'
import type { AuthSession } from './session'

export function setupAuthIpc(deps: {
  ipc: IpcRegistrar
  session: AuthSession
  /** Saves the login server in the app settings; rejects with `SettingsValidationError`. */
  saveIssuer(url: string): Promise<void>
  broadcast(channel: string, payload: unknown): void
  isTrustedSender?(event: unknown): boolean
  log: ServiceLogger
}): { dispose(): void } {
  const { ipc, session, log } = deps
  const channels: string[] = []

  const handle = (channel: string, fn: (...args: unknown[]) => unknown) => {
    channels.push(channel)
    ipc.handle(channel, async (event, ...args) => {
      if (deps.isTrustedSender && !deps.isTrustedSender(event)) {
        log.warn('rejected an auth IPC call from an untrusted frame')
        return fail('failed', 'untrusted sender')
      }
      try {
        return ok(await fn(...args))
      } catch (error) {
        if (error instanceof SettingsValidationError) return fail('invalid-input', error.message)
        log.error(`${channel} failed`, error)
        return fail('failed', errorMessage(error))
      }
    })
  }

  handle(HOST_CHANNELS.authState, () => session.status())
  handle(HOST_CHANNELS.authLogin, () => session.login())
  handle(HOST_CHANNELS.authLogout, () => session.logout())
  handle(HOST_CHANNELS.authSetIssuer, async (url) => {
    if (typeof url !== 'string') throw new SettingsValidationError('login server must be a string')
    await deps.saveIssuer(url)
    await session.reload()
    return session.status()
  })
  const off = session.onStatus((status) => deps.broadcast(HOST_CHANNELS.authChanged, status))

  return {
    dispose() {
      off()
      for (const channel of channels) ipc.removeHandler(channel)
    },
  }
}
