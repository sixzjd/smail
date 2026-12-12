import BizError from '../error/biz-error.js';
import settingService from './setting-service.js';
import { t } from '../i18n/i18n.js';

const turnstileService = {
	async verify(c, token, action) {
		if (!token) throw new BizError(t('emptyBotToken'), 428);
		if (typeof token !== 'string' || token.length > 2048) throw new BizError(t('botVerifyFail'), 428);
		const { secretKey, siteKey } = await settingService.query(c);
		if (!secretKey || !siteKey) throw new BizError(t('verifyUnavailable'), 503);
		const body = new URLSearchParams({ secret: secretKey, response: token });
		const ip = c.req.header('CF-Connecting-IP');
		if (ip) body.set('remoteip', ip);
		let result;
		try {
			const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
				method: 'POST', body, signal: AbortSignal.timeout(7000)
			});
			if (!res.ok) throw new Error('Siteverify unavailable');
			result = await res.json();
		} catch {
			throw new BizError(t('verifyUnavailable'), 503);
		}
		if (result?.success !== true || result.action !== action || result.hostname !== new URL(c.req.url).hostname) {
			throw new BizError(t('botVerifyFail'), 428);
		}
	}
};

export default turnstileService;
