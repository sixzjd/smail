import assert from 'node:assert/strict';
import test from 'node:test';
import { localEnv } from './fixture.mjs';
import { migrateSchema } from '../scripts/schema.mjs';
import { guardRegistration, passwordLogin } from '../src/service/auth-guard.js';
import turnstile from '../src/service/turnstile-service.js';
import login from '../src/service/login-service.js';
import BizError from '../src/error/biz-error.js';

test('registration, sign-in limits and Turnstile', async t => {
  const env = await localEnv(t);
  await migrateSchema(env.db);
  const setting = { loginVerify: 1, register: 0, registerVerify: 0, secretKey: 'test', siteKey: 'test' };
  const c = { env, get: () => setting, req: { url: 'https://mail.example.org/api/login', header: () => '192.0.2.1' } };
  let attempts = 0;
  const params = { email: 'user@example.org', password: 'test' };
  const deny = async () => { attempts++; throw new BizError('invalid'); };
  const accept = async () => 'accepted';
  const signIn = (authenticate = deny, extra = {}, client = false) =>
    passwordLogin(c, { ...params, ...extra }, client, authenticate);
  await assert.rejects(login.register(c, params), { code: 428 });
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => signIn()));
  assert.equal(results.filter(r => r.reason?.code === 429).length, 2);
  assert.equal(attempts, 10);
  await assert.rejects(signIn(accept), { code: 429 });
  await env.db.prepare('UPDATE auth_window SET expires=0').run();
  assert.equal(await signIn(accept), 'accepted');

  setting.loginVerify = 0;
  await assert.rejects(signIn(), { code: 422 });
  await assert.rejects(signIn(), { code: 422 });
  await assert.rejects(signIn(), { code: 428 });
  await assert.rejects(signIn(accept), { code: 428 });
  assert.equal(await signIn(accept, {}, true), 'accepted');
  const proof = { token: 'test' };
  const response = { success: true, action: 'register', hostname: 'mail.example.org' };
  const originalFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, opts) => {
    if (String(url) !== 'https://challenges.cloudflare.com/turnstile/v0/siteverify') return originalFetch(url, opts);
    return Promise.resolve(Response.json(response));
  });
  await turnstile.verify(c, proof.token, 'register');
  await assert.rejects(signIn(accept, proof), { code: 428 });
  response.action = 'login';
  response.hostname = 'other.example.org';
  await assert.rejects(signIn(accept, proof), { code: 428 });
  response.hostname = 'mail.example.org';
  response.success = false;
  await assert.rejects(signIn(accept, proof), { code: 428 });
  response.success = true;
  assert.equal(await signIn(accept, proof), 'accepted');
  assert.equal(await signIn(accept), 'accepted');

  for (let i = 0; i < 10; i++) await guardRegistration(c);
  await assert.rejects(guardRegistration(c), { code: 429 });
  for (let i = 0; i < 10; i++) await assert.rejects(signIn(deny, {}, true), { code: 422 });
  await assert.rejects(signIn(accept, {}, true), { code: 429 });
  assert.equal(await signIn(accept, { email: 'other@example.org' }, true), 'accepted');
});
