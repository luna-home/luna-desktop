<script setup lang="ts">
import { computed } from 'vue'

import { LcNotice } from '@renderer/design/luna-console/vue'
import { useErrorText } from '@renderer/platform/errors'
import { useService } from '@renderer/platform/useService'
import { useTimeFormat } from '@renderer/time/format'
import { useNow } from '@renderer/time/useNow'
import type { ServiceStatus } from '@shared/service'

import { useNotesI18n } from '../i18n'
import NoteBoard from './NoteBoard.vue'

// Red alert while notes-api is unreachable: cause and fix, then the last loaded board read-only
// (no links, no dragging) with the time it was loaded. Nothing can be changed until it is back.
const props = defineProps<{ status: ServiceStatus }>()

const { nt } = useNotesI18n()
const notes = useService('notes')
const errorText = useErrorText()
const time = useTimeFormat()
const now = useNow(60_000)

const list = notes.query('list')
const details = computed(() => [
  ...(props.status.reason ? [errorText.reason('notes', props.status.reason)] : []),
  nt('offline.fix'),
])
const loadedAt = computed(() =>
  list.data.value ? time.realTime(new Date(list.data.value.fetchedAt)) : undefined,
)
</script>

<template>
  <div class="offline-notice">
    <LcNotice kind="red" :title="nt('offline.title')" :details="details" />
    <p v-if="status.reason?.detail" class="lc-type-label lc-text-cream lc-verbatim">
      {{ status.reason.detail }}
    </p>
    <template v-if="list.data.value">
      <p class="lc-type-label lc-text-lavender">{{ nt('offline.readonly', { time: loadedAt }) }}</p>
      <div data-lc-density="log">
        <NoteBoard :cards="list.data.value.cards" :now="now.getTime()" readonly />
      </div>
    </template>
  </div>
</template>

<style scoped>
.offline-notice {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
  min-height: 0;
  overflow: auto;
}
.offline-notice p {
  margin: 0;
  text-align: center;
  overflow-wrap: anywhere;
}
</style>
