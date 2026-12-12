import BizError from '../error/biz-error.js';
import { t } from '../i18n/i18n.js';
import { attConst, emailConst } from '../const/entity-const.js';
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS } from '../const/send-limits.js';
import constant from '../const/constant.js';
import fileUtils from '../utils/file-utils.js';
import verifyUtils from '../utils/verify-utils.js';
import r2Service from './r2-service.js';

const badInput = key => new BizError(t(key), 422);

export function normalizeRecipients(params) {
	const seen = new Set();
	const groups = {};
	for (const field of ['receiveEmail', 'cc', 'bcc']) {
		const entries = params[field] ?? [];
		if (!Array.isArray(entries)) throw badInput('notEmail');
		groups[field] = [];
		for (const value of entries) {
			const address = typeof value === 'string' && value.trim().toLowerCase();
			if (!address || address.length > 254 || !verifyUtils.isEmail(address)) throw badInput('notEmail');
			if (!seen.has(address)) groups[field].push(address);
			seen.add(address);
		}
	}
	if (!seen.size || seen.size > 50) throw badInput('sendRecipientLimit');
	return { ...groups, addresses: [...seen] };
}

export function normalizeFiles(files = []) {
	if (!Array.isArray(files) || files.length > MAX_ATTACHMENTS) throw badInput('attLimit');
	let size = 0;
	const attachments = files.map(file => {
		if (typeof file?.filename !== 'string' || !file.filename.trim() || file.filename.length > 255 ||
			/[\x00-\x1f\x7f]/.test(file.filename) || typeof file.content !== 'string') throw badInput('sendInvalidFile');
		const content = file.content.replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '');
		if (content.length % 4 || /[^a-zA-Z0-9+/]/.test(content.replace(/={1,2}$/, ''))) throw badInput('sendInvalidFile');
		const bytes = content.length / 4 * 3 - (content.endsWith('==') ? 2 : Number(content.endsWith('=')));
		size += bytes;
		if (size > MAX_ATTACHMENT_BYTES) throw badInput('sendAttachmentSize');
		const mimeType = file.contentType || file.mimeType || file.type || 'application/octet-stream';
		if (typeof mimeType !== 'string' || /[\r\n]/.test(mimeType) || mimeType.length > 255) throw badInput('sendInvalidFile');
		return { filename: file.filename, mimeType, content, size: bytes };
	});
	return { attachments, remainingBytes: MAX_ATTACHMENT_BYTES - size };
}

export async function fingerprint(fields, attachments) {
	// Hash individual parts to avoid constructing a second JSON copy of a large attachment.
	const digest = value => fileUtils.getBuffHash(new TextEncoder().encode(value));
	const content = await digest(fields.content);
	const files = [];
	for (const file of attachments) files.push([file.filename, file.mimeType, await digest(file.content)]);
	return digest(JSON.stringify({ ...fields, content, files }));
}

export async function stageFiles(c, inline, attachments) {
	const rows = [];
	for (const file of [...inline, ...attachments]) {
		const embedded = Boolean(file.contentId);
		const bytes = embedded ? file.buff : fileUtils.base64ToUint8Array(file.content);
		const ext = fileUtils.getExtFileName(file.filename).match(/^\.[a-z0-9]{1,16}$/i)?.[0] || '';
		const key = file.key || constant.ATTACHMENT_PREFIX + await fileUtils.getBuffHash(bytes) + ext;
		const disposition = embedded ? 'inline' : 'attachment';
		if (bytes) {
			await r2Service.putObj(c, key, bytes, {
				contentType: file.mimeType,
				contentDisposition: disposition + "; filename*=UTF-8''" + encodeURIComponent(file.filename)
			});
		}
		rows.push({ key, filename: file.filename, size: file.size, mimeType: file.mimeType, disposition,
			type: embedded ? attConst.type.EMBED : attConst.type.ATT, contentId: embedded ? '<' + file.contentId + '>' : null });
	}
	return rows;
}

export function lookupRequest(db, userId, key) {
	return db.prepare('SELECT * FROM send_request WHERE user_id=? AND request_key=?').bind(userId, key).first();
}

