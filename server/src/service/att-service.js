import orm from '../entity/orm.js';
import email from '../entity/email.js';
import BizError from '../error/biz-error.js';
import { t } from '../i18n/i18n.js';
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS } from '../const/send-limits.js';
import { att } from '../entity/att.js';
import { and, eq, isNull, inArray, getTableColumns } from 'drizzle-orm';
import r2Service from './r2-service.js';
import constant from '../const/constant.js';
import fileUtils from '../utils/file-utils.js';
import { attConst } from '../const/entity-const.js';
import { parseHTML } from 'linkedom';
import { v4 as uuidv4 } from 'uuid';
import domainUtils from '../utils/domain-uitls.js';
import settingService from "./setting-service.js";

function storedImageKey(src, storageDomain, appOrigin) {
	const prefixes = ['{{domain}}', '/api/oss/', '/', ''];
	for (const base of [storageDomain, appOrigin]) {
		if (base) prefixes.unshift(base + '/', base + '/api/oss/');
	}
	for (const prefix of prefixes) {
		if (src.startsWith(prefix + constant.ATTACHMENT_PREFIX)) return src.slice(prefix.length);
	}
	return null;
}

function overSize() {
	return new BizError(t('sendAttachmentSize'), 422);
}

async function readLimited(object, remaining) {
	if (Number(object.headers.get('Content-Length')) > remaining) {
		await object.body.cancel();
		throw overSize();
	}
	const reader = object.body.getReader();
	const chunks = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > remaining) {
			await reader.cancel();
			throw overSize();
		}
		chunks.push(value);
	}
	return new Blob(chunks).arrayBuffer();
}

