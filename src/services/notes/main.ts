import { app, net } from 'electron'

import { defineService } from '@shared/define-service'
import { pickLocale } from '@shared/locale'

import { notesContract } from './contract'
import de from './locales/de.json'
import en from './locales/en.json'
import { formatWallClock } from './main/reminders'
import { startNotes } from './main/runtime'
import { manifest } from './manifest'

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? `{${key}}`))

export default defineService({
  manifest,
  contract: notesContract,
  async setup(ctx) {
    const locale = pickLocale(app.getLocale())
    const m = (locale === 'en' ? en : de).main
    const { ready, dispose } = startNotes(ctx, {
      fetch: (input, init) => net.fetch(input as string, init),
      texts: {
        due: (when) => fill(m.due, { when }),
        manyTitle: m.manyTitle,
        many: (count) => fill(m.many, { count }),
        formatDue: (dueAt) => formatWallClock(dueAt, locale),
      },
    })
    await ready
    return dispose
  },
})
