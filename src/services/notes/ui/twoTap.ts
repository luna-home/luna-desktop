import { onUnmounted, shallowRef } from 'vue'

/** How long an armed command waits for its confirming tap. */
const ARMED_MS = 5000

/**
 * Two taps for a destructive command: the first tap arms it for `key` (e.g. a card id), a second
 * tap on the same key confirms; without one it disarms after a few seconds. `armed` is the armed
 * key, `undefined` when nothing is armed.
 */
export function useTwoTap() {
  const armed = shallowRef<string>()
  let timer: ReturnType<typeof setTimeout> | undefined

  function disarm() {
    clearTimeout(timer)
    armed.value = undefined
  }

  /** True on the confirming tap; otherwise arms `key` and returns false. */
  function confirm(key: string): boolean {
    const confirmed = armed.value === key
    disarm()
    if (!confirmed) {
      armed.value = key
      timer = setTimeout(disarm, ARMED_MS)
    }
    return confirmed
  }

  onUnmounted(() => clearTimeout(timer))
  return { armed, disarm, confirm }
}
