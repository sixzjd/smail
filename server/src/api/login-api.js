import { passwordLogin, guardRegistration } from '../service/auth-guard.js';
import app from '../hono.js';
import loginService from '../service/login-service.js';
import result from '../model/result.js';
import userContext from '../security/user-context.js';

app.post('/api/login', async (c) => {
	const params = await c.req.json();
	const token = await passwordLogin(c, params, false, () => loginService.login(c, params));
	return c.json(result.ok({ token: token }));
});

app.post('/api/register', async (c) => {
	await guardRegistration(c);
	const jwt = await loginService.register(c, await c.req.json());
	return c.json(result.ok(jwt));
});

app.delete('/api/logout', async (c) => {
	await loginService.logout(c, userContext.getUserId(c));
	return c.json(result.ok());
});

