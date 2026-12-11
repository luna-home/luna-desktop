import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import type { Unsubscribe } from '@shared/api'
import type { AuthStatus } from '@shared/auth'
import { unwrapResult } from '@shared/ipc'

import { BridgeUnavailableError, getBridge } from './client'

/**
 * The app's login as the renderer sees it: the status from `host:auth:state` plus every push of
 * `host:auth:changed`. Loaded once before mount, so a signed-in app never flashes the login
 * screen. The login itself runs in the main process.
 */
export const useAuthStore = defineStore('auth', () => {
  /** Undefined until loaded, and without a bridge (the frame shows the bridge alert then). */
  const status = ref<AuthStatus>()
  /** Why the last logout or setIssuer call failed (IPC error, invalid URL). */
  const error = ref<unknown>()
  let off: Unsubscribe | undefined

  const signedIn = computed(() => status.value?.state === 'signedIn')
  const user = computed(() => (signedIn.value ? status.value?.user : undefined))

  function bridge() {
    const found = getBridge()
    if (!found) throw new BridgeUnavailableError()
    return found
  }

  /** Reads the status and follows its changes; without a bridge it stays undefined. */
  async function load() {
    const found = getBridge()
    if (!found) return
    off ??= found.auth.onChange((next) => {
      status.value = next
    })
    try {
      status.value = unwrapResult('app', 'auth.state', await found.auth.state())
    } catch (failure) {
      error.value = failure
    }
  }

  async function run(call: () => Promise<Parameters<typeof unwrapResult<AuthStatus>>[2]>) {
    error.value = undefined
    try {
      status.value = unwrapResult('app', 'auth', await call())
      return true
    } catch (failure) {
      error.value = failure
      return false
    }
  }

  /** Opens the login in the system browser; the result (or its reason) lands in `status`. */
  const login = () => run(() => bridge().auth.login())
  const logout = () => run(() => bridge().auth.logout())
  /** Saves the login server; false with `error` set when it was refused. */
  const setIssuer = (url: string) => run(() => bridge().auth.setIssuer(url))

  function dispose() {
    off?.()
    off = undefined
  }

  return { status, error, signedIn, user, load, login, logout, setIssuer, dispose }
})

/**
 * Whether the avatar's menu is open. Kept in a store, not in the avatar: switching the look swaps
 * the frame and mounts the avatar anew, and the menu must stay open (it shows a failed switch).
 */
export const useAccountMenuStore = defineStore('accountMenu', () => ({ open: ref(false) }))
