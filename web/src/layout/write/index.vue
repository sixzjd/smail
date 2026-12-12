<template>
  <div class="compose-overlay" v-show="show">
    <div class="compose-box" role="dialog" aria-modal="true" :aria-label="t('compose')">
      <!-- Header -->
      <div class="compose-header">
        <div class="compose-header-left">
          <img class="compose-logo-block" src="/smail-icon.svg" alt="smail" @error="$event.target.src='/smail-icon.png'" />
          <div class="compose-logo-text"><span>s</span>mail</div>
          <span class="compose-sender-label">{{ $t('sender') }}:</span>
          <span class="compose-sender-name">{{ form.name }}</span>
          <span class="compose-sender-email">&lt;{{ form.sendEmail }}&gt;</span>
        </div>
        <button class="compose-close" :disabled="busy" @click="close" :aria-label="t('composeClose')">
          <Icon icon="material-symbols-light:close-rounded" width="20" height="20" />
        </button>
      </div>

      <!-- Body -->
      <div class="compose-body" :aria-busy="busy">
        <!-- Recipients -->
        <div class="compose-field compose-field--recipients" :inert="locked">
          <label for="compose-to">{{ t('recipient') }}</label>
          <div class="compose-tag-input">
            <div class="tag-input-area">
              <span class="recipient-tag" v-for="(email, idx) in form.receiveEmail" :key="idx">
                {{ email }}
                <button class="recipient-tag-rm" :aria-label="t('composeRemove', { name: email })" @click="form.receiveEmail.splice(idx, 1)" type="button">&times;</button>
              </span>
              <input
                class="tag-text-input"
                :value="recipientQuery"
                @input="recipientQuery = $event.target.value; onRecipientInput()"
                @keydown="handleRecipientKeydown"
                @focus="onRecipientFocus"
                @blur="onRecipientBlur"
                :placeholder="form.receiveEmail.length === 0 ? 'user@example.com' : ''"
                id="compose-to" ref="recipientInputRef"
              />
            </div>
            <button class="add-contact-btn" @click.stop="openContacts" type="button" :title="$t('recentContacts')">
              <Icon icon="fa7-solid:user-plus" width="16" height="16" />
            </button>
            <!-- Autocomplete dropdown -->
            <div class="ac-dropdown" v-if="showAcDropdown">
              <div
                class="ac-item"
                v-for="item in selectRecipientList"
                :key="item"
                @mousedown.prevent="selectRecipient(item)"
              >{{ item }}</div>
            </div>
          </div>
        </div>

        <!-- CC -->
        <div class="compose-field compose-field--cc" :inert="locked">
          <label for="compose-cc">{{ t('cc') }}</label>
          <div class="compose-tag-input">
            <div class="tag-input-area">
              <span class="recipient-tag" v-for="(email, idx) in form.cc" :key="'cc-'+idx">
                {{ email }}
                <button class="recipient-tag-rm" :aria-label="t('composeRemove', { name: email })" @click="form.cc.splice(idx, 1)" type="button">&times;</button>
              </span>
              <input
                class="tag-text-input"
                v-model="ccQuery"
                @keydown="handleCcKeydown"
                @blur="onCcBlur"
                :placeholder="form.cc.length === 0 ? ($t('cc') || '抄送') : ''"
                id="compose-cc"
              />
            </div>
          </div>
        </div>

        <!-- Subject -->
        <div class="compose-field">
          <input
            class="compose-subject"
            v-model="form.subject" :disabled="locked" :aria-label="t('subject')"
            :placeholder="$t('subject')"
          />
        </div>

        <!-- Editor -->
        <div class="compose-editor" :inert="locked">
          <tinyEditor @reading="editorReading = $event" @read-error="toast(t('composeReadFailed'), 'error')" :def-value="defValue" ref="editor" @change="change" @focus="focusChange" />
        </div>

        <!-- Bottom bar -->
        <div class="compose-actions">
          <div class="compose-actions-left" :inert="locked">
            <button class="icon-btn" @click="chooseFile" type="button" :title="$t('attachments')">
              <Icon icon="iconamoon:attachment-fill" width="20" height="20" />
            </button>
            <button class="icon-btn" @click="clearContent" type="button" :title="t('composeClearBody')" :aria-label="t('composeClearBody')">
              <Icon icon="material-symbols:delete-outline" width="20" height="20" />
            </button>
            <div class="compose-att-list" v-if="form.attachments.length > 0">
              <div class="compose-att-item" v-for="(item, index) in form.attachments" :key="index">
                <Icon v-bind="getIconByName(item.filename)" />
                <span class="compose-att-name">{{ item.filename }}</span>
                <span class="compose-att-size">{{ formatBytes(item.size) }}</span>
                <button class="compose-att-rm" :aria-label="t('composeRemove', {name: item.filename})" @click="delAtt(index)" type="button">
                  <Icon icon="material-symbols-light:close-rounded" width="16" height="16" />
                </button>
              </div>
            </div>
          </div>
          <div class="compose-actions-right">
            <span class="compose-status" role="status" aria-live="polite">{{ statusText }}</span>
            <s-button type="primary" :disabled="busy" @click="sendEmail">{{ form.pendingSend ? t('composeCheck') : sendBtnText }}</s-button>
          </div>
        </div>
      </div>
    </div>

    <!-- Contacts dialog -->
    <s-modal v-model="showContacts" :title="t('recentContacts')" size="md" @close="clearSelectContact">
      <s-table
        ref="contactsTabRef"
        :columns="contactColumns"
        :data="contacts"
        selection
        rowKey="email"
        @selection-change="onContactSelection"
      />
      <template #footer>
        <div class="contacts-footer">
          <s-button type="secondary" @click="deleteContact">{{ t('clear') }}</s-button>
          <s-button type="primary" @click="chooseContact">{{ t('selectContacts') }}</s-button>
        </div>
      </template>
    </s-modal>
  </div>
