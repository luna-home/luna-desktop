<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { type SortableEvent, VueDraggable } from 'vue-draggable-plus'

import type { Card, Column } from '../../contract'
import { columnOf, groupByLane, type Lane, LANE_COLORS, LANES } from '../board'
import { useNotesI18n } from '../i18n'
import NoteCard from './NoteCard.vue'

// The board: four task columns and the info list side by side, wrapping on narrow windows.
// Cards move by drag and drop (mouse and touch): tasks between the task columns, infos only
// inside their list. `readonly` (offline) shows the same board without links and dragging.
const props = defineProps<{ cards: readonly Card[]; now: number; readonly?: boolean }>()
const emit = defineEmits<{
  move: [move: { card: Card; column: Column | null; afterId: string | null }]
}>()

const { nt } = useNotesI18n()

// VueDraggable needs a writable list per lane; it follows the cards except while dragging.
const lanes = reactive(groupByLane(props.cards))
const dragging = ref(false)
watch(
  () => props.cards,
  (cards) => {
    if (!dragging.value) Object.assign(lanes, groupByLane(cards))
  },
)

function onEnd(event: SortableEvent) {
  dragging.value = false
  const from = (event.from as HTMLElement).dataset.lane as Lane
  const to = (event.to as HTMLElement).dataset.lane as Lane
  const index = event.newDraggableIndex ?? event.newIndex
  if (index === undefined || (from === to && index === event.oldDraggableIndex)) return
  // The lists are already updated by VueDraggable: the card sits at `index` of its new lane.
  const list = lanes[to]
  const card = list[index]
  if (!card) return
  emit('move', { card, column: columnOf(to), afterId: list[index - 1]?.id ?? null })
}
</script>

<template>
  <div class="note-board" :aria-label="nt('board.list')">
    <section
      v-for="lane in LANES"
      :key="lane"
      class="note-lane"
      :aria-labelledby="`note-lane-${lane}`"
    >
      <h3
        :id="`note-lane-${lane}`"
        class="note-lane__head lc-type-nav"
        :class="`lc-bg-${LANE_COLORS[lane]}`"
      >
        <span>{{ nt(`columns.${lane}`) }}</span>
        <span class="lc-tabular">{{ String(lanes[lane].length).padStart(2, '0') }}</span>
      </h3>
      <VueDraggable
        v-model="lanes[lane]"
        class="note-lane__cards"
        :data-lane="lane"
        :group="lane === 'info' ? 'notes-info' : 'notes-tasks'"
        :disabled="readonly"
        :animation="150"
        :delay="120"
        :delay-on-touch-only="true"
        ghost-class="note-lane__ghost"
        @start="dragging = true"
        @end="onEnd"
      >
        <NoteCard
          v-for="card in lanes[lane]"
          :key="card.id"
          :card="card"
          :now="now"
          :readonly="readonly"
        />
      </VueDraggable>
    </section>
  </div>
</template>

<style scoped>
.note-board {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 11em), 1fr));
  gap: var(--space-5) var(--space-1);
  align-items: start;
}
.note-lane {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}
.note-lane__head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-2);
  height: var(--option-height);
  margin: 0;
  padding: 0 var(--space-3) var(--space-1-5);
  border-radius: var(--radius-elbow-inner) 0 0 0;
  color: var(--color-lcars-ink);
  font-weight: 600;
  text-transform: uppercase;
}
/* An empty lane keeps a drop target. */
.note-lane__cards {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-height: calc(var(--option-height) * 1.5);
}
.note-lane__ghost {
  opacity: 0.35;
}
/* Portal theme (assets/portal.css): lane heads are glass pills in the lane's accent. */
:root[data-theme='portal'] .note-lane__head {
  align-items: center;
  padding: 0 var(--space-4-5);
  border-radius: 999px;
  text-transform: none;
}
</style>
