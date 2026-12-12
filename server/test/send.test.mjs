import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { getPlatformProxy } from 'wrangler';
import { migrateSchema } from '../scripts/schema.mjs';
import emailService from '../src/service/email-service.js';
import { emailConst } from '../src/const/entity-const.js';

test('send validation, retries and delivery status', async t => {
  // Never use the project's configured database, bucket or outbound mail binding.
  const dir = await mkdtemp(join(tmpdir(), 'smail-test-'));
  const configPath = join(dir, 'wrangler.json');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(configPath, JSON.stringify({
    name: 'smail-test', compatibility_date: '2025-12-01',
    d1_databases: [{ binding: 'db', database_name: 'test', database_id: randomUUID() }],
    kv_namespaces: [{ binding: 'kv', id: randomUUID() }],
    r2_buckets: [{ binding: 'r2', bucket_name: 'test' }]
  }));
  const proxy = await getPlatformProxy({ configPath, remoteBindings: false, persist: false });
  t.after(() => proxy.dispose());
  const env = { ...proxy.env, admin: 'admin@example.org', domain: ['example.org'] };
  const settings = new Map();
  const c = { env, get: key => settings.get(key), set: (key, value) => settings.set(key, value) };
  const db = env.db;
  await migrateSchema(db);
  await db.prepare("INSERT INTO user (email,password,salt) VALUES (?,'test','test')").bind(env.admin).run();
  await db.prepare("INSERT INTO account (email,name,user_id) VALUES (?,'admin',1)").bind(env.admin).run();
  await migrateSchema(db);

  const file = { filename: 'file.txt', contentType: 'text/plain', content: 'cWE=' };
  const msg = { requestId: randomUUID(), accountId: 1, receiveEmail: ['to@example.net'],
    cc: ['to@example.net', 'cc@example.net'], subject: 'QA', text: 'Test', attachments: [file] };
  const calls = [];
  env.email = { send: async form => { calls.push(form); return { messageId: 'test' }; } };
  const send = message => emailService.send(c, message, 1);
  await assert.rejects(send({ ...msg, attachments: Array(11).fill(file) }), { code: 422 });
  const content = '<img src="data:image/png;base64,iVBORw0KGgo=">'.repeat(11);
  await assert.rejects(send({ ...msg, content }), { code: 422 });
  assert.equal(calls.length, 0);

  const results = await Promise.allSettled([send(msg), send(msg)]);
  if (results.every(result => result.status === 'rejected')) throw results[0].reason;
  for (const result of results) if (result.status === 'rejected') assert.equal(result.reason.code, 409);
  await send(msg);
  await assert.rejects(send({ ...msg, subject: 'changed' }), { code: 409 });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].to, ['to@example.net']);
  assert.deepEqual(calls[0].cc, ['cc@example.net']);

  env.email.send = async form => { calls.push(form); throw Error('response lost'); };
  const lost = { ...msg, requestId: randomUUID() };
  await assert.rejects(send(lost), { code: 409 });
  await assert.rejects(send(lost), { code: 409 });
  assert.equal(calls.length, 2);
  await emailService.completeReceiveAll(c);
  const pending = await db.prepare('SELECT status FROM email JOIN send_request USING(email_id) WHERE request_key=?')
    .bind(lost.requestId).first();
  assert.equal(pending.status, emailConst.status.PENDING_SEND);

  delete env.email;
  settings.get('setting').resendTokens = { 'example.org': 'test' };
  let body;
  const originalFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (!String(url).startsWith('https://api.resend.com/')) return originalFetch(url, opts);
    body = JSON.parse(opts.body);
    return Response.json({ id: 'test-resend' });
  });
  await send({ ...msg, requestId: randomUUID() });
  assert.deepEqual(body.cc, ['cc@example.net']);
  assert.equal(body.attachments[0].content, file.content);
});
