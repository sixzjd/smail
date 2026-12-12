<template>
  <div class="doc-page" :lang="ui.lang">
    <header class="doc-header">
      <div class="wrap masthead">
        <RouterLink class="brand" to="/inbox" :aria-label="'smail · ' + ui.openInbox">
          <img src="/smail-icon.svg" alt="" width="32" height="32">
          <strong>smail</strong>
          <span>{{ ui.docs }}</span>
        </RouterLink>
        <div class="header-links">
          <button type="button" @click="toggleLanguage" :lang="locale === 'zh' ? 'en' : 'zh-CN'">{{ ui.switchLabel }}</button>
          <a :href="links.repo">GitHub</a>
        </div>
      </div>
    </header>

    <main id="top" class="wrap">
      <div class="intro">
        <div>
          <h1>{{ ui.heading }}</h1>
          <p>{{ ui.intro }}</p>
        </div>
        <div aria-hidden="true" class="postage">
          <img src="/smail-icon.svg" alt="" width="100" height="100">
          <i class="postmark"></i>
        </div>
      </div>

      <nav class="journeys" :aria-label="ui.contents">
        <a v-for="journey in ui.journeys" :key="journey.id" :href="'#' + journey.id">
          <strong>{{ journey.title }}</strong>
          <span>{{ journey.text }}</span>
        </a>
      </nav>

      <a class="action" href="#storage">{{ ui.storageQuestion }}</a>

      <div class="manual">
        <aside>
          <nav class="contents" :aria-label="ui.contents">
            <strong>{{ ui.contents }}</strong>
            <a href="#mailbox">{{ ui.mailboxTitle }}</a>
            <a href="#clients">{{ ui.clientsTitle }}</a>
            <a href="#deploy">{{ ui.deployTitle }}</a>
            <a href="#storage">{{ ui.storageTitle }}</a>
            <a href="#sponsor">{{ ui.supportTitle }}</a>
          </nav>
        </aside>
        <div class="chapters">
          <section id="mailbox">
            <h2 id="features">{{ ui.mailboxTitle }}</h2>
            <dl class="entries">
              <div v-for="[title, text] in ui.mailbox" :key="title">
                <dt>{{ title }}</dt>
                <dd>{{ text }}</dd>
              </div>
            </dl>
            <RouterLink class="action" to="/inbox">{{ ui.openInbox }}</RouterLink>
          </section>

          <section id="clients">
            <h2 id="highlights">{{ ui.clientsTitle }}</h2>
            <p>{{ ui.clientsIntro }}</p>
            <dl class="protocols">
              <div v-for="[label, value] in ui.clientRows" :key="label">
                <dt>{{ label }}</dt>
                <dd>{{ value }}</dd>
              </div>
            </dl>
            <p>{{ ui.clientHelp }}</p>
            <div class="links">
              <RouterLink to="/client">{{ ui.clientLink }}</RouterLink>
              <a :href="links.bridge">{{ ui.bridgeLink }}</a>
            </div>
          </section>

          <section id="deploy">
            <h2>{{ ui.deployTitle }}</h2>
            <p>{{ ui.deployIntro }}</p>
            <ol class="steps">
              <li v-for="(step, index) in ui.steps" :key="step.title">
                <h3><span class="step-number" aria-hidden="true">{{ index + 1 }}</span>{{ step.title }}</h3>
                <p>{{ step.text }}</p>
                <CodeExample v-if="step.code" :label="step.file || (locale === 'zh' ? '终端' : 'Terminal')" :ui="ui" :code="step.code" />
                <a v-if="step.link" :href="step.link[0]">{{ step.link[1] }}</a>
              </li>
            </ol>
            <div class="verify">
              <h3>{{ ui.verifyTitle }}</h3>
              <ul><li v-for="item in ui.verify" :key="item">{{ item }}</li></ul>
            </div>
            <details class="local">
              <summary>{{ ui.localTitle }}</summary>
              <p>{{ ui.localText }}</p>
              <CodeExample :key="locale" :label="locale === 'zh' ? '终端' : 'Terminal'" :ui="ui" :code="ui.local" />
            </details>
          </section>

          <section id="storage">
            <h2 id="architecture">{{ ui.storageTitle }}</h2>
            <a href="https://developers.cloudflare.com/r2/pricing/">{{ ui.pricing }}</a>
            <dl class="entries">
              <div v-for="[title, text] in ui.storage" :key="title">
                <dt>{{ title }}</dt>
                <dd>{{ text }}</dd>
              </div>
            </dl>
          </section>

          <section id="sponsor">
            <h2>{{ ui.supportTitle }}</h2>
            <p>{{ ui.supportText }}</p>
            <div class="sponsor-codes">
              <figure v-for="item in [['/wechat-pay.png', ui.wechat], ['/alipay.png', ui.alipay]]" :key="item[0]">
                <img :src="item[0]" :alt="item[1]" width="150" height="150" loading="lazy">
                <figcaption>{{ item[1] }}</figcaption>
              </figure>
            </div>
          </section>
        </div>
      </div>
    </main>

    <footer class="wrap"><strong>smail</strong><a href="#top">{{ ui.top }}</a></footer>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watchEffect } from 'vue'
