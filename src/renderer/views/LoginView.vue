<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ServiceCallError } from '@shared/ipc'

import LcChip from '../components/LcChip.vue'
import LcField from '../components/LcField.vue'
import LcPageHead from '../components/LcPageHead.vue'
import { LcNotice } from '../design/luna-console/vue'
import { useAuthStore } from '../platform/auth'
import { errorDetail, useErrorText } from '../platform/errors'

// The only page while nobody is signed in: no rail, no service data. ANMELDEN opens the login in
// the system browser; the outcome arrives as a status push. Without a login server it is a
// yellow alert with a field for the address (the frame pulses, see App.vue).
const { t } = useI18n()
const auth = useAuthStore()
const errorText = useErrorText()

const status = computed(() => auth.status)
const reason = computed(() => status.value?.reason)
const pending = computed(() => status.value?.state === 'signingIn')
const missing = computed(() => reason.value?.code === 'issuerMissing')

const editing = ref(false)
const showField = computed(() => missing.value || editing.value)
const server = ref('')
const fieldError = ref<string>()

const failure = computed(() => {
  const code = reason.value?.code
  if (!code || code === 'issuerMissing') return undefined
  return {
    title: t(`auth.reasons.${code}.title`),
    cause: t(`auth.reasons.${code}.cause`),
    detail: reason.value?.detail,
  }
})

/** A failed IPC call (not a failed login, which is a reason): translated plus verbatim. */
const callError = computed(() =>
  auth.error && !fieldError.value
    ? { text: errorText.error(auth.error), detail: errorDetail(auth.error) }
    : undefined,
)

async function saveServer() {
  fieldError.value = undefined
  if (await auth.setIssuer(server.value.trim())) {
    editing.value = false
    return
  }
  if (auth.error instanceof ServiceCallError && auth.error.code === 'invalid-input') {
    fieldError.value = t('auth.login.invalidServer')
  }
}

function login() {
  fieldError.value = undefined
  void auth.login()
}
</script>

<template>
  <div class="login">
    <LcNotice
      v-if="missing"
      class="login__notice"
      kind="yellow"
      :title="t('auth.reasons.issuerMissing.title')"
      :details="[t('auth.reasons.issuerMissing.cause'), t('auth.reasons.issuerMissing.fix')]"
    />
    <template v-else>
      <LcPageHead :kicker="t('app.title')" :title="t('auth.login.title')" />
      <p class="lc-type-status lc-text-cream">{{ t('auth.login.intro') }}</p>
    </template>

    <dl v-if="status?.issuer && !showField" class="login__server">
      <dt class="lc-type-label lc-text-lavender">
        {{ t('auth.login.server') }} · {{ t(`auth.login.source.${status.issuerSource}`) }}
      </dt>
      <dd class="lc-type-label lc-text-cream lc-verbatim">{{ status.issuer }}</dd>
    </dl>

    <form v-if="showField" class="login__form" @submit.prevent="saveServer">
      <LcField
        v-model="server"
        name="issuer"
        type="url"
        :label="t('auth.login.server')"
        :hint="t('auth.login.serverHint')"
        :error="fieldError"
        placeholder="https://"
      />
    </form>

    <p v-if="pending" class="lc-type-status lc-text-cream" aria-live="polite">
      {{ t('auth.login.pending') }}
    </p>
    <div v-if="failure && !pending" class="login__failure" role="alert">
      <span class="lc-type-status lc-text-red">{{ failure.title }}</span>
      <span class="lc-type-label lc-text-cream">{{ failure.cause }}</span>
      <span v-if="failure.detail" class="lc-type-label lc-text-cream lc-verbatim">
        {{ failure.detail }}
      </span>
    </div>
    <p v-if="callError" class="lc-type-status" role="alert">
      <span class="lc-text-red">{{ callError.text }}</span>
      <span class="lc-text-cream lc-verbatim"> {{ callError.detail }}</span>
    </p>
    <p v-if="status && !status.persistent" class="lc-type-label lc-text-cream">
      {{ t('auth.login.noKeyring') }}
    </p>

    <div class="lc-chips login__commands">
      <LcChip v-if="showField" :label="t('auth.login.save')" color="orange" @click="saveServer" />
      <LcChip
        v-if="!missing"
        :label="t(pending ? 'auth.login.again' : 'auth.login.action')"
        color="orange"
        @click="login"
      />
      <LcChip
        v-if="!showField && status?.issuerSource !== 'env'"
        :label="t('auth.login.changeServer')"
        color="lavender"
        @click="editing = true"
      />
    </div>
  </div>
</template>

<style scoped>
.login {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
  max-width: 48em;
}
.login p {
  margin: 0;
}
.login__notice {
  flex: 0 0 auto;
  height: auto;
}
.login__server {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  margin: 0;
}
.login__server dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.login__failure {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.login__failure .lc-verbatim {
  overflow-wrap: anywhere;
}
.login__form {
  display: flex;
  flex-direction: column;
}
</style>