const attService = {

	async addAtt(c, attachments) {

		for (let attachment of attachments) {

			let metadate = {
				contentType: attachment.mimeType,
			}

			if (!attachment.contentId) {
				metadate.contentDisposition = `attachment;filename=${attachment.filename}`
			} else {
				metadate.contentDisposition = `inline;filename=${attachment.filename}`
				metadate.cacheControl = `max-age=259200`
			}

			await r2Service.putObj(c, attachment.key, attachment.content, metadate);

		}

		await orm(c).insert(att).values(attachments).run();
	},

	list(c, params, userId) {
		const { emailId } = params;

		return orm(c).select().from(att).where(
			and(
				eq(att.emailId, emailId),
				eq(att.userId, userId),
				eq(att.type, attConst.type.ATT),
				isNull(att.contentId)
			)
		).all();
	},

	selectAllByEmailId(c, emailId) {
		return orm(c).select().from(att).where(eq(att.emailId, emailId)).all();
	},

	findForMessage(c, emailId, attId, ownerId) {
		const ownership = ownerId === null ? undefined : eq(email.userId, ownerId);
		return orm(c).select(getTableColumns(att)).from(att)
			.innerJoin(email, and(eq(email.emailId, att.emailId), eq(email.userId, att.userId)))
			.where(and(eq(att.emailId, emailId), eq(att.attId, attId), ownership)).get();
	},

	async restoreContentIds(c, row) {
		if (!row.content || !row.attList.length) return;
		const { r2Domain } = await settingService.query(c);
		const { document } = parseHTML(row.content);
		for (const img of document.querySelectorAll('img[src]')) {
			const src = img.getAttribute('src');
			const key = storedImageKey(src, domainUtils.toOssDomain(r2Domain), new URL(c.req.url).origin);
			if (!key) continue;
			const item = row.attList.find(att => att.key === key && att.contentId)
				|| row.attList.find(att => att.key === key);
			if (!item) {
				img.removeAttribute('src');
				continue;
			}
			item.contentId = item.contentId?.replace(/^<|>$/g, '').replace(/[\r\n<>]/g, '') || 'att-' + item.attId + '@smail';
			img.setAttribute('src', 'cid:' + item.contentId);
		}
		row.content = document.toString();
	},

	async toImageUrlHtml(c, content, userId, remaining = MAX_ATTACHMENT_BYTES) {
		const { r2Domain } = await settingService.query(c);
		const storageDomain = domainUtils.toOssDomain(r2Domain);
		const appOrigin = c.req?.url && new URL(c.req.url).origin;
		const { document } = parseHTML(content || '');
		const images = Array.from(document.querySelectorAll('img'));
		const imageDataList = [];

		for (const img of images) {
			const src = img.getAttribute('src') || '';
			const key = storedImageKey(src, storageDomain, appOrigin);
			if (src.startsWith('data:image') || key) {
				if (imageDataList.length >= MAX_ATTACHMENTS) throw new BizError(t('imageAttLimit'), 422);
				let data;
				if (key) {
					// Older drafts can still refer to stored keys. Authenticate the owning
					// message before looking up bytes in the deduplicated object store.
					const row = await orm(c).select(getTableColumns(att)).from(att)
						.innerJoin(email, and(eq(email.emailId, att.emailId), eq(email.userId, att.userId)))
						.where(and(eq(att.key, key), eq(email.userId, userId))).limit(1).get();
					if (!row) throw new BizError(t('unauthorized'), 403);
					if (row.size > remaining) throw overSize();
					const object = await r2Service.getObj(c, key);
					if (!object) throw new BizError(t('fileNotExist'), 404);
					const content = await readLimited(object, remaining);
					data = { key, size: content.byteLength, filename: row.filename, mimeType: row.mimeType, content };
				} else {
					const encoded = fileUtils.base64ToDataStr(src);
					if (encoded.length > 4 * Math.ceil(remaining / 3)) throw overSize();
					const file = fileUtils.base64ToFile(src);
					if (file.size > remaining) throw overSize();
					const buff = await file.arrayBuffer();
					const key = constant.ATTACHMENT_PREFIX + await fileUtils.getBuffHash(buff) + fileUtils.getExtFileName(file.name);
					data = { key, size: file.size, filename: file.name, mimeType: file.type, buff, content: encoded };
				}
				remaining -= data.size;
				data.contentId = uuidv4().replace(/-/g, '');
				data.type = attConst.type.EMBED;
				img.setAttribute('src', 'cid:' + data.contentId);
				imageDataList.push(data);
			}

			const style = img.getAttribute('style') || '';
			if (!img.hasAttribute('width') && !/(^|\s)width\s*:\s*[^;]+/.test(style)) {
				img.setAttribute('style', (style ? style.trim().replace(/;$/, '') + '; ' : '') + 'max-width: 100%;');
			}
		}
		return { imageDataList, html: document.toString() };
	},

	async saveSendAtt(c, attList, userId, accountId, emailId) {

		const attDataList = [];

		for (let att of attList) {
			att.buff = fileUtils.base64ToUint8Array(att.content);
			att.key = constant.ATTACHMENT_PREFIX + await fileUtils.getBuffHash(att.buff) + fileUtils.getExtFileName(att.filename);
			const attData = { userId, accountId, emailId };
			attData.key = att.key;
			attData.size = att.buff.length;
			attData.filename = att.filename;
			attData.mimeType = att.contentType || att.type || 'application/octet-stream';
			attData.type = attConst.type.ATT;
			attDataList.push(attData);
		}

		await orm(c).insert(att).values(attDataList).run();

		for (let att of attList) {
			await r2Service.putObj(c, att.key, att.buff, {
				contentType: att.contentType || att.type || 'application/octet-stream',
				contentDisposition: `attachment;filename=${att.filename}`
			});
		}

	},

	async saveArticleAtt(c, attDataList, userId, accountId, emailId) {

		for (let attData of attDataList) {
			attData.userId = userId;
			attData.emailId = emailId;
			attData.accountId = accountId;
			attData.type = attConst.type.EMBED;
			if (!attData.buff) {
				continue;
			}
			await r2Service.putObj(c, attData.key, attData.buff, {
				contentType: attData.mimeType,
				cacheControl: `max-age=259200`,
				contentDisposition: `inline;filename=${attData.filename}`
			});
			delete attData.buff;
		}

		await orm(c).insert(att).values(attDataList).run();

	},

	async removeByUserIds(c, userIds) {
		await this.removeAttByField(c, 'user_id', userIds);
	},

	async removeByEmailIds(c, emailIds) {
		await this.removeAttByField(c, 'email_id', emailIds);
	},

	selectByEmailIds(c, emailIds) {
		return orm(c).select().from(att).where(
			and(
				inArray(att.emailId, emailIds),
				eq(att.type, attConst.type.ATT)
			))
			.all();
	},

	// 注意：本函数并非死代码 —— removeByUserIds / removeByEmailIds / removeByAccountId
	// 三个方法都依赖它。eed06dc 曾以「drop dead removeAttByField」为由删除，
	// 导致邮件彻底删除、管理员删邮箱/删用户全部在运行时抛 TypeError。勿再删。
	// fieldName 只允许传固定的列名（user_id / email_id / account_id），不要传入外部输入。
	async removeAttByField(c, fieldName, fieldValues) {

		const sqlList = [];

		fieldValues.forEach(value => {

			sqlList.push(

				c.env.db.prepare(
					`SELECT a.key, a.att_id
						FROM attachments a
							   JOIN (SELECT key
									 FROM attachments
									 GROUP BY key
									 HAVING COUNT (*) = 1) t
									ON a.key = t.key
						WHERE a.${fieldName} = ?;`
					).bind(value)
			)

			sqlList.push(c.env.db.prepare(`DELETE FROM attachments WHERE ${fieldName} = ?`).bind(value))

		});

		const attListResult = await c.env.db.batch(sqlList);

		const delKeyList = attListResult.flatMap(r => r.results ? r.results.map(row => row.key) : []);

		if (delKeyList.length > 0) {
			await this.batchDelete(c, delKeyList);
		}

	},

	async batchDelete(c, keys) {
		if (!keys.length) return;

		const BATCH_SIZE = 1000;

		for (let i = 0; i < keys.length; i += BATCH_SIZE) {
			const batch = keys.slice(i, i + BATCH_SIZE);
			await r2Service.delete(c, batch);
		}

	},

	async removeByAccountId(c, accountId) {
		await this.removeAttByField(c, "account_id", [accountId])
	},

};

export default attService;
