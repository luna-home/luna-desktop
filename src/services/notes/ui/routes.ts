import { defineAsyncComponent } from 'vue'
import type { RouteRecordRaw } from 'vue-router'

// Mounted under /notes by src/renderer/router/services.ts.
const routes: RouteRecordRaw[] = [
  {
    // ?label= filters the board.
    path: '',
    name: 'notes',
    component: () => import('./views/BoardView.vue'),
  },
  {
    // ?kind=info for an info card, ?label= prefills the label.
    path: 'neu',
    name: 'notes.new',
    component: () => import('./views/CardFormView.vue'),
  },
  {
    path: 'archiv',
    name: 'notes.archive',
    component: () => import('./views/ArchiveView.vue'),
  },
  {
    path: 'karte/:id',
    name: 'notes.card',
    component: () => import('./views/CardFormView.vue'),
    props: true,
  },
]

export default routes

export const alerts = {
  unconfigured: defineAsyncComponent(() => import('./components/SetupNotice.vue')),
  offline: defineAsyncComponent(() => import('./components/OfflineNotice.vue')),
}
