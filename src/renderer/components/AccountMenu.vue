<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'

import type { AuthUser } from '@shared/auth'
import { THEMES } from '@shared/theme'

import { useAuthStore } from '../platform/auth'
import { errorDetail, useErrorText } from '../platform/errors'
import { useThemeStore } from '../platform/theme'
import LcChip from './LcChip.vue'

// The avatar's menu: who is signed in (name and e-mail verbatim), the look of the app and
// ABMELDEN. Arrow keys move between the entries, Escape and Tab close it (AccountAvatar puts the
// focus back on the avatar).
defineProps<{ id: string; user: AuthUser; labelledby: string }>()
const emit = defineEmits<{ close: [options: { focusAvatar: boolean }] }>()

const { t } = useI18n()
const auth = useAuthStore()
const theme = useThemeStore()
const errorText = useErrorText()
const root = useTemplateRef<HTMLElement>('root')

const items = () => [...(root.value?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])]

function focusFirst() {
  items()[0]?.focus()
}

/** The checked look, else the first entry. */
function focusChecked() {
  ;(root.value?.querySelector<HTMLElement>('[aria-checked="true"]') ?? items()[0])?.focus()
}

function onKeydown(event: KeyboardEvent) {
  const list = items()
  const index = list.indexOf(document.activeElement as HTMLElement)
  const move = (to: number) => {
    event.preventDefault()
    list[(to + list.length) % list.length]?.focus()
  }
  if (event.key === 'ArrowDown') move(index + 1)
  else if (event.key === 'ArrowUp') move(index - 1)
  else if (event.key === 'Home') move(0)
  else if (event.key === 'End') move(list.length - 1)
  else if (event.key === 'Escape') {
    event.preventDefault()
    emit('close', { focusAvatar: true })
  } else if (event.key === 'Tab') emit('close', { focusAvatar: false })
}

async function logout() {
  emit('close', { focusAvatar: false })
  await auth.logout()
}

defineExpose({ focusFirst, focusChecked })
</script>

<template>
  <div
    :id="id"
    ref="root"
    class="account-menu"
    role="menu"
    :aria-labelledby="labelledby"
    @keydown="onKeydown"
  >
    <div class="account-menu__user">
      <span v-if="user.name" class="account-menu__name lc-type-status lc-text-orange lc-verbatim">
        {{ user.name }}
      </span>
      <span
        v-if="user.username && user.username !== user.name"
        class="lc-type-label lc-text-cream lc-verbatim"
      >
        {{ user.username }}
      </span>
      <span v-if="user.email" class="lc-type-label lc-text-cream lc-verbatim">
        {{ user.email }}
      </span>
    </div>

    <div class="account-menu__group" role="group" :aria-labelledby="`${id}-design`">
      <span :id="`${id}-design`" class="lc-type-label lc-text-lavender">{{
        t('account.design')
      }}</span>
      <div class="lc-chips">
        <LcChip
          v-for="name in THEMES"
          :key="name"
          role="menuitemradio"
          :aria-checked="theme.current === name ? 'true' : 'false'"
          tabindex="-1"
          :label="t(`theme.${name}`)"
          color="inactive"
          @click="theme.set(name)"
        />
      </div>
      <p v-if="theme.error" class="account-menu__error lc-type-label" role="alert">
        <span class="lc-text-red">
          {{ t('account.designFailed') }} · {{ errorText.error(theme.error) }}
        </span>
        <span class="lc-text-cream lc-verbatim">{{ errorDetail(theme.error) }}</span>
      </p>
    </div>

    <div class="lc-chips">
      <LcChip
        role="menuitem"
        tabindex="-1"
        :label="t('account.logout')"
        color="orange"
        @click="logout"
      />
    </div>
  </div>
</template>

<style scoped>
/* Console: a black stack over the page, no rim or shadow; the coloured pills carry it. */
.account-menu {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 16em;
  max-width: min(24em, calc(100vw - 2 * var(--space-5)));
  padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4-5);
  background: var(--color-lcars-ground);
  /* The console avatar sits outside the frame's .lc-surface: take over its font and case. */
  font-family: var(--font-lcars);
  text-transform: uppercase;
}
.account-menu__user,
.account-menu__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}
.account-menu__user > span {
  overflow-wrap: anywhere;
}
.account-menu__error {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  margin: 0;
}

/* Portal: a glass card like the header pill. */
:root[data-theme='portal'] .account-menu {
  padding: var(--space-5);
  font-family: var(--font-portal-sans);
  text-transform: none;
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-card);
  background:
    linear-gradient(to bottom, var(--glass-fill-strong), rgba(255, 255, 255, 0.03)),
    var(--color-luna-bg);
  box-shadow: var(--glass-shadow);
  backdrop-filter: blur(var(--glass-blur)) saturate(1.4);
}
:root[data-theme='portal'] .account-menu__name {
  color: var(--color-luna-bright);
}
</style>
