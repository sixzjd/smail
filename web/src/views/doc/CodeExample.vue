<template>
  <div class="example">
    <div class="toolbar">
      <span>{{ label }}</span>
      <button type="button" @click="copy" aria-live="polite">{{ feedback || ui.copy }}</button>
    </div>
    <pre tabindex="0" :aria-label="label"><code ref="codeElement">{{ code }}</code></pre>
  </div>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue'

const props = defineProps({
  label: { type: String, required: true },
  code: { type: String, required: true },
  ui: { type: Object, required: true }
})
const feedback = ref('')
const codeElement = ref(null)
let timer

async function copy() {
  clearTimeout(timer)
  try {
    await navigator.clipboard.writeText(props.code)
    feedback.value = props.ui.copied
  } catch {
    const range = document.createRange()
    range.selectNodeContents(codeElement.value)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    feedback.value = props.ui.copyFailed
  }
  timer = setTimeout(() => { feedback.value = '' }, 2400)
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.example { min-width: 0; background: #28251f; border: 1px solid #454034; border-radius: 8px; color: #f6f0e8; overflow: hidden; }
.toolbar { display: flex; justify-content: space-between; align-items: center; padding: 4px 14px; border-bottom: 1px solid #454034; color: #e4d6c3; font-size: 12px; }
.toolbar button { min-height: 36px; color: #fff1de; cursor: pointer; padding-inline: 6px; font-weight: 600; }
.toolbar button:hover { text-decoration: underline; }
pre { padding: 16px; overflow-x: auto; margin: 0; }
code { font: 13px/1.7 ui-monospace, SFMono-Regular, Consolas, monospace; }
button:focus-visible, pre:focus-visible { outline: 2px solid #f8b797; outline-offset: -3px; }
</style>
