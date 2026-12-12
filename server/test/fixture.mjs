import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';

export async function localEnv(t) {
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
  return { ...proxy.env, admin: 'admin@example.org', domain: ['example.org'] };
}
