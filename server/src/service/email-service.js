import orm from '../entity/orm.js';
import email from '../entity/email.js';
import { attConst, emailConst, isDel, settingConst } from '../const/entity-const.js';
import { and, desc, eq, gt, inArray, lt, count, asc, sql, ne, or, like, lte, gte, getTableColumns } from 'drizzle-orm';
import { star } from '../entity/star.js';
import settingService from './setting-service.js';
import accountService from './account-service.js';
import BizError from '../error/biz-error.js';
import emailUtils from '../utils/email-utils.js';
import fileUtils from '../utils/file-utils.js';
import { normalizeRecipients, normalizeFiles, fingerprint, stageFiles, stageRequest, lookupRequest, finishRequest } from './send-request.js';
import { Resend } from 'resend';
import attService from './att-service.js';
import { parseHTML } from 'linkedom';
import userService from './user-service.js';
import roleService from './role-service.js';
import user from '../entity/user.js';
import starService from './star-service.js';
import dayjs from 'dayjs';
import kvConst from '../const/kv-const.js';
import { t } from '../i18n/i18n.js'
import domainUtils from '../utils/domain-uitls.js';
import account from "../entity/account.js";

const listColumns = { ...getTableColumns(email) };
delete listColumns.content;
const previewColumns = { ...listColumns, text: sql`substr(${email.text}, 1, 240)`.as('text') };
const cursorColumns = { emailId: email.emailId, accountId: email.accountId, userId: email.userId };

function normalizeEmailQuery(emailId, size, timeSort) {
	size = Number(size);
	emailId = Number(emailId);
	if (size > 50) size = 50;
	if (!emailId) emailId = timeSort ? 0 : 9999999999;
	return { emailId, size };
}

