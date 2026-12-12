import app from '../hono.js';
import emailService from '../service/email-service.js';
import orm from '../entity/orm.js';
import email from '../entity/email.js';
import { eq } from 'drizzle-orm';
import attService from '../service/att-service.js';
import result from '../model/result.js';

app.get('/api/allEmail/list', async (c) => {
	const data = await emailService.allList(c, c.req.query());
	return c.json(result.ok(data));
})

app.delete('/api/allEmail/delete', async (c) => {
	const list = await emailService.physicsDelete(c, c.req.query());
	return c.json(result.ok(list));
})

app.delete('/api/allEmail/batchDelete', async (c) => {
	await emailService.batchDelete(c, c.req.query());
	return c.json(result.ok());
})

app.get('/api/allEmail/latest', async (c) => {
	const list = await emailService.allEmailLatest(c, c.req.query());
	return c.json(result.ok(list));
})

app.get('/api/allEmail/detail', async (c) => {
	const emailId = Number(c.req.query('emailId'));
	const row = await orm(c).select().from(email).where(eq(email.emailId, emailId)).get();
	if (row) row.attList = await attService.selectAllByEmailId(c, emailId);
	return c.json(result.ok(row || null));
});
