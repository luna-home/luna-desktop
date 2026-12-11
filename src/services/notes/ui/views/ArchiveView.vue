<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'

import LcChip from '@renderer/components/LcChip.vue'
import LcPageHead from '@renderer/components/LcPageHead.vue'
import QueryState from '@renderer/components/QueryState.vue'
import { errorDetail, useErrorText } from '@renderer/platform/errors'
import { useService } from '@renderer/platform/useService'
import { useTimeFormat } from '@renderer/time/format'
import { useNow } from '@renderer/time/useNow'

import type { Card } from '../../contract'
import NoteCard from '../components/NoteCard.vue'
import { useNotesI18n } from '../i18n'
import { useTwoTap } from '../twoTap'

// ARCHIV: archived cards, newest first. WIEDERHERSTELLEN puts a card back on top of its column;
// LÖSCHEN needs two taps (the chip arms, the second tap deletes, it disarms after a few seconds).
const { nt } = useNotesI18n()
const router = useRouter()
const notes = useService('notes')
const errorText = useErrorText()
const time = useTimeFormat()
const now = useNow(60_000)

const archived = notes.query('archived')
const restore = notes.mutation('restore')
const remove = notes.mutation('remove')
const message = ref<{ text: string; detail?: string }>()

const { armed, disarm, confirm } = useTwoTap()

async function run(action: () => Promise<unknown>) {
  message.value = undefined
  try {
    await action()
  } catch (error) {
    message.value = { text: errorText.error(error), detail: errorDetail(error) }
  }
}

function pressRestore(card: Card) {
  disarm()
  void run(async () => {
    const result = await restore.mutateAsync({ id: card.id, version: card.version })
    if (result.status === 'conflict') message.value = { text: nt('form.conflict') }
  })
}

function pressRemove(card: Card) {
  if (confirm(card.id)) void run(() => remove.mutateAsync({ id: card.id }))
}
</script>

<template>
  <div class="archive-page" data-lc-density="log">
    <LcPageHead
      :kicker="nt('kicker')"
      :title="nt('archive.title')"
      :count="archived.data.value?.length"
    />
    <div class="lc-chips">
      <LcChip
        :label="nt('actions.back')"
        color="lavender"
        @click="router.push({ name: 'notes' })"
      />
    </div>

    <p v-if="message" class="lc-type-status" role="alert">
      <span class="lc-text-red">{{ message.text }}</span>
      <span v-if="message.detail" class="lc-text-cream lc-verbatim"> {{ message.detail }}</span>
    </p>

    <QueryState
      :loading="archived.isPending.value"
      :error="archived.error.value"
      :empty="!archived.data.value?.length"
      :empty-title="nt('archive.empty')"
      :empty-hint="nt('archive.emptyHint')"
    >
      <ul class="archive-list" :aria-label="nt('archive.title')">
        <li v-for="card in archived.data.value" :key="card.id" class="archive-item">
          <NoteCard :card="card" :now="now.getTime()" readonly />
          <div class="archive-item__side">
            <span class="lc-type-label lc-text-lavender">
              {{ nt('archive.archivedAt') }} ·
              {{ nt(`columns.${card.kind === 'info' ? 'info' : card.column}`) }}
            </span>
            <span class="lc-type-label lc-text-cream lc-tabular">
              {{ card.archivedAt ? time.realTime(new Date(card.archivedAt)) : '' }}
            </span>
            <div class="lc-chips">
              <LcChip :label="nt('actions.restore')" color="peach" @click="pressRestore(card)" />
              <LcChip
                :label="nt(armed === card.id ? 'actions.confirmRemove' : 'actions.remove')"
                :color="armed === card.id ? 'armed' : 'lavender'"
                @click="pressRemove(card)"
              />
            </div>
          </div>
        </li>
      </ul>
    </QueryState>
  </div>
</template>

<style scoped>
.archive-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  min-width: 0;
}
.archive-page > p {
  margin: 0;
}
.archive-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  margin: 0;
  padding: 0;
  list-style: none;
}
.archive-item {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14em), 1fr));
  gap: var(--space-5);
  align-items: end;
}
.archive-item__side {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
}
</style>