const emailService = {

	async list(c, params, userId) {

		let { type, accountId, timeSort, allReceive } = params;

		timeSort = Number(timeSort);
		accountId = Number(accountId);
		allReceive = Number(allReceive);

		const { emailId: eid, size } = normalizeEmailQuery(params.emailId, params.size, timeSort);

		if (isNaN(allReceive)) {
			let accountRow = await accountService.selectById(c, accountId);
			allReceive = accountRow.allReceive;
		}

		const isTrash = type === 'trash';
		const isDelFilter = isTrash ? isDel.DELETE : isDel.NORMAL;

		const conditions = and(
			allReceive ? undefined : eq(email.accountId, accountId),
			eq(email.userId, userId),
			isTrash ? undefined : eq(email.type, type),
			eq(email.isDel, isDelFilter),
			eq(account.isDel, isDel.NORMAL)
		);
		const listQuery = orm(c).select({
			...(params.preview === '1' ? previewColumns : listColumns),
			starId: star.starId
		}).from(email)
			.innerJoin(account, eq(account.accountId, email.accountId))
			.leftJoin(star, and(eq(star.emailId, email.emailId), eq(star.userId, userId)))
			.where(and(conditions, timeSort ? gt(email.emailId, eid) : lt(email.emailId, eid)))
			.orderBy(timeSort ? asc(email.emailId) : desc(email.emailId)).limit(size).all();

		const includeMeta = params.includeMeta !== '0';
		const totalQuery = includeMeta && orm(c).select({ total: count() }).from(email)
			.innerJoin(account, eq(account.accountId, email.accountId)).where(conditions).get();
		// On the initial newest-first page the first row already is the latest.
		const needsLatest = includeMeta && (timeSort || Number(params.emailId) > 0);
		const latestQuery = needsLatest && orm(c).select(cursorColumns).from(email)
			.innerJoin(account, eq(account.accountId, email.accountId)).where(conditions)
			.orderBy(desc(email.emailId)).limit(1).get();
		const [rows, countRow, latest] = await Promise.all([listQuery, totalQuery, latestQuery]);
		const list = rows.map(row => ({ ...row, isStar: row.starId == null ? 0 : 1 }));
		if (!includeMeta) return { list };
		const newest = needsLatest ? latest : list[0];
		const latestEmail = { emailId: newest?.emailId ?? 0, accountId: newest?.accountId ?? accountId, userId };
		return { list, total: countRow.total, latestEmail };
	},

	async delete(c, params, userId) {
		const { emailIds } = params;
		const emailIdList = emailIds.split(',').map(Number);
		await orm(c).update(email).set({ isDel: isDel.DELETE }).where(
			and(
				eq(email.userId, userId),
				inArray(email.emailId, emailIdList)))
			.run();
	},

	receive(c, params, cidAttList, r2domain) {
		params.content = this.imgReplace(params.content, cidAttList, r2domain)
		return orm(c).insert(email).values({ ...params }).returning().get();
	},

	async send(c, params, userId) {
		const db = c.env.db;
		const key = params.requestId ?? crypto.randomUUID();
		if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(key)) throw new BizError(t('sendInvalidRequest'), 422);
		const { receiveEmail, cc, bcc, addresses } = normalizeRecipients(params);
		const { attachments, remainingBytes } = normalizeFiles(params.attachments);
		const { accountId, sendType = '', emailId = 0, content = '', subject = '', text = '', name = '' } = params;
		if (![content, subject, text, name, sendType].every(v => typeof v === 'string') ||
			/[\r\n]/.test(name + subject) || name.length > 255 || subject.length > 998 ||
			content.length > 30 * 1024 * 1024 || text.length > 1024 * 1024) throw new BizError(t('sendInvalidRequest'), 422);
		const hash = await fingerprint({ accountId, sendType, emailId, content, subject, text, name, receiveEmail, cc, bcc }, attachments);
		let request = await lookupRequest(db, userId, key);
		const readResult = async () => {
			const row = await orm(c).select().from(email).where(and(eq(email.emailId, request.email_id), eq(email.userId, userId))).get();
			// A completed request remains completed after its Sent copy is removed.
			if (!row) return [];
			row.attList = await attService.selectByEmailIds(c, [row.emailId]);
			return [row];
		};
		const checkRequest = () => {
			if (request.payload_hash !== hash) throw new BizError(t('sendPayloadConflict'), 409);
			if (request.state === 'dispatching') throw new BizError(t('sendUnconfirmed'), 409);
			if (request.state === 'rejected') throw new BizError(t('sendRejected'), 422);
		};
		if (request) {
			checkRequest();
			if (request.state === 'done') return readResult();
		}

		const { resendTokens, r2Domain, send, domainList, noRecipient } = await settingService.query(c);
		if (send === settingConst.send.CLOSE) throw new BizError(t('disabledSend'), 403);
		const userRow = await userService.selectById(c, userId);
		const role = await roleService.selectById(c, userRow.type);
		const sender = await accountService.selectById(c, accountId);
		if (!sender) throw new BizError(t('senderAccountNotExist'), 422);
		if (sender.userId !== userId) throw new BizError(t('sendEmailNotCurUser'), 403);
		const allInternal = addresses.every(address => domainList.includes('@' + emailUtils.getDomain(address)));
		const isAdmin = userRow.email === c.env.admin;
		const quota = !isAdmin && role.sendCount && ['day', 'count'].includes(role.sendType) ? role.sendCount : null;
		const charge = Boolean(role.sendCount && role.sendType !== 'internal');
		const quotaError = () => new BizError(t(role.sendType === 'day' ? 'daySendLack' : 'totalSendLack'), 403);
		if (!isAdmin) {
			if (role.sendType === 'ban') throw new BizError(t('bannedSend'), 403);
			if (role.sendType === 'internal' && !allInternal) throw new BizError(t('onlyInternalSend'), 403);
			if (!roleService.hasAvailDomainPerm(role.availDomain, sender.email)) throw new BizError(t('noDomainPermSend'), 403);
			if (!request && quota && Number(userRow.sendCount) + addresses.length > quota) throw quotaError();
		}
		const provider = request?.state || (allInternal ? 'done' : c.env.email ? 'cloudflare' : 'resend');
		const token = resendTokens?.[emailUtils.getDomain(sender.email)];
		if ((provider === 'cloudflare' && !c.env.email) || (provider === 'resend' && !token)) throw new BizError(t('noSendProvider'), 422);

		let inReplyTo = '';
		if (sendType === 'reply') {
			const original = await this.selectById(c, emailId);
			if (!original || original.userId !== userId) throw new BizError(t('notExistEmailReply'), 422);
			inReplyTo = original.messageId || '';
		}

		const { imageDataList, html } = await attService.toImageUrlHtml(c, content, userId, remainingBytes);
		if (imageDataList.length > 10) throw new BizError(t('imageAttLimit'), 422);
		const inlineBytes = imageDataList.reduce((sum, image) => sum + image.size, 0);
		if (inlineBytes > remainingBytes) throw new BizError(t('sendAttachmentSize'), 422);
		if (new TextEncoder().encode(html + text).length > 1024 * 1024) throw new BizError(t('sendBodySize'), 422);
		const fromName = name || emailUtils.getName(sender.email);

		if (!request) {
			const delivery = provider === 'done'
				? await this.HandleOnSiteEmail(c, addresses, sender.email, noRecipient)
				: { recipients: [], status: emailConst.status.PENDING_SEND, message: '' };
			const files = await stageFiles(c, imageDataList, attachments);
			const addressJson = list => JSON.stringify(list.map(address => ({ address, name: '' })));
			const owner = crypto.randomUUID();
			try {
				await stageRequest(db, { userId, key, hash, owner, state: provider, files, delivery: delivery.recipients,
					quantity: addresses.length, quota, charge, sender: {
						sendEmail: sender.email, name: fromName, subject, text, content: this.imgReplace(html, imageDataList, r2Domain),
						accountId, recipient: addressJson(receiveEmail), cc: addressJson(cc), bcc: addressJson(bcc),
						inReplyTo, messageId: '<' + owner + '@' + emailUtils.getDomain(sender.email) + '>',
						status: delivery.status, message: delivery.message
					} });
			} catch (error) {
				request = await lookupRequest(db, userId, key);
				if (!request) {
					if (quota && String(error.cause?.message || error.message).includes('send_request.owner')) throw quotaError();
					throw error;
				}
			}
			request ||= await lookupRequest(db, userId, key);
			checkRequest();
			if (request.state === 'done') {
				if (request.owner === owner) await this.recordSendCount(c, addresses.length);
				return readResult();
			}
		}

		// Prepare all attachment encodings before claiming the single provider call.
		const useCloudflare = request.state === 'cloudflare';
		const form = { name: fromName, accountEmail: sender.email, receiveEmail, cc, bcc, subject, text, html,
			attachments: [...imageDataList, ...attachments], sendType, messageId: inReplyTo, requestKey: request.owner };
		const prepared = useCloudflare ? await this.toCloudflareAttachments(form.attachments) : await this.toResendAttachments(form.attachments);
		const claim = await db.prepare("UPDATE send_request SET state='dispatching' WHERE user_id=? AND request_key=? AND state=?")
			.bind(userId, key, request.state).run();
		if (!claim.meta.changes) {
			request = await lookupRequest(db, userId, key);
			checkRequest();
			if (request.state === 'done') return readResult();
			throw new BizError(t('sendUnconfirmed'), 409);
		}
		let result;
		try {
			result = useCloudflare ? await this.sendByCloudflareEmail(c, form, prepared) : await this.sendByResend(token, form, prepared);
		} catch {
			throw new BizError(t('sendUnconfirmed'), 409);
		}
		if (result.error) {
			const status = result.error.statusCode;
			if (status >= 400 && status < 500 && ![408, 409].includes(status)) {
				await finishRequest(db, request, 'rejected', emailConst.status.FAILED, null,
					JSON.stringify({ message: result.error.message }), charge ? addresses.length : 0);
				throw new BizError(result.error.message, 422);
			}
			throw new BizError(t('sendUnconfirmed'), 409);
		}
		await finishRequest(db, request, 'done', useCloudflare ? emailConst.status.DELIVERED : emailConst.status.SENT, result.data?.id || null);
		await this.recordSendCount(c, addresses.length);
		return readResult();
	},

	async recordSendCount(c, quantity) {
		// Aggregate statistics are best effort after durable delivery.
		try {
			const key = kvConst.SEND_DAY_COUNT + dayjs().format('YYYY-MM-DD');
			const total = Number(await c.env.kv.get(key)) || 0;
			await c.env.kv.put(key, String(total + quantity), { expirationTtl: 86400 });
		} catch (err) {
			console.warn('Unable to record daily mail count', err.message);
		}
	},

	async sendByCloudflareEmail(c, params, attachments) {
		const sendForm = {
			from: { email: params.accountEmail, name: params.name },
			to: params.receiveEmail,
			...(params.cc.length ? { cc: params.cc } : {}),
			...(params.bcc.length ? { bcc: params.bcc } : {}),
			subject: params.subject
		};

		if (params.text || !params.html) {
			sendForm.text = params.text || ' ';
		}

		if (params.html) {
			sendForm.html = params.html;
		}

		if (attachments.length > 0) {
			sendForm.attachments = attachments;
		}

		if (params.sendType === 'reply' && params.messageId) {
			sendForm.headers = {
				'in-reply-to': params.messageId,
				'references': params.messageId
			};
		}

		const result = await c.env.email.send(sendForm);

		return {
			data: {
				id: result.messageId
			}
		};
	},

	async sendByResend(resendToken, params, attachments) {
		const resend = new Resend(resendToken);

		const sendForm = {
			from: `${params.name} <${params.accountEmail}>`,
			to: params.receiveEmail,
			...(params.cc.length ? { cc: params.cc } : {}),
			...(params.bcc.length ? { bcc: params.bcc } : {}),
			subject: params.subject,
			text: params.text || (params.html ? undefined : ' '),
			html: params.html,
			attachments
		};

		if (params.sendType === 'reply' && params.messageId) {
			sendForm.headers = {
				'in-reply-to': params.messageId,
				'references': params.messageId
			};
		}

		return await resend.emails.send(sendForm, { idempotencyKey: params.requestKey });
	},

	async toCloudflareAttachments(attachments) {
		const result = [];

		for (const attachment of attachments) {
			const content = await this.toAttachmentArrayBuffer(attachment);
			if (content == null) continue;

			const item = {
				content,
				filename: attachment.filename,
				type: attachment.mimeType || attachment.contentType || attachment.type || 'application/octet-stream',
				disposition: attachment.contentId ? 'inline' : 'attachment'
			};

			if (attachment.contentId) {
				item.contentId = attachment.contentId.replace(/^<|>$/g, '');
			}

			result.push(item);
		}

		return result;
	},

	async toResendAttachments(attachments = []) {
		const result = [];

		for (const attachment of attachments) {
			const content = await this.toAttachmentBase64(attachment);
			if (content == null) continue;

			result.push({
				filename: attachment.filename,
				...(attachment.contentId ? { contentId: attachment.contentId } : {}),
				content,
				contentType: attachment.contentType || attachment.mimeType || attachment.type || 'application/octet-stream'
			});
		}

		return result;
	},

	async toAttachmentBase64(attachment) {
		let content = attachment.content;

		if (content == null) {
			return null;
		}

		if (typeof content === 'string') {
			if (content.startsWith('data:')) {
				content = content.split(',')[1] || content;
			}
			return content.replace(/\s+/g, '');
		}

		const arrayBuffer = await this.toAttachmentArrayBuffer(attachment);
		if (!arrayBuffer) {
			return null;
		}

		const bytes = new Uint8Array(arrayBuffer);
		let binary = '';

		for (let i = 0; i < bytes.length; i += 0x8000) {
			binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
		}

		return btoa(binary);
	},

	async toAttachmentArrayBuffer(attachment) {
		let content = attachment.content;

		if (content == null) {
			return null;
		}

		if (content instanceof ArrayBuffer) {
			return content;
		}

		if (content instanceof Uint8Array) {
			return content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength);
		}

		if (typeof content === 'string') {
			if (content.startsWith('data:')) {
				content = content.split(',')[1] || content;
			}
			return fileUtils.base64ToUint8Array(content.replace(/\s+/g, '')).buffer;
		}

		return content;
	},

	async HandleOnSiteEmail(c, addresses, sender, noRecipient) {
		const accounts = await orm(c).select().from(account).where(and(eq(account.isDel, isDel.NORMAL), inArray(sql`${account.email} COLLATE NOCASE`, addresses))).all();
		const roles = accounts.length ? await roleService.selectByUserIds(c, accounts.map(row => row.userId)) : [];
		const recipients = [];
		let bounce = '';
		for (const address of addresses) {
			const mailbox = accounts.find(row => row.email.toLowerCase() === address);
			const role = mailbox && roles.find(row => row.userId === mailbox.userId);
			let reason = '';
			if (!mailbox && noRecipient === settingConst.noRecipient.CLOSE) reason = `Recipient not found: <${address}>`;
			else if (mailbox && address !== c.env.admin) {
				if (!role || !roleService.hasAvailDomainPerm(role.availDomain, address)) reason = `The recipient <${address}> is not authorized to use this domain.`;
				else if (roleService.isBanEmail(role.banEmail, sender)) reason = `The recipient <${address}> is disabled from receiving emails.`;
			}
			if (reason) {
				bounce ||= reason;
				continue;
			}
			recipients.push({ userId: mailbox?.userId || 0, accountId: mailbox?.accountId || 0, address,
				name: emailUtils.getName(address), status: mailbox ? emailConst.status.RECEIVE : emailConst.status.NOONE });
		}
		return { recipients, status: bounce ? emailConst.status.BOUNCED : emailConst.status.DELIVERED,
			message: bounce ? JSON.stringify({ message: bounce }) : '' };
	},

	imgReplace(content, cidAttList, r2domain) {

		if (!content) {
			return ''
		}

		const { document } = parseHTML(content);

		const images = Array.from(document.querySelectorAll('img'));

		const useAtts = []

		r2domain = domainUtils.toOssDomain(r2domain)

		for (const img of images) {

			const src = img.getAttribute('src');
			if (src && src.startsWith('cid:') && cidAttList) {

				const cid = src.replace(/^cid:/, '');
				const attCidIndex = cidAttList.findIndex(cidAtt => cidAtt.contentId.replace(/^<|>$/g, '') === cid);

				if (attCidIndex > -1) {
					const cidAtt = cidAttList[attCidIndex];
					img.setAttribute('src', '{{domain}}' + cidAtt.key);
					useAtts.push(cidAtt)
				}

			}

			if (src && src.startsWith(r2domain + '/')) {
				img.setAttribute('src', src.replace(r2domain + '/', '{{domain}}'));
			}

		}

		useAtts.forEach(att => {
			att.type = attConst.type.EMBED
		})

		return document.toString();
	},

	selectById(c, emailId) {
		return orm(c).select().from(email).where(
			and(eq(email.emailId, emailId),
				eq(email.isDel, isDel.NORMAL)))
			.get();
	},

	async latest(c, params, userId) {
		let { emailId, accountId, allReceive } = params;
		allReceive = Number(allReceive);

		if (isNaN(allReceive)) {
			let accountRow = await accountService.selectById(c, accountId);
			allReceive = accountRow.allReceive;
		}

		let list = await orm(c).select(params.preview === '1' ? previewColumns : listColumns).from(email)
			.leftJoin(
				account,
				eq(account.accountId, email.accountId)
			)
			.where(
				and(
					gt(email.emailId, emailId),
					eq(email.userId, userId),
					eq(email.isDel, isDel.NORMAL),
					eq(account.isDel, isDel.NORMAL),
					allReceive ? eq(1,1) : eq(email.accountId, accountId),
					eq(email.type, emailConst.type.RECEIVE)
				))
			.orderBy(desc(email.emailId))
			.limit(20);


		return list;
	},

	async physicsDelete(c, params) {
		let { emailIds } = params;
		emailIds = emailIds.split(',').map(Number);
		await attService.removeByEmailIds(c, emailIds);
		await starService.removeByEmailIds(c, emailIds);
		await orm(c).delete(email).where(inArray(email.emailId, emailIds)).run();
	},

	async physicsDeleteUserIds(c, userIds) {
		await attService.removeByUserIds(c, userIds);
		await starService.removeByUserIds(c, userIds);
		await orm(c).delete(email).where(inArray(email.userId, userIds)).run();
	},

	updateEmailStatus(c, params) {
		const { status, resendEmailId, message } = params;
		return orm(c).update(email).set({
			status: status,
			message: message
		}).where(eq(email.resendEmailId, resendEmailId)).returning().get();
	},

	async selectUserEmailCountList(c, userIds, type, del = isDel.NORMAL) {
		const result = await orm(c)
			.select({
				userId: email.userId,
				count: count(email.emailId)
			})
			.from(email)
			.where(and(
				inArray(email.userId, userIds),
				eq(email.type, type),
				eq(email.isDel, del),
				ne(email.status, emailConst.status.SAVING),
			))
			.groupBy(email.userId);
		return result;
	},

	async allList(c, params) {

		let { name, subject, accountEmail, userEmail, type, timeSort } = params;

		timeSort = Number(timeSort);

		const { emailId: eid, size } = normalizeEmailQuery(params.emailId, params.size, timeSort);

		const conditions = [];

		if (type === 'send') {
			conditions.push(eq(email.type, emailConst.type.SEND));
		}

		if (type === 'receive') {
			conditions.push(eq(email.type, emailConst.type.RECEIVE));
		}

		if (type === 'delete') {
			conditions.push(eq(email.isDel, isDel.DELETE));
		}

		if (type === 'noone') {
			conditions.push(eq(email.status, emailConst.status.NOONE));
		}

		if (userEmail) {
			conditions.push(sql`${user.email} COLLATE NOCASE LIKE ${'%'+ userEmail + '%'}`);
		}

		if (accountEmail) {
			conditions.push(
				or(
					sql`${email.toEmail} COLLATE NOCASE LIKE ${'%'+ accountEmail + '%'}`,
					sql`${email.sendEmail} COLLATE NOCASE LIKE ${'%'+ accountEmail + '%'}`,
				)
			)
		}

		if (name) {
			conditions.push(sql`${email.name} COLLATE NOCASE LIKE ${'%'+ name + '%'}`);
		}

		if (subject) {
			conditions.push(sql`${email.subject} COLLATE NOCASE LIKE ${'%'+ subject + '%'}`);
		}

		conditions.push(ne(email.status, emailConst.status.SAVING));

		const countConditions = [...conditions];

		if (timeSort) {
			conditions.unshift(gt(email.emailId, eid));
		} else {
			conditions.unshift(lt(email.emailId, eid));
		}

		const query = orm(c).select({ ...(params.preview === '1' ? previewColumns : listColumns), userEmail: user.email, accountEmail: account.email })
			.from(email)
			.leftJoin(user, eq(email.userId, user.userId))
			.leftJoin(account, eq(account.accountId, email.accountId))
			.where(and(...conditions));

		const queryCount = orm(c).select({ total: count() })
			.from(email)
			.leftJoin(user, eq(email.userId, user.userId))
			.where(and(...countConditions));

		if (timeSort) {
			query.orderBy(asc(email.emailId));
		} else {
			query.orderBy(desc(email.emailId));
		}

		const listQuery = query.limit(size).all();
		if (params.includeMeta === '0') return { list: await listQuery };
		const totalQuery = queryCount.get();
		const latestEmailQuery = orm(c).select(cursorColumns).from(email)
			.where(and(
				eq(email.type, emailConst.type.RECEIVE),
				ne(email.status, emailConst.status.SAVING)
			))
			.orderBy(desc(email.emailId)).limit(1).get();

		let [list, totalRow, latestEmail] = await Promise.all([listQuery, totalQuery, latestEmailQuery]);


		if (!latestEmail) {
			latestEmail = {
				emailId: 0,
				accountId: 0,
				userId: 0,
			}
		}

		return { list: list, total: totalRow.total, latestEmail };
	},

	async allEmailLatest(c, params) {

		const { emailId } = params;

		let list = await orm(c).select({...(params.preview === '1' ? previewColumns : listColumns), userEmail: user.email, accountEmail: account.email}).from(email)
			.leftJoin(user, eq(email.userId, user.userId))
			.leftJoin(account, eq(account.accountId, email.accountId))
			.where(
				and(
					gt(email.emailId, emailId),
					eq(email.type, emailConst.type.RECEIVE),
					ne(email.status, emailConst.status.SAVING)
				))
			.orderBy(desc(email.emailId))
			.limit(20);


		return list;
	},

	async emailAddAtt(c, list) {

		const emailIds = list.map(item => item.emailId);

		if (emailIds.length > 0) {

			const attList = await attService.selectByEmailIds(c, emailIds);

			list.forEach(emailRow => {
				const atts = attList.filter(attRow => attRow.emailId === emailRow.emailId);
				emailRow.attList = atts;
			});
		}
	},

	async restoreByUserId(c, userId) {
		await orm(c).update(email).set({ isDel: isDel.NORMAL }).where(eq(email.userId, userId)).run();
	},

	async completeReceive(c, status, emailId) {
		return await orm(c).update(email).set({
			isDel: isDel.NORMAL,
			status: status
		}).where(eq(email.emailId, emailId)).returning().get();
	},

	async completeReceiveAll(c) {
		await c.env.db.prepare(`UPDATE email as e SET status = ${emailConst.status.RECEIVE} WHERE status = ${emailConst.status.SAVING} AND EXISTS (SELECT 1 FROM account WHERE account_id = e.account_id)`).run();
		await c.env.db.prepare(`UPDATE email as e SET status = ${emailConst.status.NOONE} WHERE status = ${emailConst.status.SAVING} AND NOT EXISTS (SELECT 1 FROM account WHERE account_id = e.account_id)`).run();
	},

	async batchDelete(c, params) {
		let { sendName, sendEmail, toEmail, subject, startTime, endTime, type  } = params

		let right = type === 'left' || type === 'include'
		let left = type === 'include'

		const conditions = []

		if (sendName) {
			conditions.push(like(email.name,`${left ? '%' : ''}${sendName}${right ? '%' : ''}`))
		}

		if (subject) {
			conditions.push(like(email.subject,`${left ? '%' : ''}${subject}${right ? '%' : ''}`))
		}

		if (sendEmail) {
			conditions.push(like(email.sendEmail,`${left ? '%' : ''}${sendEmail}${right ? '%' : ''}`))
		}

		if (toEmail) {
			conditions.push(like(email.toEmail,`${left ? '%' : ''}${toEmail}${right ? '%' : ''}`))
		}

		if (startTime && endTime) {
			conditions.push(gte(email.createTime,`${startTime}`))
			conditions.push(lte(email.createTime,`${endTime}`))
		}

		if (conditions.length === 0) {
			return;
		}

		const emailIdsRow = await orm(c).select({emailId: email.emailId}).from(email).where(conditions.length > 1 ? and(...conditions) : conditions[0]).all();

		const emailIds = emailIdsRow.map(row => row.emailId);

		if (emailIds.length === 0){
			return;
		}

		await attService.removeByEmailIds(c, emailIds);

		await orm(c).delete(email).where(conditions.length > 1 ? and(...conditions) : conditions[0]).run();
	},

	async physicsDeleteByAccountId(c, accountId) {
		await attService.removeByAccountId(c, accountId);
		await starService.removeByAccountId(c, accountId);
		await orm(c).delete(email).where(eq(email.accountId, accountId)).run();
	},

	async restore(c, params, userId) {
		const { emailIds } = params;
		const emailIdList = emailIds.split(',').map(Number);
		await orm(c).update(email).set({ isDel: isDel.NORMAL }).where(
			and(
				eq(email.userId, userId),
				inArray(email.emailId, emailIdList)))
			.run();
	},

	async permanentDelete(c, params, userId) {
		const { emailIds } = params;
		const emailIdList = emailIds.split(',').map(Number);

		// 必须先把 emailIds 收窄到当前用户名下，再做附件/星标清理。
		// 否则只要传别人的 emailId，就能删掉对方的附件行（连带 R2 对象）与星标，
		// 而 email 行因下面按 userId 过滤反而删不掉 —— 变成跨用户的数据破坏。
		const ownRows = await orm(c).select({ emailId: email.emailId }).from(email).where(
			and(
				eq(email.userId, userId),
				inArray(email.emailId, emailIdList)))
			.all();

		const ownIds = ownRows.map(row => row.emailId);

		if (ownIds.length === 0) {
			return;
		}

		await attService.removeByEmailIds(c, ownIds);
		await starService.removeByEmailIds(c, ownIds);
		await orm(c).delete(email).where(inArray(email.emailId, ownIds)).run();
	},

	async read(c, params, userId) {
		const { emailIds, targetUnread } = params;
		const unreadVal = targetUnread !== undefined ? targetUnread : emailConst.unread.READ;
		await orm(c).update(email).set({ unread: unreadVal }).where(and(eq(email.userId, userId), inArray(email.emailId, emailIds)));
	}
};

export default emailService;
