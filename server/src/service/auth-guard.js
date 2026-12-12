import BizError from '../error/biz-error.js';
import { t } from '../i18n/i18n.js';
import fileUtils from '../utils/file-utils.js';
import settingService from './setting-service.js';
import turnstileService from './turnstile-service.js';

const challengeAfter = 3;
const maxAttempts = 10;

// Count attempts atomically so simultaneous requests cannot all use the last slot.
// Only retain a fingerprint. A bridge may represent many different mailboxes.
async function reserve(c, scope, identity, limit) {
	const ip = c.req.header('CF-Connecting-IP') || 'local';
	const key = await fileUtils.getBuffHash(new TextEncoder().encode(JSON.stringify([scope, ip, identity])));
	const row = await c.env.db.prepare(`INSERT INTO auth_window (bucket, attempts, expires)
		VALUES (?, 1, unixepoch()+600)
		ON CONFLICT(bucket) DO UPDATE SET
			attempts = CASE WHEN expires <= unixepoch() THEN 1 ELSE attempts+1 END,
			expires = CASE WHEN expires <= unixepoch() THEN unixepoch()+600 ELSE expires END
		WHERE expires <= unixepoch() OR attempts < ?
		RETURNING attempts, expires`).bind(key, limit).first();
	return { key, row };
}

export async function guardRegistration(c) {
	const { row } = await reserve(c, 'register', '', maxAttempts);
	if (!row) throw new BizError(t('authSlowDown'), 429);
}

export async function passwordLogin(c, params, client, authenticate) {
	const { email, password, token } = params || {};
	if (typeof email !== 'string' || !email.trim() || email.length > 254 ||
		typeof password !== 'string' || !password || password.length > 1024) {
		throw new BizError(t('authInvalid'), 422);
	}
	const managed = !client && (await settingService.query(c)).loginVerify === 0;
	const proof = managed && Boolean(token);
	if (proof) await turnstileService.verify(c, token, 'login');
	const needsProof = managed && !proof;
	const { key, row } = await reserve(c, client ? 'client' : 'login',
		client ? email.trim().toLowerCase() : '', needsProof ? challengeAfter : maxAttempts);
	if (!row) {
		if (needsProof) throw new BizError(t('emptyBotToken'), 428);
		throw new BizError(t('authSlowDown'), 429);
	}

	let data;
	try {
		data = await authenticate();
	} catch (err) {
		if (!(err instanceof BizError)) throw err;
		if (managed && row.attempts >= challengeAfter) throw new BizError(t('authChallenge'), 428);
		throw new BizError(t('authInvalid'), 422);
	}
	// Preserve attempts made concurrently after this one.
	await c.env.db.prepare('DELETE FROM auth_window WHERE bucket=? AND attempts=? AND expires=?')
		.bind(key, row.attempts, row.expires).run();
	return data;
}
