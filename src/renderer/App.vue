<script setup lang="ts">
import { useQueryClient } from '@tanstack/vue-query'
import { computed, onUnmounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import { registry } from '@services/registry'

import AccountAvatar from './components/AccountAvatar.vue'
import FrameAlert from './components/FrameAlert.vue'
import PortalShell from './components/PortalShell.vue'
import { LcPanel, type LcMode, type LcNavPage } from './design/luna-console/vue'
import { useAuthStore } from './platform/auth'
import { getBridge } from './platform/client'
import { useErrorText } from './platform/errors'
import { useServicesStore } from './platform/status'
import { useServiceEventSync } from './platform/sync'
import { useThemeStore } from './platform/theme'
import { serviceAlert, serviceUiIds } from './router/services'
import { formatDay } from './time/format'
import { useNow } from './time/useNow'
import LoginView from './views/LoginView.vue'

const { t, d } = useI18n()
const route = useRoute()
const router = useRouter()
const queryClient = useQueryClient()
const store = useServicesStore()
const errorText = useErrorText()

void store.connect()
onUnmounted(() => store.disconnect())
useServiceEventSync()

// Signing in is mandatory: until then the frame shows only the login page, without rail and
// without service data. The route stays as it is, so a deep link opens after the login.
const auth = useAuthStore()
const locked = computed(() => !auth.signedIn)
// Data of one user never outlives the login: signing out (or in as someone else) drops it.
watch(
  () => auth.user?.sub,
  (next, previous) => {
    if (previous !== undefined && next !== previous) queryClient.clear()
  },
)

const platform = getBridge()?.platform
const theme = useThemeStore()
// Elbows and rail have no portal counterpart, so the theme swaps the whole frame; both take the
// same props. Everything inside the frame is re-skinned by CSS (assets/portal.css).
const frame = computed(() => (theme.current === 'portal' ? PortalShell : LcPanel))

const now = useNow(1000)
const clock = computed(() => d(now.value, 'time'))
const date = computed(() => formatDay(now.value, (value, key) => d(value, key)))

const manifests = Object.values(registry)
  .map(({ manifest }) => manifest)
  .filter((manifest) => serviceUiIds.has(manifest.id))
  .sort((a, b) => a.order - b.order)

const serviceId = computed(() => route.meta.serviceId)

// The rail is fixed: START and one button per service. A service's own pages and commands live
// on its pages, never in the rail, so the rail stays the same while more services arrive.
const pages = computed<LcNavPage[]>(() => [
  ...(locked.value ? [] : [{ name: 'home', label: t('nav.home'), color: 'mauve' as const }]),
  ...(locked.value ? [] : manifests).map((manifest) => ({
    name: manifest.id,
    label: t(manifest.nameKey),
    color: manifest.color,
  })),
])

const currentPage = computed(() => serviceId.value ?? 'home')

function navigate(name: string) {
  void router.push(name === 'home' ? '/' : `/${name}`)
}

const serviceName = (id: string) => {
  const manifest = manifests.find((item) => item.id === id)
  return manifest ? t(manifest.nameKey) : id
}

const alert = computed(() => {
  if (store.connection === 'unreachable') {
    return {
      kind: 'red' as const,
      title: t('alert.bridge.title'),
      details: [
        t(`alert.bridge.causes.${store.failure?.code ?? 'hostUnreachable'}`),
        t('alert.bridge.fix'),
      ],
      verbatim: store.failure?.detail,
    }
  }
  if (locked.value) return undefined
  const id = serviceId.value
  const status = id ? store.statusOf(id) : undefined
  if (!id || !status) return undefined
  const { state, reason } = status
  if (state !== 'error' && state !== 'offline' && state !== 'unconfigured') return undefined
  return {
    kind: state === 'unconfigured' ? ('yellow' as const) : ('red' as const),
    title: t(`alert.${state}.title`, { service: serviceName(id) }),
    details: [reason && errorText.reason(id, reason), t(`alert.${state}.fix`)].filter(
      (detail): detail is string => !!detail,
    ),
    verbatim: reason?.detail,
    notice: serviceAlert(id, state),
    status,
  }
})

// Without a login server the login page is a yellow alert of its own (LoginView shows it).
const loginAlert = computed(
  () => locked.value && !alert.value && auth.status?.reason?.code === 'issuerMissing',
)
const mode = computed<LcMode>(() =>
  loginAlert.value
    ? 'yellow-alert'
    : !alert.value
      ? 'normal'
      : alert.value.kind === 'red'
        ? 'red-alert'
        : 'yellow-alert',
)
const online = computed(() => store.connection === 'connected' && !alert.value && !loginAlert.value)
const statusLabel = computed(() => {
  if (store.connection === 'connecting') return t('status.connecting')
  return t(alert.value || loginAlert.value ? 'status.alert' : 'status.online')
})

function retry() {
  void store.connect()
  void queryClient.invalidateQueries()
}
</script>

<template>
  <div class="app-shell" :data-platform="platform" :data-account="auth.signedIn || undefined">
    <!-- Console only: in the portal theme the header pill itself is the drag handle. -->
    <div
      v-if="platform === 'darwin' && theme.current === 'console'"
      class="app-shell__drag"
      aria-hidden="true"
    />
    <component
      :is="frame"
      :title="t('app.title')"
      :clock="clock"
      :date="date"
      :online="online"
      :status-label="statusLabel"
      :mode="mode"
      :pages="pages"
      :current-page="currentPage"
      @navigate="navigate"
    >
      <!-- Portal only: LcPanel has no slot for it, the console gets the overlay below. -->
      <template #account><AccountAvatar /></template>
      <FrameAlert
        v-if="alert"
        :kind="alert.kind"
        :title="alert.title"
        :details="alert.details"
        :verbatim="alert.verbatim"
        :notice="'notice' in alert ? alert.notice : undefined"
        :status="'status' in alert ? alert.status : undefined"
        @home="router.push('/')"
        @retry="retry"
      />
      <LoginView v-else-if="locked" />
      <RouterView v-else />
    </component>
    <!-- Console: over the top right corner of the frame, right of the title. Stays usable in
         red and yellow alert. -->
    <AccountAvatar v-if="theme.current === 'console'" class="app-shell__account" />
  </div>
</template>

<style scoped>
.app-shell {
  position: relative;
  height: 100%;
}
/* The avatar over the frame's top right corner; the title moves left to make room (main.css). */
.app-shell__account {
  position: absolute;
  top: var(--space-1-5);
  right: var(--space-3);
  z-index: 3;
}
/* macOS: an invisible strip over the top of the frame to drag the window by (see main.css). */
.app-shell__drag {
  position: absolute;
  inset: 0 0 auto 0;
  height: var(--space-8);
  z-index: 2;
}
</style>