</template>
<script setup>
import tinyEditor from '@/components/tiny-editor/index.vue'
import {nextTick, onMounted, onUnmounted, reactive, ref, computed} from "vue";
import {Icon} from "@iconify/vue";
import {useUserStore} from "@/store/user.js";
import {emailSend} from "@/request/email.js";
import {isEmail} from "@/utils/verify-utils.js";
import {useAccountStore} from "@/store/account.js";
import {useEmailStore} from "@/store/email.js";
import {fileToBase64, formatBytes, base64Size} from "@/utils/file-utils.js";
import {getIconByName} from "@/utils/icon-utils.js";
import DOMPurify from 'dompurify';
import {formatDetailDate} from "@/utils/day.js";
import {userDraftStore} from "@/store/draft.js";
import {useWriterStore} from "@/store/writer.js";
import {useI18n} from "vue-i18n";
import router from "@/router/index.js";
import { toast } from '@/components/ui/toast.js'
import { confirm } from '@/components/ui/confirm.js'
import SButton from '@/components/ui/s-button.vue'
import SModal from '@/components/ui/s-modal.vue'
import STable from '@/components/ui/s-table.vue'

defineExpose({
  open,
  openReply,
  openForward,
  openDraft
})

const {t} = useI18n()
const writerStore = useWriterStore();
const draftStore = userDraftStore()
const emailStore = useEmailStore();
const accountStore = useAccountStore()
const editor = ref({})
const userStore = useUserStore();
const show = ref(false);
const percent = ref(0)
const sending = ref(false)
const closing = ref(false)
const reading = ref(false)
const editorReading = ref(false)
const busy = computed(() => sending.value || closing.value || reading.value || editorReading.value)
const locked = computed(() => busy.value || form.pendingSend)
const statusText = computed(() => {
  if (reading.value || editorReading.value) return t('composeReading')
  if (sending.value) return percent.value < 100 ? t('composeUploading', { percent: percent.value }) : t('sending')
  return form.pendingSend ? t('composeUnconfirmed') : ''
})
const defValue = ref('')
const contactsTabRef = ref(null)
const showContacts = ref(false)
const recipientInputRef = ref(null)
const recipientQuery = ref('')
const ccQuery = ref('')
const showAcDropdown = ref(false)
function emptyForm() {
  return { sendEmail: '', receiveEmail: [], cc: [], accountId: -1, name: '', subject: '', content: '',
    sendType: '', text: '', emailId: 0, attachments: [], draftId: null, requestId: null, pendingSend: false }
}
const form = reactive(emptyForm())
let session = 0

const selectRecipientList = ref([])

const sendBtnText = computed(() => {
  if (form.sendType === 'reply') return t('reply')
  if (form.sendType === 'forward') return t('forward')
  return t('send')
})

