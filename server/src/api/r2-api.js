import r2Service from '../service/r2-service.js';
import attService from '../service/att-service.js';
import constant from '../const/constant.js';
import userContext from '../security/user-context.js';
import app from '../hono.js';

app.get('/api/oss/*', async (c) => {
	const key = c.req.path.slice('/api/oss/'.length);
	if (!key.startsWith(constant.BACKGROUND_PREFIX)) return c.notFound();
	return await r2Service.getObj(c, key) || c.notFound();
});

async function attachmentResponse(c, ownerId) {
	const emailId = Number(c.req.query('emailId'));
	const attId = Number(c.req.query('attId'));
	if (!Number.isSafeInteger(emailId) || emailId <= 0 || !Number.isSafeInteger(attId) || attId <= 0) return c.notFound();

	const row = await attService.findForMessage(c, emailId, attId, ownerId);
	if (!row || !row.key.startsWith(constant.ATTACHMENT_PREFIX)) return c.notFound();
	const object = await r2Service.getObj(c, row.key);
	if (!object) return c.notFound();

	const headers = new Headers(object.headers);
	const mime = row.mimeType || object.headers.get('Content-Type');
	const safeMime = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(mime) ? mime : 'application/octet-stream';
	headers.set('Content-Type', safeMime);
	headers.set('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(row.filename || 'attachment').replace(/['()*]/g, ch => '%' + ch.charCodeAt(0).toString(16)));
	headers.set('Cache-Control', 'private, no-store');
	headers.set('X-Content-Type-Options', 'nosniff');
	headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
	headers.set('X-Smail-Attachment', '1');
	headers.set('Access-Control-Expose-Headers', 'X-Smail-Attachment');
	return new Response(object.body, { headers });
}

app.get('/api/email/attachment', c => attachmentResponse(c, userContext.getUserId(c)));
// This route requires all-email:query in the same middleware as the admin list.
app.get('/api/allEmail/attachment', c => attachmentResponse(c, null));
