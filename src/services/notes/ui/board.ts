import type { Card, CardColor, Column } from '../contract'

/** The board's lanes: the four task columns, then the info list. */
export const LANES = ['new', 'doing', 'blocked', 'done', 'info'] as const
export type Lane = (typeof LANES)[number]

export const laneOf = (card: Pick<Card, 'kind' | 'column'>): Lane =>
  card.kind === 'info' ? 'info' : (card.column ?? 'new')

/** API column of a lane: `null` for the info list. */
export const columnOf = (lane: Lane): Column | null => (lane === 'info' ? null : lane)

/** Cards per lane, in board order. */
export function groupByLane(cards: readonly Card[]): Record<Lane, Card[]> {
  const lanes = Object.fromEntries(LANES.map((lane) => [lane, [] as Card[]])) as Record<
    Lane,
    Card[]
  >
  for (const card of cards) lanes[laneOf(card)].push(card)
  for (const lane of LANES) lanes[lane].sort((a, b) => a.position - b.position)
  return lanes
}

/** Colour of a lane's head pill. */
export const LANE_COLORS: Record<Lane, CardColor> = {
  new: 'lavender',
  doing: 'orange',
  blocked: 'mauve',
  done: 'cream',
  info: 'peach',
}

/** A due card that is not finished (done task, read info) and past its time. */
export function isOverdue(card: Card, now: number): boolean {
  if (!card.dueAt) return false
  if (card.kind === 'task' ? card.column === 'done' : card.readAt) return false
  return Date.parse(card.dueAt) <= now
}

/** `2026-12-03T09:15:00+01:00` -> `2026-12-03T09:15` for a datetime-local input (own clock). */
export const toLocalInput = (dueAt: string | null): string => dueAt?.slice(0, 16) ?? ''

/**
 * `2026-12-03T09:15` (local time of this device) -> `2026-12-03T09:15:00+01:00`, the format of
 * the logbuch timestamps; empty -> `null`.
 */
export function fromLocalInput(value: string): string | null {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value)) return null
  const local = value.slice(0, 16)
  const offset = -new Date(local).getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const abs = Math.abs(offset)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${local}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}
