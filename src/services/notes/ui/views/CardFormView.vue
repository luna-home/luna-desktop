<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import LcChip from '@renderer/components/LcChip.vue'
import LcField from '@renderer/components/LcField.vue'
import LcFieldArea from '@renderer/components/LcFieldArea.vue'
import LcPageHead from '@renderer/components/LcPageHead.vue'
import QueryState from '@renderer/components/QueryState.vue'
import { LcCommandTile } from '@renderer/design/luna-console/vue'
import { errorDetail, useErrorText } from '@renderer/platform/errors'
import { useService } from '@renderer/platform/useService'

import {
  CARD_COLORS,
  type Card,
  type CardColor,
  COLUMNS,
  type Column,
  createCardSchema,
  type Kind,
  type WriteResult,
} from '../../contract'
import { fromLocalInput, toLocalInput } from '../board'
import { useNotesI18n } from '../i18n'
import { useTwoTap } from '../twoTap'

// One card: NEU (no `id`, ?kind=info&label= prefill) or the page of an existing card. Fields
// first, then the commands of the card; ARCHIVIEREN and LÖSCHEN as tiles, LÖSCHEN with two taps.
// The form is checked with the contract's create schema before it is sent.
type FieldKey = 'title' | 'note' | 'label' | 'url' | 'due'

const props = defineProps<{ id?: string }>()

const { nt } = useNotesI18n()
const route = useRoute()
const router = useRouter()
const notes = useService('notes')
const errorText = useErrorText()

const list = notes.query('list')
const labels = notes.query('labels')
const card = computed(() => list.data.value?.cards.find((c) => c.id === props.id))
const missing = computed(() => !!props.id && !!list.data.value && !card.value)

const kind = computed<Kind>(
  () => card.value?.kind ?? (route.query.kind === 'info' ? 'info' : 'task'),
)
const form = reactive({
  title: '',
  note: '',
  label: typeof route.query.label === 'string' ? route.query.label : '',
  url: '',
  due: '',
  color: 'cream' as CardColor,
  column: 'new' as Column,
})
const errors = ref<Partial<Record<FieldKey, string>>>({})
const message = ref<{ text: string; detail?: string; ok?: boolean }>()

function fill(from: Card) {
  Object.assign(form, {
    title: from.title,
    note: from.note ?? '',
    label: from.label ?? '',
    url: from.url ?? '',
    due: toLocalInput(from.dueAt),
    color: from.color,
    column: from.column ?? 'new',
  })
}
// Fill once when the card arrives; later polls must not overwrite what is being typed.
let filled = false
watch(
  card,
  (next) => {
    if (next && !filled) {
      fill(next)
      filled = true
    }
  },
  { immediate: true },
)

const create = notes.mutation('create')
const update = notes.mutation('update')
const move = notes.mutation('move')
const archive = notes.mutation('archive')
const remove = notes.mutation('remove')
const busy = computed(
  () =>
    create.isPending.value ||
    update.isPending.value ||
    move.isPending.value ||
    archive.isPending.value ||
    remove.isPending.value,
)

function fields() {
  return {
    title: form.title,
    note: form.note,
    label: form.label,
    url: form.url,
    dueAt: fromLocalInput(form.due),
    color: form.color,
  }
}

function validate(): boolean {
  const parsed = createCardSchema.safeParse({ kind: kind.value, ...fields() })
  if (parsed.success) {
    errors.value = {}
    return true
  }
  const next: Partial<Record<FieldKey, string>> = {}
  for (const issue of parsed.error.issues) {
    const key = issue.path[0]
    if (key === 'title') next.title ??= nt('form.titleRequired')
    else if (key === 'url') next.url ??= nt('form.invalidUrl')
    else if (key === 'note' || key === 'label') next[key] ??= nt('form.tooLong')
  }
  errors.value = next
  return false
}

/** A conflict reloads the card into the form and says so; nothing was written. */
function handle(result: WriteResult): boolean {
  if (result.status === 'saved') return true
  fill(result.card)
  message.value = { text: nt('form.conflict') }
  return false
}

async function run(action: () => Promise<unknown>) {
  if (busy.value) return
  message.value = undefined
  try {
    await action()
  } catch (error) {
    message.value = { text: errorText.error(error), detail: errorDetail(error) }
  }
}

const back = () => router.push({ name: 'notes' })

function save() {
  void run(async () => {
    if (!validate()) return
    if (!card.value) {
      await create.mutateAsync({
        kind: kind.value,
        ...fields(),
        ...(kind.value === 'task' ? { column: form.column } : {}),
      })
      await back()
      return
    }
    const result = await update.mutateAsync({
      id: card.value.id,
      version: card.value.version,
      ...fields(),
    })
    if (handle(result)) await back()
  })
}

/** Runs a command of the loaded card; nothing on the NEU page. */
function runOnCard(action: (current: Card) => Promise<unknown>) {
  const current = card.value
  if (current) void run(() => action(current))
}

function moveTo(column: Column) {
  runOnCard(async ({ id, version }) => {
    const result = await move.mutateAsync({ id, version, column, afterId: null })
    if (handle(result))
      message.value = { text: nt('form.moved', { column: nt(`columns.${column}`) }), ok: true }
  })
}

function toggleRead() {
  runOnCard(async ({ id, version, readAt }) =>
    handle(await update.mutateAsync({ id, version, read: !readAt })),
  )
}

function toArchive() {
  runOnCard(async ({ id, version }) => {
    if (handle(await archive.mutateAsync({ id, version }))) await back()
  })
}

