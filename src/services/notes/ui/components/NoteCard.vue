<script setup lang="ts">
import { computed } from 'vue'

import { useTimeFormat } from '@renderer/time/format'

import type { Card } from '../../contract'
import { isOverdue } from '../board'
import { useNotesI18n } from '../i18n'

// One card as a coloured shape (a post-it): ink text, bottom right. Label, link and read marks
// sit above the title, the due time below it; an overdue time turns into a red pill. Without
// `readonly` the card links to its page.
const props = defineProps<{ card: Card; now: number; readonly?: boolean }>()

const { nt } = useNotesI18n()
const time = useTimeFormat()

const overdue = computed(() => isOverdue(props.card, props.now))
const due = computed(() => (props.card.dueAt ? time.realTime(props.card.dueAt) : undefined))
const read = computed(() => props.card.kind === 'info' && props.card.readAt !== null)
</script>

<template>
  <component
    :is="readonly ? 'div' : 'RouterLink'"
    class="note-card"
    :class="[`lc-bg-${card.color}`, { 'note-card--read': read }]"
    :to="readonly ? undefined : { name: 'notes.card', params: { id: card.id } }"
    :data-id="card.id"
    :aria-label="readonly ? undefined : nt('card.open', { title: card.title })"
  >
    <span v-if="card.label || card.url || read" class="note-card__marks lc-type-code">
      <span v-if="card.label" class="note-card__label">{{ card.label }}</span>
      <span v-if="card.url">{{ nt('card.link') }}</span>
      <span v-if="read">{{ nt('card.read') }}</span>
    </span>
    <span class="note-card__title lc-type-button">{{ card.title }}</span>
    <span
      v-if="due"
      class="note-card__due lc-type-code lc-tabular"
      :class="{ 'note-card__due--overdue lc-bg-red': overdue }"
    >
      {{ nt(overdue ? 'card.overdue' : 'card.due', { when: due }) }}
    </span>
  </component>
</template>

<style scoped>
.note-card {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: flex-end;
  gap: var(--space-1);
  min-height: calc(var(--option-height) * 1.5);
  padding: var(--space-2) var(--space-3) var(--space-1-5);
  border-radius: 0 var(--radius-elbow-inner) var(--radius-elbow-inner) 0;
  color: var(--color-lcars-ink);
  font-weight: 600;
  text-align: right;
  text-decoration: none;
  text-transform: uppercase;
  overflow-wrap: anywhere;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
}
div.note-card {
  cursor: default;
}
.note-card:focus-visible {
  outline: 2px solid var(--color-lcars-cream);
  outline-offset: 2px;
}
/* A read info stays readable, but steps back. */
.note-card--read {
  opacity: 0.6;
}
.note-card__marks {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}
.note-card__label {
  max-width: 16em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.note-card__due--overdue {
  padding: 0 var(--space-2);
  border-radius: var(--radius-pill);
}
/* Portal theme (assets/portal.css): a glass card, text top-left in mixed case. */
:root[data-theme='portal'] .note-card {
  align-items: flex-start;
  justify-content: flex-start;
  padding: var(--space-3) var(--space-4-5);
  border-radius: var(--radius-icon);
  font-weight: 500;
  text-align: left;
  text-transform: none;
}
:root[data-theme='portal'] .note-card:hover {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  box-shadow: 0 0 22px color-mix(in srgb, var(--accent) 22%, transparent);
}
:root[data-theme='portal'] .note-card__marks {
  justify-content: flex-start;
}
</style>
