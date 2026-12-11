/**
 * Contract of the notes service: cards (tasks and infos) kept by notes-api on jupiter.
 *
 * The card schemas mirror `../notes-api/src/contract.ts` (the server's source of truth, see its
 * docs/api.md); change both together. `__tests__/api-contract.spec.ts` runs this service against
 * a local notes-api when the checkout exists next to this repo.
 */
import { z } from 'zod'

import { defineContract } from '@shared/contract'

export const COLUMNS = ['new', 'doing', 'blocked', 'done'] as const
export const columnSchema = z.enum(COLUMNS)
export type Column = z.infer<typeof columnSchema>

export const KINDS = ['task', 'info'] as const
export const kindSchema = z.enum(KINDS)
export type Kind = z.infer<typeof kindSchema>

/** Luna Console colours a card may have; status colours (red, online, armed) are not decoration. */
export const CARD_COLORS = ['cream', 'orange', 'peach', 'lavender', 'mauve'] as const
export const cardColorSchema = z.enum(CARD_COLORS)
export type CardColor = z.infer<typeof cardColorSchema>

export const LIMITS = { title: 200, note: 20_000, label: 60, url: 2_000 } as const

/** Trimmed text; blank becomes `null` (clears the field). */
const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => s.trim() || null)
    .nullable()

const urlSchema = z
  .string()
  .trim()
  .max(LIMITS.url)
  .transform((s) => s || null)
  .pipe(z.url({ protocol: /^https?$/ }).nullable())
  .nullable()

/** ISO date-time with offset, e.g. `2026-12-03T09:15:00+01:00`. */
const dueSchema = z.iso.datetime({ offset: true }).nullable()
const versionSchema = z.number().int().min(1)
const idSchema = z.uuid()

export const cardSchema = z.object({
  id: idSchema,
  kind: kindSchema,
  title: z.string(),
  note: z.string().nullable(),
  /** Task cards only; info cards have `null`. */
  column: columnSchema.nullable(),
  /** Info cards: marked as read at. */
  readAt: z.string().nullable(),
  color: cardColorSchema,
  label: z.string().nullable(),
  url: z.string().nullable(),
  dueAt: z.string().nullable(),
  /** Order inside the column, ascending; change it with `move`. */
  position: z.number(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Increases with every change; writes send the version they are based on. */
  version: z.number().int(),
})
export type Card = z.output<typeof cardSchema>

export const createCardSchema = z
  .object({
    kind: kindSchema.default('task'),
    title: z.string().trim().min(1).max(LIMITS.title),
    note: optionalText(LIMITS.note).optional(),
    column: columnSchema.optional(),
    color: cardColorSchema.default('cream'),
    label: optionalText(LIMITS.label).optional(),
    url: urlSchema.optional(),
    dueAt: dueSchema.optional(),
  })
  .strict()
  .refine((c) => c.kind === 'task' || c.column === undefined, {
    message: 'info cards have no column',
    path: ['column'],
  })

export const updateCardSchema = z
  .object({
    id: idSchema,
    version: versionSchema,
    title: z.string().trim().min(1).max(LIMITS.title).optional(),
    note: optionalText(LIMITS.note).optional(),
    color: cardColorSchema.optional(),
    label: optionalText(LIMITS.label).optional(),
    url: urlSchema.optional(),
    dueAt: dueSchema.optional(),
    /** Info cards: read (`true`) or unread again (`false`). */
    read: z.boolean().optional(),
  })
  .strict()

export const moveCardSchema = z
  .object({
    id: idSchema,
    version: versionSchema,
    /** Target column; `null` for info cards (they only change their order). */
    column: columnSchema.nullable(),
    /** Place after this card of the target column; `null` = first. */
    afterId: idSchema.nullable(),
  })
  .strict()

const versionedRef = z.object({ id: idSchema, version: versionSchema }).strict()

/**
 * Result of a write. `conflict`: the card was changed elsewhere (other device) since the version
 * the UI sent; `card` is the current state, nothing was written.
 */
export const writeResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('saved'), card: cardSchema }),
  z.object({ status: z.literal('conflict'), card: cardSchema }),
])
export type WriteResult = z.output<typeof writeResultSchema>

/** Base URL of a notes-api: http(s), no path. */
export const serverUrlSchema = z
  .string()
  .trim()
  .transform((url) => url.replace(/\/+$/, ''))
  .refine((url) => /^https?:\/\/[^/?#\s]+$/.test(url), {
    message: 'must be an http(s) URL without path',
  })

export const notesContract = defineContract({
  methods: {
    /**
     * Active cards (all columns and the info list). While the server is unreachable, the last
     * loaded list with `stale: true`; without one the call fails.
     */
    list: {
      input: z.void(),
      output: z.object({
        cards: z.array(cardSchema),
        stale: z.boolean(),
        /** When the list was last loaded from the server (ISO). */
        fetchedAt: z.string(),
      }),
    },
    /** Archived cards, newest archived first. */
    archived: { input: z.void(), output: z.array(cardSchema) },
    /** Labels in use, most recently used first. */
    labels: { input: z.void(), output: z.array(z.string()) },
    create: { input: createCardSchema, output: cardSchema },
    update: { input: updateCardSchema, output: writeResultSchema },
    move: { input: moveCardSchema, output: writeResultSchema },
    archive: { input: versionedRef, output: writeResultSchema },
    restore: { input: versionedRef, output: writeResultSchema },
    remove: { input: z.object({ id: idSchema }).strict(), output: z.void() },
    /** The server as this device sees it, for the setup notice. The login is the app's. */
    account: {
      input: z.void(),
      output: z.object({
        serverUrl: z.string().nullable(),
        /** Where `serverUrl` comes from: env `NOTES_API_URL` or the service settings. */
        serverSource: z.enum(['env', 'settings']).nullable(),
      }),
    },
  },

  events: {
    /** Cards changed on the server (another device, or this one in the background). Refetch. */
    changed: z.void(),
  },

  settings: z.object({
    /** notes-api base URL; `null` = not set. The env variable `NOTES_API_URL` overrides it. */
    serverUrl: serverUrlSchema.nullable().default(null),
    /** Reminders this device has already shown (`<card id>@<dueAt>`), newest last. */
    reminded: z.array(z.string()).max(500).default([]),
  }),
})

export type NotesContract = typeof notesContract
export type NotesSettings = z.output<NotesContract['settings']>
export type CreateCardInput = z.input<typeof createCardSchema>
export type UpdateCardInput = z.input<typeof updateCardSchema>
