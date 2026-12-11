<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import LcChip from '@renderer/components/LcChip.vue'
import LcPageHead from '@renderer/components/LcPageHead.vue'
import QueryState from '@renderer/components/QueryState.vue'
import { errorDetail, useErrorText } from '@renderer/platform/errors'
import { useService } from '@renderer/platform/useService'
import { useNow } from '@renderer/time/useNow'

import type { Card, Column } from '../../contract'
import NoteBoard from '../components/NoteBoard.vue'
import { useNotesI18n } from '../i18n'

// TAFEL: all active cards in their columns. The label filter lives in the query (?label=).
// The list is polled, so changes from other devices show up without a reload.
const POLL_MS = 10_000

const { nt } = useNotesI18n()
const route = useRoute()
const router = useRouter()
const notes = useService('notes')
const errorText = useErrorText()
const now = useNow(30_000)

const list = notes.query('list', undefined, { refetchInterval: POLL_MS })
const label = computed(() =>
  typeof route.query.label === 'string' && route.query.label ? route.query.label : undefined,
)
const labels = computed(() => {
  const names = [...new Set((list.data.value?.cards ?? []).flatMap((c) => c.label ?? []))].sort()
  return label.value && !names.includes(label.value) ? [...names, label.value] : names
})
const cards = computed(() =>
  (list.data.value?.cards ?? []).filter((card) => !label.value || card.label === label.value),
)

const move = notes.mutation('move')
const message = ref<{ text: string; detail?: string }>()

async function onMove({
  card,
  column,
  afterId,
}: {
  card: Card
  column: Column | null
  afterId: string | null
}) {
  message.value = undefined
  try {
    const result = await move.mutateAsync({ id: card.id, version: card.version, column, afterId })
    if (result.status === 'conflict') message.value = { text: nt('form.conflict') }
  } catch (error) {
    message.value = { text: errorText.error(error), detail: errorDetail(error) }
    void notes.invalidate()
  }
}

function select(name?: string) {
  void router.replace({ query: name ? { label: name } : {} })
}
</script>

<template>
  <div class="notes-page" data-lc-density="log">
    <LcPageHead :kicker="nt('kicker')" :title="nt('board.title')" :count="cards.length" />

    <div class="lc-chips">
      <LcChip
        :label="nt('actions.newTask')"
        color="peach"
        @click="router.push({ name: 'notes.new', query: label ? { label } : {} })"
      />
      <LcChip
        :label="nt('actions.newInfo')"
        color="lavender"
        @click="
          router.push({ name: 'notes.new', query: { kind: 'info', ...(label ? { label } : {}) } })
        "
      />
      <LcChip
        :label="nt('actions.archive')"
        color="inactive"
        @click="router.push({ name: 'notes.archive' })"
      />
      <div
        v-if="labels.length"
        class="label-filter lc-chips"
        role="group"
        :aria-label="nt('board.filter')"
      >
        <LcChip :label="nt('board.all')" color="inactive" :pressed="!label" @click="select()" />
        <LcChip
          v-for="name in labels"
          :key="name"
          :label="name"
          color="inactive"
          :pressed="name === label"
          @click="select(name)"
        />
      </div>
    </div>

    <p v-if="message" class="lc-type-status" role="alert">
      <span class="lc-text-red">{{ message.text }}</span>
      <span v-if="message.detail" class="lc-text-cream lc-verbatim"> {{ message.detail }}</span>
    </p>

    <QueryState :loading="list.isPending.value" :error="list.error.value" :empty="false">
      <NoteBoard :cards="cards" :now="now.getTime()" @move="onMove" />
    </QueryState>
  </div>
</template>

<style scoped>
.notes-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  min-width: 0;
}
.notes-page > p {
  margin: 0;
}
.label-filter {
  margin-left: var(--space-5);
}
</style>