// Each statement in the batch either commits with the reservation or rolls back with it.
// A unique-key collision rolls back the losing batch before any provider can be called.
export async function stageRequest(db, context) {
	const { userId, key, hash, owner, sender, files, delivery, quantity, quota, charge, state } = context;
	const args = [userId, key];
	const dbStmt = (query, ...values) => db.prepare(query).bind(...values);
	const senderId = '(SELECT email_id FROM send_request WHERE user_id=? AND request_key=?)';
	const statements = [
		dbStmt(`INSERT INTO send_request (user_id, request_key, payload_hash, owner, state)
			VALUES (?, ?, ?, CASE WHEN ? IS NULL OR
				(SELECT send_count + ? FROM user WHERE user_id=?) <= ? THEN ? END, ?)`,
			...args, hash, quota, quantity, userId, quota, owner, state),
		dbStmt(`INSERT INTO email
			(send_email, name, account_id, user_id, subject, text, content, recipient, cc, bcc,
			 in_reply_to, relation, message_id, type, status, message)
			VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			sender.sendEmail, sender.name, sender.accountId, userId, sender.subject, sender.text, sender.content,
			sender.recipient, sender.cc, sender.bcc, sender.inReplyTo, sender.inReplyTo, sender.messageId,
			emailConst.type.SEND, sender.status, sender.message),
		dbStmt('UPDATE send_request SET email_id=last_insert_rowid() WHERE user_id=? AND request_key=?', ...args)
	];
	for (const f of files) {
		statements.push(dbStmt(`INSERT INTO attachments
			(email_id, user_id, account_id, key, filename, size, mime_type, disposition, type, content_id)
			VALUES (${senderId},?,?,?,?,?,?,?,?,?)`,
			...args, userId, sender.accountId, f.key, f.filename, f.size, f.mimeType, f.disposition, f.type, f.contentId));
	}
	for (const target of delivery) {
		statements.push(dbStmt(`INSERT INTO email (send_email, name, subject, text, content, recipient, cc,
			in_reply_to, relation, message_id, account_id, user_id, status, type, to_email, to_name)
			SELECT send_email, name, subject, text, content, recipient, cc,
				in_reply_to, relation, message_id, ?,?,?,?,?,? FROM email WHERE email_id=${senderId}`,
			target.accountId, target.userId, target.status, emailConst.type.RECEIVE, target.address, target.name, ...args));
		if (files.length) {
			statements.push(dbStmt(`INSERT INTO attachments
				(email_id, user_id, account_id, key, filename, size, mime_type, disposition, type, content_id)
				SELECT (SELECT last_insert_rowid()), ?, ?, key, filename, size, mime_type, disposition, type, content_id
				FROM attachments WHERE email_id=${senderId}`, target.userId, target.accountId, ...args));
		}
	}
	if (charge) statements.push(dbStmt('UPDATE user SET send_count=send_count+? WHERE user_id=?', quantity, userId));
	await db.batch(statements);
}

export async function finishRequest(db, request, state, status, providerId = null, message = null, refund = 0) {
	const args = [request.user_id, request.request_key];
	// The state predicate also makes a retry after a lost database response safe.
	const statements = [db.prepare(`UPDATE email SET status=?, resend_email_id=?, message=? WHERE email_id=?
		AND EXISTS (SELECT 1 FROM send_request WHERE user_id=? AND request_key=? AND state='dispatching')`)
		.bind(status, providerId, message, request.email_id, ...args)];
	if (refund) statements.push(db.prepare(`UPDATE user SET send_count=max(0,send_count-?) WHERE user_id=?
		AND EXISTS (SELECT 1 FROM send_request WHERE user_id=? AND request_key=? AND state='dispatching')`)
		.bind(refund, request.user_id, ...args));
	statements.push(db.prepare("UPDATE send_request SET state=? WHERE user_id=? AND request_key=? AND state='dispatching'").bind(state, ...args));
	try {
		await db.batch(statements);
	} catch {
		await db.batch(statements);
	}
}
