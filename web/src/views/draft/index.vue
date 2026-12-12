<template>
  <div class="draft-view">
    <emailScroll ref="scroll"
                 :allow-star="false"
                 :getEmailList="getEmailList"
                 :emailDelete="emailDelete"
                 :star-add="starAdd"
                 :star-cancel="starCancel"
                 @jump="jumpContent"
                 actionLeft="6px"
                 :show-account-icon="false"
                 :show-first-loading="false"
                 :showStar="false"
                 @delete-draft="deleteDraft"
                 :type="'draft'"
    >
      <template #name="props">
        <span class="draft-recipient">{{ props.email.receiveEmail?.join(',') || '(' + $t('noRecipient') + ')' }}</span>
      </template>
      <template #subject="props">
        {{ props.email.subject || '(' + $t('noSubject') + ')' }}
      </template>
    </emailScroll>
  </div>
</template>

<script setup>
import emailScroll from "@/components/email-scroll/index.vue"
import {emailDelete} from "@/request/email.js";
import {starAdd, starCancel} from "@/request/star.js";
import {defineOptions, ref, watch} from "vue";
import {useUiStore} from "@/store/ui.js";
import {userDraftStore} from "@/store/draft.js";
import db from "@/db/db.js"

defineOptions({
  name: 'draft'
})

const draftStore = userDraftStore();
const uiStore = useUiStore();
const scroll = ref({})

watch(() => draftStore.refreshList, async () => {
  const {list} = await getEmailList();
    if (!scroll.value?.emailList) return
    scroll.value.emailList.length = 0
    scroll.value.handleList(list);
    scroll.value.emailList.push(...list)
})

async function getEmailList() {
  const list = await db.value.draft.orderBy('createTime').reverse().toArray()
  return { list }
}

function deleteDraft(draftIds) {
  return draftStore.remove(draftIds)
}

async function jumpContent(email) {
  const att = await db.value.att.get(email.draftId)
  uiStore.writerRef.openDraft({ ...email, attachments: att?.attachments || [] })
}

</script>

<style scoped lang="scss">
.draft-view {
  height: 100%;
  width: 100%;
  overflow: hidden;
}

.draft-recipient {
  font-weight: 500;
  color: var(--s-ink-secondary);
  font-size: 14px;
}
</style>
