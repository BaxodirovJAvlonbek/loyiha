import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, copyFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, resolve, sep, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import net from 'node:net';
import { projectRoot } from '../../scripts/windows/runtime-control.mjs';
import { waitFor, http } from '../../scripts/windows/common.mjs';

// A second, isolated loopback port/build/state directory tests real Next shutdown
// without stopping the owner's existing web server or touching hotel records.
for (const production of [false, true]) test(`actual Next ${production ? 'production' : 'development'} accepts authenticated graceful shutdown on Windows`, { timeout: 100000 }, async () => {
  assert.equal(process.platform, 'win32', 'This explicit acceptance gate targets Windows.');
  const base = resolve(projectRoot, '.test-db/startup-web-probes'); await mkdir(base, { recursive: true });
  const root = await mkdtemp(join(base, 'case-')); await mkdir(join(root, 'scripts/windows'), { recursive: true });
  for (const file of ['runtime-control.mjs', 'web-control.cjs']) await copyFile(join(projectRoot, 'scripts/windows', file), join(root, 'scripts/windows', file));
  const control = await import(pathToFileURL(join(root, 'scripts/windows/runtime-control.mjs')).href);
  const reservation = net.createServer(); await new Promise(accept => reservation.listen(0, '127.0.0.1', accept)); const port = reservation.address().port; await new Promise(accept => reservation.close(accept));
  const build = production ? '.next-e2e' : `.next-startup-probe-${basename(root)}`; const buildPath = resolve(projectRoot, 'apps/web', build);
  const preload = join(root, 'scripts/windows/web-control.cjs').replaceAll('\\', '/');
  const child = spawn(process.execPath, [join(projectRoot, 'node_modules/next/dist/bin/next'), production ? 'start' : 'dev', join(projectRoot, 'apps/web'), '--hostname', '127.0.0.1', '--port', String(port)], { cwd: projectRoot, env: { ...process.env, NODE_ENV: production ? 'production' : 'development', HOTELOS_LOCAL_CONTROL: '1', HOTELOS_BUILD_DIR: build, NODE_OPTIONS: `--require "${preload}"`, NEXT_TELEMETRY_DISABLED: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { output = (output + bytes.toString()).slice(-8192); });
  const exited = new Promise(accept => child.once('exit', code => accept(code)));
  let finished = false;
  try {
    await waitFor('actual Next probe', async () => { if (child.exitCode !== null) throw new Error(`Next probe exited (${child.exitCode}); source/configuration needs inspection.`); return Boolean(await control.runtimeRequest('web')) && await http(`http://127.0.0.1:${port}`, async response => (await response.text()).includes('HotelOS')); }, 60000, 250);
    const state = await control.runtimeRequest('web'); assert.equal(state.projectRoot, root); assert.equal(state.mode, production ? 'production' : 'development'); assert.equal(state.pid === child.pid, production, 'Control must belong to the actual HTTP server.');
    assert.ok(await control.runtimeRequest('web', 'stop'));
    await waitFor('actual Next CLI exit', async () => child.exitCode !== null, 20000, 100);
    // The installed Next cleanup handler deliberately exits 128 + SIGTERM (143).
    assert.ok([0, 143].includes(await exited)); assert.equal(await http(`http://127.0.0.1:${port}`, async () => true), false); finished = true;
    assert.ok(!output.includes('graceful shutdown failed'));
  } finally {
    if (!finished) { await control.runtimeRequest('web', 'stop'); }
    if (child.exitCode !== null) {
      assert.ok(root.startsWith(base + sep)); assert.ok(buildPath.startsWith(resolve(projectRoot, 'apps/web') + sep) && basename(buildPath) === build);
      if (!production) await rm(buildPath, { recursive: true, force: true }); await rm(root, { recursive: true });
    }
  }
});
