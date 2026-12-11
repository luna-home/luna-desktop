import { useI18n } from 'vue-i18n'

/** `useI18n()` plus `nt(key)`, which reads `services.notes.<key>`. */
export function useNotesI18n() {
  const i18n = useI18n()
  const nt = (key: string, named: Record<string, unknown> = {}) =>
    i18n.t(`services.notes.${key}`, named)
  return { ...i18n, nt }
}
