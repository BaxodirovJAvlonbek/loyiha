import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { Database } from '../../apps/api/src/database';
import { nativePostgres } from './native';

export async function testDatabase() {
  const native = process.env.TEST_DATABASE_URL ? undefined : await nativePostgres();
  const baseUrl = process.env.TEST_DATABASE_URL ?? native!.url;
  const name = `hotelos_test_${randomBytes(10).toString('hex')}`;
  const admin = new Client({ connectionString: baseUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`);
  await admin.end();
  const url = new URL(baseUrl);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  try {
    await promisify(execFile)(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: url.toString() } });
  } catch (error) { await drop(); await native?.close(); throw error; }
  async function drop() {
    const cleanup = new Client({ connectionString: baseUrl });
    await cleanup.connect();
    try { await cleanup.query(`DROP DATABASE "${name}" WITH (FORCE)`); } finally { await cleanup.end(); }
  }
  const db = new Database();
  return { db, embedded: false, url: url.toString(), close: async () => {
    await db.$disconnect();
    await drop();
    await native?.close();
  } };
}
