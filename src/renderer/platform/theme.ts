import { defineStore } from 'pinia'
import { ref } from 'vue'

import { unwrapResult } from '@shared/ipc'
import { DEFAULT_THEME, isTheme, type Theme } from '@shared/theme'

import { BridgeUnavailableError, getBridge } from './client'

/**
 * The look of the window (`settings.app.theme`). It hangs as `data-theme` on `<html>`, where
 * `assets/portal.css` picks it up; `App.vue` swaps the frame. Loaded once before mount so the
 * window does not flash the other look.
 */
export const useThemeStore = defineStore('theme', () => {
  const current = ref<Theme>(DEFAULT_THEME)
  /** Why the last switch could not be stored. Kept here, not in the page: a switch swaps the
   * frame, which mounts the page anew. */
  const error = ref<unknown>()

  function apply(next: Theme) {
    current.value = next
    document.documentElement.dataset.theme = next
  }

  /** Reads the stored theme; without a bridge or on any failure the default applies. */
  async function load() {
    try {
      const result = await getBridge()?.settings.app.get()
      apply(result?.ok && isTheme(result.data.theme) ? result.data.theme : DEFAULT_THEME)
    } catch {
      apply(DEFAULT_THEME)
    }
  }

  /** Switches right away and stores the choice; a failed save switches back and sets `error`. */
  async function set(next: Theme) {
    if (next === current.value) return
    const previous = current.value
    error.value = undefined
    apply(next)
    try {
      const bridge = getBridge()
      if (!bridge) throw new BridgeUnavailableError()
      unwrapResult('app', 'settings.set', await bridge.settings.app.set({ theme: next }))
    } catch (failure) {
      apply(previous)
      error.value = failure
    }
  }

  return { current, error, load, set }
})