const contacts = computed(() => writerStore.sendRecipientRecord.map(item => ({email: item})))

const contactColumns = [
  { prop: 'email', label: '' }
]

let contactSelection = []

function onContactSelection(rows) {
  contactSelection = rows
}

function openContacts() {
  showContacts.value = true
  nextTick(() => {
    if (contactsTabRef.value) {
      contactsTabRef.value.clearSelection()
    }
    contactSelection = []
  })
}

function deleteContact() {
  confirm(t('confirmDeletionOfContacts'), t('confirm')).then(ok => {
    if (!ok) return
    const contactList = contactSelection.map(item => item.email);
    form.receiveEmail = form.receiveEmail.filter(item => !contactList.includes(item));
    writerStore.sendRecipientRecord = writerStore.sendRecipientRecord.filter(item => !contactList.includes(item));
  })
}

function chooseContact() {
  const contactList = contactSelection.map(item => item.email);
  contactList.forEach(item => {
    if (!form.receiveEmail.includes(item)) {
      form.receiveEmail.push(item);
    }
  })

  form.receiveEmail = form.receiveEmail.filter(item => {
    return contactList.includes(item) || !writerStore.sendRecipientRecord.includes(item);
  });

  showContacts.value = false
}

function clearSelectContact() {
  if (contactsTabRef.value) {
    contactsTabRef.value.clearSelection();
  }
  contactSelection = []
}

/* ── Recipient tag input ── */

function onRecipientInput() {
  const val = recipientQuery.value.trim()
  selectRecipientList.value = val
    ? writerStore.sendRecipientRecord.filter(item => !form.receiveEmail.includes(item) && item.startsWith(val)).slice(0, 10)
    : []
  showAcDropdown.value = selectRecipientList.value.length > 0
}

function onRecipientFocus() {
  onRecipientInput()
}

function onRecipientBlur() {
  showAcDropdown.value = false
  commitQuery(recipientQuery, form.receiveEmail)
}

function selectRecipient(email) {
  if (!form.receiveEmail.includes(email)) {
    form.receiveEmail.push(email)
  }
  recipientQuery.value = ''
  selectRecipientList.value = []
  showAcDropdown.value = false
  recipientInputRef.value?.focus()
}

function commitQuery(query, list) {
  const tokens = query.value.split(/[,，;；\s]+/).filter(Boolean)
  const invalid = []
  for (const value of tokens) {
    const email = value.toLowerCase()
    if (!isEmail(email)) invalid.push(value)
    else if (!list.includes(email)) list.push(email)
  }
  query.value = invalid.join(', ')
  return !invalid.length
}

function handleTagKeydown(event, query, list) {
  if (event.isComposing || !['Enter', ',', '，', ';'].includes(event.key)) return
  event.preventDefault()
  if (!commitQuery(query, list)) toast(t('composeInvalidRecipient'), 'error')
  showAcDropdown.value = false
}

function handleRecipientKeydown(event) { handleTagKeydown(event, recipientQuery, form.receiveEmail) }
function handleCcKeydown(event) { handleTagKeydown(event, ccQuery, form.cc) }
function onCcBlur() { commitQuery(ccQuery, form.cc) }

/* ── Content / attachments ── */

async function clearContent() {
  if (locked.value) return
  closing.value = true
  try {
    if (await confirm(t('composeClearConfirm'), t('composeClearBody'))) {
      form.receiveEmail = []
      form.cc = []
      form.attachments = []
      form.subject = ''
      form.sendType = ''
      form.emailId = 0
      recipientQuery.value = ''
      ccQuery.value = ''
      defValue.value = ''
      editor.value.clearEditor()
    }
  } finally {
    closing.value = false
  }
}

function delAtt(index) {
  if (!locked.value) form.attachments.splice(index, 1)
}

const MAX_BYTES = 20 * 1024 * 1024

function chooseFile() {
  if (locked.value) return
  const currentSession = session
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.onchange = async () => {
    if (!show.value || currentSession !== session || locked.value) return
    const files = [...input.files]
    const total = [...files, ...form.attachments].reduce((sum, file) => sum + file.size, 0)
    if (files.length + form.attachments.length > 10 || total > MAX_BYTES) {
      toast(t('composeFileLimit'), 'error')
      return
    }
    reading.value = true
    try {
      const ready = []
      for (const file of files) ready.push({ filename: file.name, size: file.size, contentType: file.type, content: await fileToBase64(file) })
      form.attachments.push(...ready)
    } catch {
      toast(t('composeReadFailed'), 'error')
    } finally {
      reading.value = false
    }
  }
  input.click()
}

