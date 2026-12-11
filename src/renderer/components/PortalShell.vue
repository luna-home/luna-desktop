<script setup lang="ts">
import type { LcMode, LcNavPage } from '../design/luna-console/vue'
import moon from '../design/luna-portal/moon.svg'

// App frame of the portal theme: sky with drifting stars, a glass header pill (moon, title,
// one nav pill per page, status, clock, the `account` slot) and the page below. Same props and event as LcPanel,
// so App.vue swaps the two without translating anything.
withDefaults(
  defineProps<{
    title: string
    clock: string
    date: string
    online?: boolean
    statusLabel?: string
    mode?: LcMode
    pages?: LcNavPage[]
    currentPage?: string
  }>(),
  { online: true, statusLabel: undefined, mode: 'normal', pages: () => [], currentPage: undefined },
)

const emit = defineEmits<{ navigate: [name: string] }>()
</script>

<template>
  <main class="portal-shell" :data-mode="mode">
    <div class="portal-shell__sky" aria-hidden="true" />
    <div class="portal-shell__stars" aria-hidden="true" />

    <header class="portal-shell__header">
      <div class="portal-shell__brand">
        <img class="portal-shell__moon" :src="moon" alt="" width="30" height="30" />
        <span class="portal-shell__title">{{ title }}</span>
      </div>

      <nav class="portal-shell__nav">
        <button
          v-for="page in pages"
          :key="page.name"
          type="button"
          class="portal-shell__nav-item"
          :style="{ '--accent': `var(--accent-${page.color})` }"
          :aria-current="page.name === currentPage ? 'page' : undefined"
          :disabled="mode !== 'normal'"
          @click="emit('navigate', page.name)"
        >
          {{ page.label }}
        </button>
      </nav>

      <div class="portal-shell__meta">
        <span class="portal-shell__status" :data-state="online ? 'online' : 'offline'">
          {{ statusLabel ?? (online ? 'Online' : 'Offline') }}
        </span>
        <span class="portal-shell__clock lc-tabular">{{ clock }}</span>
        <span class="portal-shell__date">{{ date }}</span>
        <!-- The signed-in user (AccountAvatar), last in the pill. -->
        <slot name="account" />
      </div>
    </header>

    <div class="portal-shell__content">
      <slot />
    </div>
  </main>
</template>

<style scoped>
.portal-shell {
  position: relative;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--color-luna-bg);
  color: var(--color-luna-text);
  font-family: var(--font-portal-sans);
}

.portal-shell__sky,
.portal-shell__stars {
  position: absolute;
  pointer-events: none;
}
.portal-shell__sky {
  inset: 0;
  background-image: var(--sky-glow);
}
.portal-shell__stars {
  inset: -80px;
  opacity: 0.5;
  background-image: var(--sky-stars);
  background-size: 520px 520px;
}

/* Header: a glass pill floating over the sky. On macOS it is the window's drag handle (see
   main.css), which also moves it right of the traffic lights. */
.portal-shell__header {
  position: relative;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-5);
  margin: var(--space-4-5) var(--space-5) 0;
  padding: var(--space-2) var(--space-3) var(--space-2) var(--space-5);
  border: 1px solid var(--glass-border);
  border-radius: 999px;
  background: linear-gradient(to bottom, var(--glass-fill-strong), rgba(255, 255, 255, 0.03));
  box-shadow: var(--glass-shadow);
  backdrop-filter: blur(var(--glass-blur)) saturate(1.4);
}

.portal-shell__brand {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
}
.portal-shell__moon {
  display: block;
  flex: none;
  width: calc(var(--nav-height) - var(--space-1));
  height: auto;
  border-radius: 50%;
  filter: drop-shadow(0 0 10px rgba(140, 175, 235, 0.55));
}
.portal-shell__title {
  overflow: hidden;
  font-family: var(--font-portal-display);
  font-size: var(--type-nav);
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.portal-shell__nav {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
}
/* One pill per page, tinted with the page's accent on hover; the current page wears the primary
   gradient like the portal's login button. */
.portal-shell__nav-item {
  height: var(--nav-height);
  padding: 0 var(--space-4-5);
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--color-luna-subtle);
  font-family: var(--font-portal-sans);
  font-size: var(--type-status);
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}
.portal-shell__nav-item:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--color-luna-bright);
}
.portal-shell__nav-item[aria-current='page'] {
  background: var(--gradient-primary);
  box-shadow: var(--glow-primary);
  color: #fff;
}
.portal-shell__nav-item:focus-visible {
  outline: 2px solid var(--color-luna-link);
  outline-offset: 2px;
}
.portal-shell__nav-item:disabled {
  cursor: default;
  opacity: 0.45;
}

.portal-shell__meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-left: auto;
  padding-left: var(--space-3);
  border-left: 1px solid var(--glass-border);
  color: var(--color-luna-subtle);
  font-size: var(--type-status);
  white-space: nowrap;
}
.portal-shell__status {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.portal-shell__status::before {
  content: '';
  width: calc(2 * var(--radius-dot));
  height: calc(2 * var(--radius-dot));
  border-radius: 50%;
  background: var(--color-luna-online);
  box-shadow: 0 0 8px var(--color-luna-online);
}
.portal-shell__status[data-state='offline']::before {
  background: var(--color-luna-offline);
  box-shadow: 0 0 8px var(--color-luna-offline);
}
.portal-shell[data-mode='yellow-alert'] .portal-shell__status::before {
  background: var(--color-luna-warning);
  box-shadow: 0 0 8px var(--color-luna-warning);
}
.portal-shell__clock {
  color: var(--color-luna-bright);
  font-family: var(--font-portal-display);
  font-size: var(--type-nav);
  font-weight: 600;
}
.portal-shell__date {
  color: var(--color-luna-muted);
}

/* Page: a centred column that grows with the window, scrolling under the header. */
.portal-shell__content {
  position: relative;
  z-index: 0;
  width: 100%;
  max-width: 1280px;
  min-height: 0;
  margin: 0 auto;
  overflow: auto;
  padding: var(--space-8) var(--space-8) var(--space-5);
}

@media (prefers-reduced-motion: no-preference) {
  .portal-shell__stars {
    animation: lunaDrift 60s linear infinite alternate;
  }
  .portal-shell__status[data-state='offline']::before {
    animation: lunaPulse 2.8s ease-in-out infinite;
  }
}
</style>
