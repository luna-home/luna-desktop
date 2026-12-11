/**
 * Which due cards to announce. A card is announced once per device and due time (key
 * `<id>@<dueAt>`), so a changed due time reminds again. Finished tasks, read infos and archived
 * cards stay quiet. More than {@link MAX_SINGLE} new reminders become one summary.
 */
import type { Card } from '../contract'

export interface ReminderTexts {
  /** Body of a single reminder; `when` is the due time on the card's own clock. */
  due: (when: string) => string
  /** Title and body of the summary for many due cards. */
  manyTitle: string
  many: (count: number) => string
  /** Formats `dueAt` for `due`. */
  formatDue: (dueAt: string) => string
}

export const MAX_SINGLE = 3

export const reminderKey = (card: Pick<Card, 'id' | 'dueAt'>) => `${card.id}@${card.dueAt}`

function wants(card: Card): boolean {
  if (!card.dueAt || card.archivedAt) return false
  if (card.kind === 'task') return card.column !== 'done'
  return card.readAt === null
}

export function dueReminders(
  cards: readonly Card[],
  reminded: ReadonlySet<string>,
  now: number,
  texts: ReminderTexts,
): { notifications: { title: string; body: string }[]; keys: string[] } {
  const due = cards.filter(
    (card) => wants(card) && Date.parse(card.dueAt!) <= now && !reminded.has(reminderKey(card)),
  )
  const keys = due.map(reminderKey)
  if (due.length > MAX_SINGLE)
    return { notifications: [{ title: texts.manyTitle, body: texts.many(due.length) }], keys }
  return {
    notifications: due.map((card) => ({
      title: card.title,
      body: texts.due(texts.formatDue(card.dueAt!)),
    })),
    keys,
  }
}

/**
 * `2026-12-03T09:15:00+01:00` as shown on its own clock (like the logbuch timestamps): the local
 * date and time part read as UTC, then formatted in UTC.
 */
export function formatWallClock(dueAt: string, locale: string): string {
  const local = /^(\d{4}-\d\d-\d\dT\d\d:\d\d)/.exec(dueAt)?.[1]
  if (!local) return dueAt
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(`${local}:00Z`))
}