function snapshot() {
  return JSON.parse(JSON.stringify({ ...form, recipientQuery: recipientQuery.value, ccQuery: ccQuery.value }))
}

function hasBody() {
  return Boolean(form.text.trim() || /<(img|hr|table)\b/i.test(form.content))
}

async function sendEmail() {
  if (busy.value) return
  if (!form.pendingSend) {
    const validTo = commitQuery(recipientQuery, form.receiveEmail)
    const validCc = commitQuery(ccQuery, form.cc)
    if (!validTo || !validCc) return toast(t('composeInvalidRecipient'), 'error')
    if (!form.receiveEmail.length) return toast(t('emptyRecipientMsg'), 'error')
    form.content = editor.value.getContent()
    const images = [...new DOMParser().parseFromString(form.content, 'text/html').images]
      .filter(image => image.getAttribute('src')?.startsWith('data:image'))
    const inlineBytes = images.reduce((total, image) => total + base64Size(image.src.split(',')[1] || ''), 0)
    const fileBytes = form.attachments.reduce((total, file) => total + (file.size ?? base64Size(file.content)), 0)
    if (images.length > 10 || form.attachments.length > 10 || inlineBytes + fileBytes > MAX_BYTES) {
      return toast(t('composeFileLimit'), 'error')
    }
    if (!hasBody() && !form.attachments.length) return toast(t('emptyContentMsg'), 'error')
  }

  sending.value = true
  percent.value = 0
  let submitted = false
  try {
    form.requestId ||= crypto.randomUUID()
    form.pendingSend = true
    form.draftId = await draftStore.save(snapshot())
    const message = snapshot()
    submitted = true
    const result = await emailSend(message, e => { if (e.total) percent.value = Math.round(e.loaded * 100 / e.total) })
    await draftStore.remove([form.draftId])
    for (const row of result) emailStore.sendScroll?.addItem(row)
    const recent = [...new Set([...form.receiveEmail, ...form.cc, ...writerStore.sendRecipientRecord])]
    writerStore.sendRecipientRecord = recent.slice(0, 500)
    finishCompose()
    toast(t('sendSuccessMsg'), 'success')
    userStore.refreshUserInfo()
  } catch (error) {
    // Keep the original payload/key for transport errors or an uncertain provider response.
    if (!submitted || [401, 403, 404, 422, 501].includes(error.code)) {
      form.pendingSend = false
      if (submitted) {
        form.requestId = null
        try { await draftStore.save(snapshot()) } catch { /* the original durable snapshot is still available */ }
      }
    }
    toast(submitted ? (error.message || t('composeUnconfirmed')) : t('composeSaveFailed'), 'error')
    if (error.code === 401) {
      localStorage.removeItem('token')
      router.replace('/login')
    }
  } finally {
    percent.value = 0
    sending.value = false
  }
}

function finishCompose() {
  show.value = false
  session++
  Object.assign(form, emptyForm())
  recipientQuery.value = ''
  ccQuery.value = ''
  defValue.value = ''
  editor.value.clearEditor()
  showAcDropdown.value = false
}

function change(content, text) {
  form.content = content
  form.text = text
}

function focusChange() {
  showAcDropdown.value = false
}

function open() {
  if (show.value || busy.value) return false
  const sender = accountStore.currentAccount.email ? accountStore.currentAccount : userStore.user.account
  form.sendEmail = sender.email
  form.accountId = sender.accountId
  form.name = sender.name || userStore.user.name
  show.value = true
  session++
  editor.value.focus()
  return true
}

function escapeHtml(value) {
  const span = document.createElement('span')
  span.textContent = value || ''
  return span.innerHTML
}

function loadBody(content, text) {
  form.content = content
  form.text = text || new DOMParser().parseFromString(content, 'text/html').body.textContent || ''
  defValue.value = content
}

function quotedBody(email) {
  return DOMPurify.sanitize(email.content || '<pre>' + escapeHtml(email.text) + '</pre>')
}

function openForward(email) {
  if (!open()) return
  form.subject = email.subject || ''
  form.sendType = 'forward'
  form.attachments = email.forwardAttachments || []
  loadBody(quotedBody(email), email.text)
}

