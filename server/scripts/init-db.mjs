// Administrative command. The Worker exposes no HTTP route for schema changes.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { getPlatformProxy, unstable_readConfig as readConfig } from 'wrangler';
import { migrateSchema } from './schema.mjs';
import cryptoUtils from '../src/utils/crypto-utils.js';

const { values } = parseArgs({ options: {
  local: { type: 'boolean', default: false },
  config: { type: 'string', default: 'wrangler.toml' },
} });
const config = readConfig({ config: resolve(values.config) });
const binding = config.d1_databases.find(item => item.binding === 'db');
const admin = config.vars.admin;
if (!binding?.database_id || typeof admin !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(admin)) {
  throw new Error('Configure the db D1 binding and vars.admin in the Wrangler configuration.');
}

const temp = await mkdtemp(join(tmpdir(), 'smail-migration-'));
let proxy;
try {
  // Expose only the target database to this CLI process. Production bindings
  // use Wrangler's authenticated remote session; local runs use Wrangler's dev state.
  const configPath = join(temp, 'wrangler.json');
  await writeFile(configPath, JSON.stringify({
    name: 'smail-migrations',
    compatibility_date: config.compatibility_date,
    ...config.account_id && { account_id: config.account_id },
    d1_databases: [{ ...binding, remote: !values.local }],
  }));
  proxy = await getPlatformProxy({ configPath, remoteBindings: !values.local,
    persist: { path: resolve('.wrangler/state/v3') } });
  const db = proxy.env.db;
  await migrateSchema(db);

  const existing = await db.prepare('SELECT user_id FROM user WHERE email = ? COLLATE NOCASE').bind(admin).first();
  if (!existing) {
    const password = randomBytes(18).toString('base64url');
    const { salt, hash } = await cryptoUtils.hashPassword(password);
    const privateDir = await mkdtemp(join(homedir(), '.smail-admin-'));
    const file = join(privateDir, 'initial-password.txt');
    await writeFile(file, password + '\n', { flag: 'wx', mode: 0o600 });
    console.log('Initial administrator password file: ' + file);
    await db.batch([
      db.prepare('INSERT INTO user (email, password, salt) VALUES (?, ?, ?)').bind(admin, hash, salt),
      db.prepare('INSERT INTO account (email, name, user_id) SELECT ?, ?, user_id FROM user WHERE email = ?')
        .bind(admin, admin.split('@')[0], admin),
    ]);
  }
  console.log('Database ready (' + (values.local ? 'local' : 'remote') + ').');
} finally {
  await proxy?.dispose();
  await rm(temp, { recursive: true, force: true });
}
