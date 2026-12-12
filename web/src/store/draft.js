import { defineStore } from 'pinia'
import db from '@/db/db.js'
import dayjs from 'dayjs'

export const userDraftStore = defineStore('draft', {
  state: () => ({ refreshList: 0 }),
  actions: {
    async save(snapshot) {
      const database = db.value
      const { attachments = [], draftId, ...draft } = snapshot
      const id = await database.transaction('rw', database.draft, database.att, async () => {
        draft.createTime ||= dayjs().utc().format('YYYY-MM-DD HH:mm:ss')
        if (draftId != null) draft.draftId = draftId
        const id = await database.draft.put(draft)
        await database.att.put({ draftId: id, attachments })
        return id
      })
      this.refreshList++
      return id
    },
    async remove(ids) {
      const database = db.value
      await database.transaction('rw', database.draft, database.att, async () => {
        await database.draft.bulkDelete(ids)
        await database.att.bulkDelete(ids)
      })
      this.refreshList++
    }
  }
})