function openReply(email) {
  if (!open()) return
  form.receiveEmail = [email.sendEmail]
  const subject = email.subject || ''
  form.subject = /^(?:re|回复)[:：]/i.test(subject) ? subject : 'Re: ' + subject
  form.sendType = 'reply'
  form.emailId = email.emailId
  const attribution = escapeHtml(formatDetailDate(email.createTime) + ' ' + (email.name || '') + ' <' + email.sendEmail + '> ' + t('wrote'))
  loadBody('<div><br></div><div>' + attribution + ':</div><blockquote>' + quotedBody(email) + '</blockquote>')
}

function openDraft(draft) {
  if (!open()) return
  const defaults = { ...form }
  for (const key of Object.keys(emptyForm())) form[key] = draft[key] ?? defaults[key]
  form.receiveEmail = [...(draft.receiveEmail || [])]
  form.cc = [...(draft.cc || [])]
  form.attachments = [...(draft.attachments || [])]
  recipientQuery.value = draft.recipientQuery || ''
  ccQuery.value = draft.ccQuery || ''
  const clean = DOMPurify.sanitize(form.content)
  if (form.pendingSend) defValue.value = clean
  else loadBody(clean, form.text)
}

async function close() {
  if (!show.value || busy.value || showContacts.value) return
  closing.value = true
  try {
    if (!form.pendingSend) form.content = editor.value.getContent()
    const meaningful = hasBody() || form.subject.trim() || form.receiveEmail.length || form.cc.length ||
      recipientQuery.value || ccQuery.value || form.attachments.length || form.pendingSend
    if (meaningful) await draftStore.save(snapshot())
    else if (form.draftId != null) await draftStore.remove([form.draftId])
    finishCompose()
  } catch {
    toast(t('composeSaveFailed'), 'error')
  } finally {
    closing.value = false
  }
}

function handleKeyDown(event) {
  if (event.key === 'Escape' && show.value) {
    if (showContacts.value) showContacts.value = false
    else close()
  }
}
onMounted(() => window.addEventListener('keydown', handleKeyDown))
onUnmounted(() => window.removeEventListener('keydown', handleKeyDown))

</script>
<style scoped lang="scss">
/* ── Overlay ── */
.compose-overlay {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.25);
  backdrop-filter: blur(4px);
}

/* ── Compose box ── */
.compose-box {
  background: var(--s-paper);
  width: min(1200px, calc(100% - 48px));
  border-radius: var(--s-radius-xl);
  box-shadow: var(--s-shadow);
  display: grid;
  grid-template-rows: auto 1fr;
  overflow: hidden;

  @media (max-width: 1024px) {
    width: 100%;
    height: 100%;
    border-radius: 0;
  }

  @media (min-width: 1025px) {
    height: min(780px, calc(100vh - 60px));
  }
}

/* ── Header ── */
.compose-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  border-bottom: 1px solid var(--s-line);
}

.compose-header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.compose-logo-block {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  object-fit: cover;
  flex-shrink: 0;
}

.compose-logo-text {
  font-family: var(--s-font-display);
  font-weight: 800;
  font-size: 16px;
  color: var(--s-ink);
  flex-shrink: 0;
}

.compose-logo-text span {
  color: var(--s-accent);
}

.compose-sender-label {
  font-size: 13px;
  color: var(--s-muted);
  flex-shrink: 0;
}

.compose-sender-name {
  font-family: var(--s-font-display);
  font-weight: 600;
  font-size: 14px;
  color: var(--s-ink);
}

.compose-sender-email {
  font-size: 13px;
  color: var(--s-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.compose-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: none;
  background: transparent;
  border-radius: var(--s-radius);
  color: var(--s-muted);
  cursor: pointer;
  transition: all var(--s-ease);
  flex-shrink: 0;

  &:hover {
    background: var(--s-soft);
    color: var(--s-ink);
  }
}

/* ── Body ── */
.compose-body {
  display: flex;
  flex-direction: column;
  padding: 16px 20px 20px;
  gap: 12px;
  height: 100%;
  overflow: hidden;
}

/* ── Recipients ── */
.compose-field--recipients,
.compose-field--cc {
  position: relative;
}

.compose-tag-input {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  border: 1px solid var(--s-line);
  border-radius: var(--s-radius);
  padding: 6px 8px;
  background: var(--s-paper);
  position: relative;
  transition: border-color var(--s-ease);

  &:focus-within {
    border-color: var(--s-accent);
  }
}

.tag-input-area {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  flex: 1;
  min-width: 0;
  align-items: center;
}

.recipient-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 8px;
  background: var(--s-soft);
  border: 1px solid var(--s-line);
  border-radius: 100px;
  font-size: 12px;
  font-family: var(--s-font-body);
  color: var(--s-ink);
  white-space: nowrap;
  line-height: 1.6;
}

