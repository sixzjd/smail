<template>
  <div class="content-box" ref="contentBox">
    <div ref="container" class="content-html"></div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { hydrateImages } from '@/utils/attachments.js'
import DOMPurify from 'dompurify'

const props = defineProps({
  email: { type: Object, required: true },
  adminView: Boolean,
  html: {
    type: String,
    required: true
  }
})

const container = ref(null)
const contentBox = ref(null)
let shadowRoot = null
let imageController
let objectUrls = []

function releaseImages() {
  imageController?.abort()
  objectUrls.forEach(url => URL.revokeObjectURL(url))
  objectUrls = []
}

onBeforeUnmount(releaseImages)

//过滤 CSS 值中的危险字符，防止 style 属性注入
function safeStyle(style) {
  return style.replace(/[<>"'`]/g, '')
}

function updateContent() {
  if (!shadowRoot) return;

  // 1. 提取 <body> 的 style 属性（如果存在）
  const bodyStyleRegex = /<body[^>]*style="([^"]*)"[^>]*>/i;
  const bodyStyleMatch = props.html.match(bodyStyleRegex);
  const bodyStyle = bodyStyleMatch ? safeStyle(bodyStyleMatch[1]) : '';

  // 2. 移除 <body> 标签（保留内容）并用 DOMPurify 消毒（默认已剥离脚本与事件属性），防止邮件内代码执行
  const cleanedHtml = DOMPurify.sanitize(props.html.replace(/<\/?body[^>]*>/gi, ''), {
    ADD_TAGS: ['style'],
    FORBID_TAGS: ['iframe', 'object', 'embed', 'form']
  });

  releaseImages()
  imageController = new AbortController()
  const signal = imageController.signal
  const template = document.createElement('template')
  template.innerHTML = cleanedHtml
  hydrateImages(template.content, props.email, props.adminView, blob => {
    if (signal.aborted) return ''
    const url = URL.createObjectURL(blob)
    objectUrls.push(url)
    return url
  }, signal).catch(error => {
    if (!signal.aborted) console.error(error)
  })

  // 3. 将 body 的 style 应用到 .shadow-content
  shadowRoot.innerHTML = `
    <style>
      :host {
        all: initial;
        width: 100%;
        height: 100%;
        font-family: -apple-system, Inter, BlinkMacSystemFont,
                    'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        font-size: 14px;
        line-height: 1.5;
        color: #13181D;
        word-break: break-word;
      }

      h1, h2, h3, h4 {
          font-size: 18px;
          font-weight: 700;
      }

      p {
        margin: 0;
      }

      a {
        text-decoration: none;
        color: #0E70DF;
      }

      .shadow-content {
        background: #FFFFFF;
        width: fit-content;
        height: fit-content;
        min-width: 100%;
        ${bodyStyle ? bodyStyle : ''} /* 注入 body 的 style */
      }

      img:not(table img) {
        max-width: 100%;
        height: auto !important;
      }

    </style>
    <div class="shadow-content">

    </div>
  `;
  shadowRoot.querySelector('.shadow-content').append(template.content)
}

function autoScale() {
  if (!shadowRoot || !contentBox.value) return

  const parent = contentBox.value
  const shadowContent = shadowRoot.querySelector('.shadow-content')

  if (!shadowContent) return

  const parentWidth = parent.offsetWidth
  const childWidth = shadowContent.scrollWidth

  if (childWidth === 0) return

  const scale = parentWidth / childWidth

  const hostElement = shadowRoot.host
  hostElement.style.zoom = scale
}

onMounted(() => {
  shadowRoot = container.value.attachShadow({ mode: 'open' })
  updateContent()
  autoScale()
})

watch(() => [props.html, props.email.attList, props.adminView], () => {
  updateContent()
  autoScale()
})
</script>

<style scoped>
.content-box {
  width: 100%;
  height: 100%;
  overflow: hidden;
  font-family: -apple-system, Inter, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji";
}

.content-html {
  width: 100%;
  height: 100%;
}
</style>
