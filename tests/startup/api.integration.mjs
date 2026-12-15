import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, copyFile, cp, writeFile, rm, symlink, unlink, readdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import net from 'node:net';
import { Client } from 'pg';
import { projectRoot } from '../../scripts/windows/runtime-control.mjs';
import { configuration, waitFor, http } from '../../scripts/windows/common.mjs';

test('real Nest API and npm.cmd runner stop gracefully without losing existing record identities', { timeout: 90000 }, async () => {
  assert.equal(process.platform, 'win32');
  const config = await configuration(); const database = new Client({ connectionString: config.env.DATABASE_URL }); await database.connect();
  const identities = async () => {
    const result = {};
    for (const table of ['Room', 'Guest', 'Stay', 'Payment', 'Document']) result[table] = (await database.query(`SELECT id FROM "${table}"`)).rows.map(row => row.id);
    return result;
  };
  const before = await identities();
  const base = resolve(projectRoot, '.test-db/startup-api-probes'); await mkdir(base, { recursive: true }); const root = await mkdtemp(join(base, 'case with spaces-'));
  const dependencyLink = join(root, 'node_modules'); let dependencyLinked = false;
  let child; let finished = false; let control;
  try {
    await mkdir(join(root, 'scripts/windows'), { recursive: true }); await mkdir(join(root, 'apps/api'), { recursive: true });
    await cp(join(projectRoot, 'apps/api/src'), join(root, 'apps/api/src'), { recursive: true });
    await cp(join(projectRoot, 'apps/api/assets'), join(root, 'apps/api/assets'), { recursive: true });
    for (const file of ['runtime-control.mjs', 'common.mjs', 'runner.mjs']) await copyFile(join(projectRoot, 'scripts/windows', file), join(root, 'scripts/windows', file));
    await mkdir(join(root, 'scripts/demo'), { recursive: true });
    await copyFile(join(projectRoot, 'scripts/demo/safety.mjs'), join(root, 'scripts/demo/safety.mjs'));
    await copyFile(join(projectRoot, 'tsconfig.base.json'), join(root, 'tsconfig.base.json')); await copyFile(join(projectRoot, 'apps/api/tsconfig.json'), join(root, 'apps/api/tsconfig.json'));
    await symlink(join(projectRoot, 'node_modules'), dependencyLink, 'junction'); dependencyLinked = true;
    await writeFile(join(root, '.env'), ''); // Live credentials are inherited, never copied into a new file.
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'hotel-os', private: true, scripts: { 'dev:api': 'tsx --tsconfig apps/api/tsconfig.json probe-api.ts' } }));
    const reservation = net.createServer(); await new Promise(accept => reservation.listen(0, '127.0.0.1', accept)); const port = reservation.address().port; await new Promise(accept => reservation.close(accept));
    await writeFile(join(root, 'probe-api.ts'), `process.env.API_PORT=${JSON.stringify(String(port))}; void import('./apps/api/src/main');`);
    control = await import(pathToFileURL(join(root, 'scripts/windows/runtime-control.mjs')).href);
    child = spawn(process.execPath, [join(root, 'scripts/windows/runner.mjs'), 'api'], { cwd: root, env: { ...config.env, NODE_ENV: 'test' }, windowsHide: true, stdio: 'ignore' });
    const exited = new Promise(accept => child.once('exit', code => accept(code)));
    await waitFor('real isolated API', async () => {
      if (child.exitCode !== null) throw new Error(`API probe exited (${child.exitCode}); inspect its sanitized fixture log.`);
      return Boolean(await control.runtimeRequest('api')) && await http(`http://127.0.0.1:${port}/health/ready`, async response => (await response.json()).database === 'connected');
    }, 45000, 200);
    assert.equal((await control.runtimeRequest('api')).port, port); assert.ok(await control.runtimeRequest('runner-api'));
    assert.ok(await control.runtimeRequest('api', 'stop'));
    await waitFor('real npm/API runner exit', async () => child.exitCode !== null, 20000, 100); assert.equal(await exited, 0);
    assert.equal(await control.runtimeRequest('api'), null); assert.equal(await control.runtimeRequest('runner-api'), null); assert.equal(await http(`http://127.0.0.1:${port}/health`, async () => true), false);
    const after = await identities(); for (const [table, ids] of Object.entries(before)) assert.ok(ids.every(id => after[table].includes(id)), `${table}: previously existing IDs must remain`);
    const files = await readdir(join(root, 'logs')); assert.ok(files.some(file => file.startsWith('api-')));
    const logs = (await Promise.all(files.map(file => readFile(join(root, 'logs', file), 'utf8')))).join('\n');
    for (const key of ['DATABASE_URL', 'POSTGRES_PASSWORD', 'INTERNAL_WORKER_SECRET', 'TELEGRAM_BOT_TOKEN']) if (config.env[key]) assert.ok(!logs.includes(config.env[key]), `${key} leaked into a log`);
    finished = true;
  } finally {
    await database.end(); if (!finished && control) await control.runtimeRequest('api', 'stop');
    if (!child || child.exitCode !== null) {
      assert.ok(root.startsWith(base + sep)); if (dependencyLinked) await unlink(dependencyLink); if (finished) await rm(root, { recursive: true });
    }
  }
});
