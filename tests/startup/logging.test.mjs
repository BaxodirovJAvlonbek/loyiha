import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { configuration, logger, logStream, sanitizer } from '../../scripts/windows/common.mjs';
import { projectRoot } from '../../scripts/windows/runtime-control.mjs';
const token = '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_123456789';
const env = { TELEGRAM_BOT_TOKEN: token, INTERNAL_WORKER_SECRET: 'private-worker-credential-123456789', POSTGRES_PASSWORD: 'secret.database!password', DATABASE_URL: 'postgresql://user:secret.database%21password@localhost/test' };
test('known passwords, encoded credentials, tokens, URLs and bearer secrets are redacted', () => {
  const clean = sanitizer(env); const output = clean(Object.values(env).join(' ') + ' Bearer not-in-environment password=unexpected');
  for (const secret of [...Object.values(env), 'secret.database%21password', 'secret.database!password', 'not-in-environment', 'unexpected']) assert.ok(!output.includes(secret));
  assert.ok(output.includes('[REDACTED]'));
});
test('unknown Telegram tokens and terminal controls cannot leak through log lines', () => { const output = sanitizer({})(`\u001b[31m${token}\u0000\u001b[0m`); assert.ok(!output.includes(token)); assert.ok(!output.includes('\u001b')); assert.ok(!output.includes('\u0000')); });
test('encoded tokens and unknown JSON credential values are redacted', () => { const output = sanitizer(env)(encodeURIComponent(token) + ' {"password":"new-unknown-value","INTERNAL_WORKER_SECRET":"another-unknown-value"}'); assert.ok(!output.includes(encodeURIComponent(token))); assert.ok(!output.includes('unknown-value')); });
test('optional missing bot config is distinguished from malformed configured credentials', async () => {
  const base = resolve(projectRoot, '.test-db/startup-log-tests'); await mkdir(base, { recursive: true }); const root = await mkdtemp(join(base, 'config-'));
  try {
    await writeFile(join(root, '.env'), 'DATABASE_URL=postgresql://local/test\n'); assert.equal((await configuration(root, {})).botConfigured, false); assert.equal((await configuration(root, {})).botConfigurationError, false);
    await writeFile(join(root, '.env'), 'TELEGRAM_BOT_TOKEN=invalid\nINTERNAL_WORKER_SECRET=short\n'); assert.equal((await configuration(root, {})).botConfigurationError, true);
    await writeFile(join(root, '.env'), `TELEGRAM_BOT_TOKEN=${token}\nINTERNAL_WORKER_SECRET=${'a'.repeat(32)}\n`); assert.equal((await configuration(root, {})).botConfigured, true);
  } finally { assert.ok(root.startsWith(base + sep)); await rm(root, { recursive: true }); }
});
test('split chunks and oversized lines remain sanitized in separate real log files', async () => {
  const base = resolve(projectRoot, '.test-db/startup-log-tests'); await mkdir(base, { recursive: true }); const root = await mkdtemp(join(base, 'case-'));
  try {
    for (const name of ['api', 'web', 'bot', 'startup']) {
      const log = await logger(name, env, root); const stream = new PassThrough(); logStream(stream, log, 'stderr');
      stream.write(`normal ${token.slice(0, 15)}`); stream.write(`${token.slice(15)}\n`);
      stream.write('x'.repeat(16380) + token.slice(0, 10)); stream.write(token.slice(10) + '\n'); stream.end('Worker OUTBOX API_AUTH_REJECTED\n');
      await new Promise(accept => stream.once('end', accept)); await log.flush();
    }
    const files = await readdir(join(root, 'logs')); assert.equal(files.length, 4);
    for (const file of files) { const text = await readFile(join(root, 'logs', file), 'utf8'); assert.ok(!text.includes(token)); assert.ok(!text.includes(token.slice(15))); assert.ok(text.includes('API_AUTH_REJECTED')); assert.ok(text.includes('Oversized log line suppressed')); }
  } finally { assert.ok(root.startsWith(base + sep)); await rm(root, { recursive: true }); }
});