// LÖSCHEN: the first tap arms the tile, the second deletes; it disarms after a few seconds.
const { armed, confirm } = useTwoTap()
function pressRemove() {
  if (!card.value || busy.value || !confirm(card.value.id)) return
  runOnCard(async ({ id }) => {
    await remove.mutateAsync({ id })
    await back()
  })
}

function openUrl() {
  // The window's open handler sends http(s) links to the system browser.
  if (card.value?.url) window.open(card.value.url, '_blank', 'noopener')
}

const heading = computed(() =>
  card.value ? nt('form.edit') : nt(kind.value === 'info' ? 'form.newInfo' : 'form.newTask'),
)
</script>

<template>
  <div class="card-page" data-lc-density="log">
    <LcPageHead :kicker="nt('kicker')" :title="heading" />

    <QueryState :loading="!!id && list.isPending.value" :error="list.error.value" :empty="false">
      <p v-if="missing" class="lc-type-label lc-text-cream">{{ nt('form.notFound') }}</p>
      <form v-else class="card-form" @submit.prevent="save">
        <LcField
          v-model="form.title"
          name="title"
          :label="nt('form.title')"
          :error="errors.title"
          required
        />
        <LcFieldArea
          v-model="form.note"
          name="note"
          :label="nt('form.note')"
          :error="errors.note"
          :rows="6"
          @submit="save"
        />
        <div class="card-form__row">
          <LcField
            v-model="form.label"
            name="label"
            :label="nt('form.label')"
            :error="errors.label"
            :suggestions="labels.data.value ?? []"
          />
          <LcField
            v-model="form.due"
            name="due"
            type="datetime-local"
            :label="nt('form.due')"
            :error="errors.due"
          />
        </div>
        <LcField
          v-model="form.url"
          name="url"
          type="url"
          :label="nt('form.url')"
          :error="errors.url"
          placeholder="https://"
        />

        <div class="card-form__group">
          <span class="lc-type-label lc-text-lavender">{{ nt('form.color') }}</span>
          <div class="lc-chips" role="group" :aria-label="nt('form.color')">
            <LcChip
              v-for="color in CARD_COLORS"
              :key="color"
              class="color-chip"
              :style="{ '--chip-color': `var(--color-lcars-${color})` }"
              :label="nt(`colors.${color}`)"
              :color="color"
              :pressed="form.color === color"
              @click="form.color = color"
            />
          </div>
        </div>

        <div v-if="!card && kind === 'task'" class="card-form__group">
          <span class="lc-type-label lc-text-lavender">{{ nt('form.column') }}</span>
          <div class="lc-chips" role="group" :aria-label="nt('form.column')">
            <LcChip
              v-for="column in COLUMNS"
              :key="column"
              :label="nt(`columns.${column}`)"
              color="inactive"
              :pressed="form.column === column"
              @click="form.column = column"
            />
          </div>
        </div>

        <div class="lc-chips">
          <LcChip :label="nt('actions.save')" color="peach" @click="save" />
          <LcChip :label="nt('actions.cancel')" color="lavender" @click="back" />
          <LcChip v-if="card?.url" :label="nt('actions.openUrl')" color="cream" @click="openUrl" />
          <LcChip
            v-if="card?.kind === 'info'"
            :label="nt(card.readAt ? 'actions.markUnread' : 'actions.markRead')"
            color="orange"
            @click="toggleRead"
          />
        </div>

        <div v-if="card?.kind === 'task'" class="card-form__group">
          <span class="lc-type-label lc-text-lavender">{{ nt('form.move') }}</span>
          <div class="lc-chips" role="group" :aria-label="nt('form.move')">
            <LcChip
              v-for="column in COLUMNS"
              :key="column"
              :label="nt(`columns.${column}`)"
              color="inactive"
              :current="card.column === column"
              @click="card.column !== column && moveTo(column)"
            />
          </div>
        </div>

        <p v-if="message" class="lc-type-status" role="alert">
          <span :class="message.ok ? 'lc-text-cream' : 'lc-text-red'">{{ message.text }}</span>
          <span v-if="message.detail" class="lc-text-cream lc-verbatim"> {{ message.detail }}</span>
        </p>

        <div v-if="card" class="lc-tiles">
          <LcCommandTile
            code="01-ARC"
            :label="nt('actions.toArchive')"
            color="orange"
            corner="tl"
            @press="toArchive"
          />
          <LcCommandTile
            code="02-DEL"
            :label="nt('actions.remove')"
            :confirm-label="nt('actions.confirmRemove')"
            :armed="!!armed"
            color="lavender"
            corner="tr"
            @press="pressRemove"
          />
        </div>
      </form>
    </QueryState>
  </div>
</template>

<style scoped>
.card-page,
.card-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  min-width: 0;
}
.card-form p {
  margin: 0;
}
.card-form__row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14em), 1fr));
  gap: var(--space-5);
}
/* Colour choice: every chip keeps its own colour (a pressed chip would turn orange); the chosen
   one is outlined, the others step back. */
.color-chip.lc-chip[aria-pressed] {
  background: var(--chip-color);
  color: var(--color-lcars-ink);
}
.color-chip[aria-pressed='false'] {
  opacity: 0.45;
}
.color-chip[aria-pressed='true'] {
  outline: 2px solid var(--color-lcars-cream);
  outline-offset: 2px;
}
.card-form__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
}
/* Portal theme (assets/portal.css): each colour stays a tinted glass pill, never solid. */
:root[data-theme='portal'] .color-chip.lc-chip[aria-pressed] {
  background: color-mix(in srgb, var(--accent) 22%, transparent);
  box-shadow: none;
  color: var(--color-luna-bright);
}
</style>
