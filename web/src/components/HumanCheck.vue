<template>
  <div class="human-check" :class="state">
    <div class="summary" role="status" aria-live="polite">
      <Icon :icon="state === 'ready' ? 'ri:shield-check-line' : 'ri:shield-line'" width="17" />
      <span>{{ $t(labels[state]) }}</span>
      <button type="button" v-if="state === 'failed'" @click="reset">{{ $t('checkRetry') }}</button>
    </div>
    <div ref="host" class="host"></div>
  </div>
</template>

<script>
let loading
function loadWidget() {
  if (window.turnstile?.render) return Promise.resolve(window.turnstile)
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      const timer = setTimeout(fail, 12000)
      function fail() {
        clearTimeout(timer)
        script.remove()
        loading = null
        reject(new Error('Turnstile unavailable'))
      }
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.onerror = fail
      script.onload = () => {
        if (!window.turnstile?.render) return fail()
        clearTimeout(timer)
        resolve(window.turnstile)
      }
      document.head.appendChild(script)
    })
  }
  return loading
}
</script>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { useUiStore } from '@/store/ui.js'
import { useI18n } from 'vue-i18n'

const props = defineProps({ siteKey: String, action: { type: String, required: true } })
const ui = useUiStore()
const { locale } = useI18n()
const labels = { waiting: 'checkWaiting', interactive: 'botVerifyMsg', ready: 'checkDone', failed: 'checkFailed' }
const host = ref()
const state = ref('waiting')
const token = ref('')
let id
let generation = 0
let timeout

function remove() {
  generation++
  clearTimeout(timeout)
  token.value = ''
  if (id != null) window.turnstile?.remove(id)
  id = null
}

async function reset() {
  remove()
  const current = generation
  const update = (next, value = '') => {
    if (current !== generation) return
    clearTimeout(timeout)
    state.value = next
    token.value = value
    if (next === 'waiting') timeout = setTimeout(() => update('failed'), 20000)
  }
  update('waiting')
  if (!props.siteKey) return update('failed')
  try {
    const api = await loadWidget()
    if (current !== generation || !host.value) return
    id = api.render(host.value, {
      sitekey: props.siteKey, action: props.action, appearance: 'interaction-only',
      theme: ui.dark ? 'dark' : 'light', language: locale.value.startsWith('zh') ? 'zh-cn' : 'en',
      size: host.value.clientWidth < 300 ? 'compact' : 'flexible', retry: 'never',
      'response-field': false, 'refresh-expired': 'manual', 'refresh-timeout': 'manual',
      callback: value => update('ready', value),
      'before-interactive-callback': () => update('interactive'),
      'expired-callback': () => update('failed'),
      'timeout-callback': () => update('failed'),
      'error-callback': () => { update('failed'); return true }
    })
  } catch {
    update('failed')
  }
}

watch([host, () => props.siteKey, () => ui.dark, locale], () => { if (host.value) reset() }, { flush: 'post' })
onBeforeUnmount(remove)
defineExpose({ token, reset })
</script>

<style scoped>
.human-check { margin: 0 0 16px; color: var(--s-ink-secondary); font-size: 13px; }
.summary { display: flex; align-items: center; gap: 7px; min-height: 26px; }
.summary svg { color: var(--s-accent); flex-shrink: 0; }
.ready svg { color: var(--s-success); }
.failed { color: var(--s-danger); }
.summary button { color: var(--s-ink); font: inherit; font-weight: 600; text-decoration: underline; margin-left: auto; padding: 8px; }
.host { display: grid; justify-items: center; }
.interactive .host { margin-top: 8px; }
</style>
