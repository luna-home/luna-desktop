/**
 * The two looks of the app: Luna Console (LCARS) and the portal look of kuckelsberg.de. Stored in
 * `settings.app.theme`, applied as `data-theme` on `<html>`. Zod-free: the preload may import it.
 */
export const THEMES = ['console', 'portal'] as const
export type Theme = (typeof THEMES)[number]

export const DEFAULT_THEME: Theme = 'console'

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value)
}