import CodeExample from './CodeExample.vue'
import { guide, links } from './guide.js'

const locale = ref(localStorage.getItem('doc-locale') === 'en' ? 'en' : 'zh')
const ui = computed(() => guide[locale.value])

function toggleLanguage() {
  locale.value = locale.value === 'zh' ? 'en' : 'zh'
  localStorage.setItem('doc-locale', locale.value)
}

watchEffect(() => { document.title = ui.value.heading })

onMounted(() => {
  // The router loads this page asynchronously on a direct link with a fragment.
  const fragment = window.location.hash.slice(1)
  if (fragment) document.getElementById(fragment)?.scrollIntoView()
})
</script>

<style scoped>
.doc-page {
  --link: #a23929;
  --sheet: var(--s-paper);
  color: var(--s-ink);
  background: var(--sheet);
  min-height: 100%;
  font: 16px/1.65 var(--s-font-body);
  overflow-wrap: anywhere;
}
:global(html.dark) .doc-page { --link: #f09b87; }
.wrap { width: min(calc(100% - 48px), 1080px); margin-inline: auto; }
.doc-page [id] { scroll-margin-top: 80px; }
.doc-page a { color: var(--link); }
.doc-page a:focus-visible, .doc-page button:focus-visible, .doc-page summary:focus-visible {
  outline: 2px solid var(--link); outline-offset: 3px;
}
.doc-header { background: var(--sheet); border-bottom: 1px solid var(--s-line); position: sticky; top: 0; z-index: 4; }
.masthead, .brand, .header-links, footer, .links { display: flex; align-items: center; }
.masthead { justify-content: space-between; height: 62px; }
.brand { gap: 9px; }
.brand strong, footer strong { font: 800 24px/1 var(--s-font-display); letter-spacing: -.06em; color: var(--s-ink); }
.brand strong::first-letter, .intro h1::first-letter, footer strong::first-letter { color: var(--s-accent); }
.brand span { border-left: 1px solid var(--s-line); padding-left: 12px; margin-left: 3px; font-size: 14px; color: var(--s-ink-secondary); }
.header-links { gap: 18px; }
.header-links a, .header-links button { color: var(--s-ink); font: 600 14px/1.2 var(--s-font-body); padding-block: 13px; }
.intro { position: relative; display: flex; align-items: center; justify-content: space-between; gap: clamp(24px, 5vw, 80px); padding: clamp(36px, 7vw, 82px) 0 clamp(26px, 4vw, 48px); }
.intro h1 { font: 600 clamp(36px, 6vw, 70px)/1.12 Georgia, 'Songti SC', 'Noto Serif CJK SC', serif; letter-spacing: -.045em; }
.intro p { max-width: 54ch; margin-top: 16px; font-size: clamp(16px, 2vw, 20px); color: var(--s-ink-secondary); }
.postage { position: relative; flex: 0 0 155px; height: 125px; margin-right: 8px; }
.postage img { position: absolute; top: 5px; right: 18px; border: 6px dotted var(--sheet); outline: 1px solid var(--s-line); background: var(--s-accent); transform: rotate(8deg); }
.postmark { position: absolute; left: 0; bottom: 2px; width: 58px; height: 58px; border: 4px double var(--s-ink-secondary); border-radius: 50%; opacity: .55; transform: rotate(-12deg); }
.postmark::after { content: ''; position: absolute; top: 12px; left: 42px; width: 64px; height: 18px; border-block: 4px double var(--s-ink-secondary); }
.journeys { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-block: 2px solid var(--s-ink); }
.journeys a { display: grid; align-content: start; gap: 5px; padding: 23px 22px; border-inline-start: 1px solid var(--s-line); }
.journeys a:first-child { border-inline-start: 0; }
.journeys a:hover, .journeys a:focus-visible { background: var(--s-soft); }
.journeys strong { font: 700 clamp(17px, 2vw, 21px)/1.35 var(--s-font-display); }
.journeys span { font-size: 14px; color: var(--s-ink-secondary); }
.manual { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: clamp(24px, 5vw, 72px); padding-top: 30px; }
.contents { display: grid; gap: 3px; position: sticky; top: 88px; padding-block: 14px; }
.contents strong { font-size: 13px; margin-bottom: 6px; }
.contents a { padding-block: 4px; color: var(--s-ink-secondary); font-size: 14px; }
.contents a:hover, .header-links :hover { color: var(--link); text-decoration: underline; }
.chapters { min-width: 0; max-width: 78ch; }
.chapters section { padding-block: 15px 38px; border-bottom: 1px solid var(--s-line); }
.chapters section + section { padding-top: 36px; }
.chapters section:last-child { border: 0; }
h2 { font: 650 clamp(25px, 3.6vw, 35px)/1.23 var(--s-font-display); letter-spacing: -.04em; margin-bottom: 18px; }
h3, .entries dt { font-weight: 700; font-size: 18px; line-height: 1.4; }
p, dd, .verify li { color: var(--s-ink-secondary); }
.entries { display: grid; gap: 17px; }
.entries dd { margin-top: 4px; }
.chapters a { text-decoration: underline; text-underline-offset: 3px; font-weight: 600; }
.chapters .action { display: inline-block; padding: 9px 18px; margin-top: 20px; color: var(--sheet); background: var(--link); text-decoration: none; border-radius: 6px; }
.protocols { margin: 18px 0; }
.protocols > div { display: grid; grid-template-columns: minmax(9rem, .4fr) 1fr; gap: 14px; border-top: 1px solid var(--s-line); padding-block: 9px; }
.protocols > div:last-child { border-bottom: 1px solid var(--s-line); }
.protocols dt { font-weight: 600; }
.links { margin-top: 16px; flex-wrap: wrap; gap: 8px 24px; }
.steps { display: grid; gap: 24px; margin-block: 24px; }
.steps li { min-width: 0; }
.steps h3 { display: flex; align-items: baseline; gap: 9px; }
.step-number { font: 650 14px/1 var(--s-font-display); color: var(--link); }
.steps p, .local p { margin: 8px 0 10px; }
.steps a { display: inline-block; margin-top: 4px; }
.verify { padding: 16px 20px; border-left: 3px solid var(--s-accent); background: var(--s-soft); }
.verify ul { list-style: disc; padding-inline-start: 20px; margin-top: 5px; }
.verify li + li { margin-top: 5px; }
.local { margin-top: 16px; }
.local summary { cursor: pointer; color: var(--link); font-weight: 650; }
.sponsor-codes { display: flex; flex-wrap: wrap; gap: 18px; margin-top: 20px; }
.sponsor-codes figure { max-width: calc(50% - 9px); }
.sponsor-codes img { aspect-ratio: 1; width: 150px; object-fit: contain; background: #fff; border: 1px solid var(--s-line); border-radius: 6px; }
figcaption { color: var(--s-ink-secondary); font-size: 13px; margin-top: 5px; }
footer { padding-block: 20px 30px; border-top: 1px solid var(--s-line); justify-content: space-between; font-size: 14px; }
@media (max-width: 760px) {
  .manual { display: block; padding-top: 16px; }
  aside { display: none; }
  .postage { flex-basis: 118px; }
  .journeys a { padding: 18px 12px; }
}
@media (max-width: 560px) {
  .wrap { width: calc(100% - 36px); }
  .masthead { height: 54px; }
  .doc-page [id] { scroll-margin-top: 68px; }
  .header-links { gap: 12px; }
  .brand { gap: 7px; }
  .brand img { width: 26px; }
  .brand strong { font-size: 20px; }
  .brand span { padding-left: 9px; font-size: 13px; }
  .postage { display: none; }
  .journeys { grid-template-columns: minmax(0, 1fr); }
  .journeys a { padding: 12px 4px; border: 0; border-block-start: 1px solid var(--s-line); gap: 1px; }
  .journeys a:first-child { border: 0; }
  .protocols > div { grid-template-columns: minmax(0, 1fr); gap: 2px; }
}
</style>