.recipient-tag-rm {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: none;
  background: transparent;
  color: var(--s-muted);
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
  border-radius: 50%;
  padding: 0;

  &:hover {
    background: var(--s-line);
    color: var(--s-danger);
  }
}

.tag-text-input {
  border: none;
  outline: none;
  font-size: 14px;
  font-family: var(--s-font-body);
  color: var(--s-ink);
  background: transparent;
  min-width: 100px;
  flex: 1;
  padding: 2px 0;

  &::placeholder {
    color: var(--s-muted);
  }
}

.add-contact-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  color: var(--s-muted);
  cursor: pointer;
  border-radius: var(--s-radius);
  flex-shrink: 0;
  transition: all var(--s-ease);

  &:hover {
    background: var(--s-soft);
    color: var(--s-accent);
  }
}

/* ── Autocomplete dropdown ── */
.ac-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  margin-top: 4px;
  background: var(--s-paper);
  border: 1px solid var(--s-line);
  border-radius: var(--s-radius);
  box-shadow: var(--s-shadow);
  z-index: 10;
  max-height: 200px;
  overflow-y: auto;
}

.ac-item {
  padding: 8px 12px;
  font-size: 13px;
  font-family: var(--s-font-body);
  color: var(--s-ink);
  cursor: pointer;
  transition: background var(--s-ease);

  &:hover {
    background: var(--s-soft);
  }
}

/* ── Subject ── */
.compose-subject {
  width: 100%;
  border: 1px solid var(--s-line);
  border-radius: var(--s-radius);
  outline: none;
  font-family: var(--s-font-body);
  font-size: 14px;
  color: var(--s-ink);
  background: var(--s-paper);
  padding: 8px 10px;
  transition: border-color var(--s-ease);

  &:focus {
    border-color: var(--s-accent);
  }

  &::placeholder {
    color: var(--s-muted);
  }
}

/* ── Editor ── */
.compose-editor {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

/* ── Bottom bar ── */
.compose-actions {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
  padding-top: 8px;
  border-top: 1px solid var(--s-line);
}

.compose-actions-left {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  flex: 1;
  min-width: 0;
}

.compose-actions-right {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-shrink: 1;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: none;
  background: transparent;
  color: var(--s-muted);
  cursor: pointer;
  border-radius: var(--s-radius);
  transition: all var(--s-ease);

  &:hover {
    background: var(--s-soft);
    color: var(--s-ink);
  }
}

/* ── Attachment list ── */
.compose-att-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-left: 4px;
  max-height: 80px;
  overflow-y: auto;
}

.compose-att-item {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  background: var(--s-soft);
  border: 1px solid var(--s-line);
  border-radius: var(--s-radius);
  font-size: 12px;
  color: var(--s-ink);
}

.compose-att-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 160px;
}

.compose-att-size {
  color: var(--s-muted);
  white-space: nowrap;
}

.compose-att-rm {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: none;
  background: transparent;
  color: var(--s-muted);
  cursor: pointer;
  border-radius: 50%;
  padding: 0;

  &:hover {
    color: var(--s-danger);
    background: var(--s-soft);
  }
}

.compose-status, .compose-field label {
  font-size: 13px;
  color: var(--s-muted);
}
.compose-field label { display: block; margin-bottom: 4px; }
.compose-tag-input { max-height: 100px; }
.tag-input-area { max-height: 82px; overflow-y: auto; }
.compose-att-rm { flex-shrink: 0; }
@media (max-width: 600px) {
  .compose-body { padding: 8px 12px; gap: 6px; min-height: 0; overflow-y: auto; }
  .compose-actions { flex-wrap: wrap; }
  .compose-actions-right { margin-left: auto; }
  .compose-editor { min-height: 140px; }
}

/* ── Contacts dialog ── */
.contacts-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  width: 100%;
}
</style>
