<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, nextTick, onBeforeUnmount, onMounted, useId, useTemplateRef, watch } from 'vue'

import { initials } from '@shared/auth'

import { useAccountMenuStore, useAuthStore } from '../platform/auth'
import AccountMenu from './AccountMenu.vue'

// The signed-in user top right of the frame: a pill with the initials (the full name is its
// accessible name). Click, Enter or Space opens the account menu with the focus on its first
// entry; Escape, a click outside or a second click closes it and the focus returns here.
const auth = useAuthStore()
const id = useId()
const { open } = storeToRefs(useAccountMenuStore())
const root = useTemplateRef<HTMLElement>('root')
const button = useTemplateRef<HTMLButtonElement>('button')
const menu = useTemplateRef<InstanceType<typeof AccountMenu>>('menu')

const user = computed(() => auth.user)
const label = computed(() => user.value?.name ?? user.value?.username ?? '')

async function show() {
  open.value = true
  await nextTick()
  menu.value?.focusFirst()
}

function close({ focusAvatar = true } = {}) {
  if (!open.value) return
  open.value = false
  if (focusAvatar) button.value?.focus()
}

const toggle = () => (open.value ? close() : void show())

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' && !open.value) {
    event.preventDefault()
    void show()
  }
}

// A click anywhere outside the avatar and its menu closes the menu.
function onPointerDown(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) close()
}
watch(
  open,
  (isOpen) => {
    if (isOpen) document.addEventListener('pointerdown', onPointerDown, true)
    else document.removeEventListener('pointerdown', onPointerDown, true)
  },
  { immediate: true },
)
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown, true))
// Mounted with the menu open: the look was just switched, the frame swapped. Keep the focus on
// the chosen look, where it was.
onMounted(async () => {
  if (!open.value) return
  await nextTick()
  menu.value?.focusChecked()
})
// Signed out (here or elsewhere): nothing left to show.
watch(user, (next) => {
  if (!next) open.value = false
})
</script>

<template>
  <div v-if="user" ref="root" class="account">
    <button
      :id="`${id}-avatar`"
      ref="button"
      type="button"
      class="account__avatar lc-bg-lavender"
      aria-haspopup="menu"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="open ? `${id}-menu` : undefined"
      :aria-label="label"
      :title="label"
      @click="toggle"
      @keydown="onKeydown"
    >
      {{ initials(user) }}
    </button>
    <AccountMenu
      v-if="open"
      :id="`${id}-menu`"
      ref="menu"
      class="account__menu"
      :user="user"
      :labelledby="`${id}-avatar`"
      @close="close"
    />
  </div>
</template>

<style scoped>
.account {
  position: relative;
  -webkit-app-region: no-drag;
}
/* Console: a pill like a chip, ink on lavender, label bottom right. */
.account__avatar {
  display: inline-flex;
  align-items: flex-end;
  justify-content: flex-end;
  min-width: calc(1.5 * var(--option-height));
  height: var(--option-height);
  margin: 0;
  padding: 0 var(--space-3) var(--space-1-5);
  border: 0;
  border-radius: var(--radius-option);
  color: var(--color-lcars-ink);
  font-family: var(--font-lcars);
  font-size: var(--type-nav);
  font-weight: 600;
  line-height: 1.2;
  text-transform: uppercase;
  cursor: pointer;
}
.account__avatar[aria-expanded='true'] {
  background: var(--color-lcars-orange);
}
.account__avatar:focus-visible {
  outline: 3px solid var(--color-lcars-cream);
  outline-offset: 2px;
}
.account__menu {
  position: absolute;
  top: calc(100% + var(--space-1));
  right: 0;
  z-index: 10;
}

/* Portal: a round glass button; open, it takes the primary gradient. */
:root[data-theme='portal'] .account__avatar {
  align-items: center;
  justify-content: center;
  min-width: 0;
  width: var(--option-height);
  padding: 0;
  border: 1px solid var(--glass-border-strong);
  border-radius: 50%;
  background: var(--glass-fill-strong);
  color: var(--color-luna-bright);
  font-family: var(--font-portal-display);
  font-size: var(--type-label);
  letter-spacing: 0.05em;
}
:root[data-theme='portal'] .account__avatar[aria-expanded='true'] {
  border-color: transparent;
  background: var(--gradient-primary);
  box-shadow: var(--glow-primary);
}
:root[data-theme='portal'] .account__avatar:focus-visible {
  outline: 2px solid var(--color-luna-link);
}
</style>
