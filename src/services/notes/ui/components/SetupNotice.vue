<script setup lang="ts">
import { useQueryClient } from '@tanstack/vue-query'
import { computed, ref } from 'vue'

import LcChip from '@renderer/components/LcChip.vue'
import LcField from '@renderer/components/LcField.vue'
import { LcNotice } from '@renderer/design/luna-console/vue'
import { getBridge, serviceQueryKey } from '@renderer/platform/client'
import { useErrorText } from '@renderer/platform/errors'
import { useServicesStore } from '@renderer/platform/status'
import { useService } from '@renderer/platform/useService'
import { ServiceCallError } from '@shared/ipc'
import type { ServiceStatus } from '@shared/service'

import { useNotesI18n } from '../i18n'

// Yellow alert of the notes service, by reason:
// - serverMissing: field for the server address.
// - tokenRejected: notes-api refuses the app's login (the server and the technical answer).
// - forbidden: the account may not use notes; sign out in the avatar menu for another account.
// - signedOut: nobody signed in (normally hidden behind the app's login page).
// The login itself is the app's (avatar menu, login page), notes has none of its own.
const props = defineProps<{ status: ServiceStatus }>()

const { nt } = useNotesI18n()
const notes = useService('notes')
const store = useServicesStore()
const queryClient = useQueryClient()
const errorText = useErrorText()

const account = notes.query('account')
const code = computed(() => props.status.reason?.code ?? 'serverMissing')
const editing = ref(false)
const showField = computed(() => code.value === 'serverMissing' || editing.value)
const server = ref('')
const error = ref<{ text: string; detail?: string }>()

const title = computed(() => nt(`setup.${code.value}.title`))
const details = computed(() => [nt(`setup.${code.value}.fix`)])

async function refresh() {
  await store.connect()
  await queryClient.invalidateQueries({ queryKey: serviceQueryKey('notes') })
}

async function saveServer() {
  const bridge = getBridge()
  if (!bridge) return
  const result = await bridge.settings.set('notes', { serverUrl: server.value.trim() || null })
  if (!result.ok) {
    error.value =
      result.error.code === 'invalid-input'
        ? { text: nt('setup.invalidServer') }
        : {
            text: errorText.error(new ServiceCallError('notes', 'settings', result.error)),
            detail: result.error.message,
          }
    return
  }
  error.value = undefined
  editing.value = false
  await refresh()
}
</script>

<template>
  <div class="setup-notice">
    <LcNotice class="setup-notice__notice" kind="yellow" :title="title" :details="details" />

    <dl v-if="account.data.value?.serverUrl" class="setup-notice__server">
      <dt class="lc-type-label lc-text-lavender">
        {{ nt('setup.server') }} · {{ nt(`setup.source.${account.data.value.serverSource}`) }}
      </dt>
      <dd class="lc-type-label lc-text-cream lc-verbatim">{{ account.data.value.serverUrl }}</dd>
      <dd
        v-if="(code === 'forbidden' || code === 'tokenRejected') && status.reason?.detail"
        class="lc-type-status lc-text-cream lc-verbatim"
      >
        {{ status.reason.detail }}
      </dd>
    </dl>

    <form v-if="showField" class="setup-notice__form" @submit.prevent="saveServer">
      <LcField
        v-model="server"
        name="server"
        type="url"
        :label="nt('setup.server')"
        :hint="nt('setup.serverHint')"
        placeholder="https://"
      />
    </form>

    <p v-if="error" class="lc-type-status" role="alert">
      <span class="lc-text-red">{{ error.text }}</span>
      <span v-if="error.detail" class="lc-text-cream lc-verbatim"> {{ error.detail }}</span>
    </p>

    <div class="lc-chips setup-notice__commands">
      <LcChip v-if="showField" :label="nt('setup.save')" color="orange" @click="saveServer" />
      <LcChip
        v-if="!showField && account.data.value?.serverSource === 'settings'"
        :label="nt('setup.changeServer')"
        color="lavender"
        @click="editing = true"
      />
    </div>
  </div>
</template>

<style scoped>
.setup-notice {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
}
.setup-notice__notice {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
}
.setup-notice__server {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  margin: 0;
  text-align: center;
}
.setup-notice__server dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.setup-notice p {
  margin: 0;
  text-align: center;
}
.setup-notice__form {
  display: flex;
  flex-direction: column;
}
.setup-notice__commands {
  justify-content: center;
}
</style>
