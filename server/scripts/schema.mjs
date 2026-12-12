import { dbInit } from '../src/init/init.js';

export async function migrateSchema(db) {
  const baseline = await db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_email_status'").first();
  if (!baseline) await dbInit.init({ env: { db } });

  const loginVerify = await db.prepare("SELECT name FROM pragma_table_info('setting') WHERE name='login_verify'").first();
  if (!loginVerify) await db.prepare('ALTER TABLE setting ADD COLUMN login_verify INTEGER NOT NULL DEFAULT 1').run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS auth_window (
    bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL
  )`).run();
  const version = await db.prepare("SELECT name FROM pragma_table_info('user') WHERE name='session_version'").first();
  if (!version) await db.prepare('ALTER TABLE user ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0').run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS send_request (
    user_id INTEGER NOT NULL, request_key TEXT NOT NULL, payload_hash TEXT NOT NULL,
    owner TEXT NOT NULL, state TEXT NOT NULL, email_id INTEGER,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY (user_id, request_key)
  )`).run();
}
