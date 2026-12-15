import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import net from 'node:net';
import { exclusivePipe, pipeName, projectRoot, rootKey, runtimePath, runtimeRequest } from '../../scripts/windows/runtime-control.mjs';
import { waitFor } from '../../scripts/windows/common.mjs';
const unique = () => `test-${randomBytes(10).toString('hex')}`;
async function childRuntime(role) {
  const moduleURL = pathToFileURL(join(projectRoot, 'scripts/windows/runtime-control.mjs')).href;
  const script = `import {exposeRuntime} from ${JSON.stringify(moduleURL)}; const timer=setInterval(()=>{},1000); let runtime; runtime=await exposeRuntime(${JSON.stringify(role)},()=>({state:'ready'}),async()=>{clearInterval(timer);process.stdin.destroy()});process.stdin.on('data',()=>process.exit(0));process.stdin.resume();`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let diagnostics = ''; child.stderr.on('data', data => { diagnostics += data.toString(); });
  const exited = new Promise(accept => child.once('exit', code => accept(code)));
  await waitFor('test runtime', async () => { if (child.exitCode !== null) throw new Error(diagnostics); return Boolean(await runtimeRequest(role)); }, 10000, 20);
  return { child, exited };
}
test('OS-held operation mutex rejects a simultaneous launcher and can be reacquired', async () => {
  const name = unique(); const release = await exclusivePipe(name);
  await assert.rejects(() => exclusivePipe(name), error => error.code === 'EADDRINUSE');
  await release(); const next = await exclusivePipe(name); await next();
});
test('authenticated control reports identity and performs graceful child shutdown', async () => {
  const role = unique(); const { child, exited } = await childRuntime(role);
  const state = await runtimeRequest(role); assert.equal(state.projectRoot, projectRoot); assert.equal(state.pid, child.pid); assert.equal(state.role, role); assert.equal(state.state, 'ready');
  assert.equal((await runtimeRequest(role, 'stop')).id, state.id); assert.equal(await exited, 0); assert.equal(await runtimeRequest(role), null);
});
test('wrong nonce cannot control even a valid live runtime', async () => {
  const role = unique(); const { child, exited } = await childRuntime(role); const record = JSON.parse(await readFile(runtimePath(role), 'utf8'));
  await new Promise(accept => { const socket = net.createConnection(record.pipe); socket.on('connect', () => socket.write(JSON.stringify({ operation: 'stop', token: '0'.repeat(64) }) + '\n')); socket.on('close', accept); socket.on('error', accept); });
  assert.equal(child.exitCode, null); assert.ok(await runtimeRequest(role)); await runtimeRequest(role, 'stop'); assert.equal(await exited, 0);
});
test('reused PID or tampered identity is rejected without terminating a process', async () => {
  const role = unique(); const { child, exited } = await childRuntime(role); const original = await readFile(runtimePath(role), 'utf8'); const record = JSON.parse(original);
  await writeFile(runtimePath(role), JSON.stringify({ ...record, pid: process.pid })); assert.equal(await runtimeRequest(role), null); assert.equal(child.exitCode, null);
  await writeFile(runtimePath(role), original); await runtimeRequest(role, 'stop'); assert.equal(await exited, 0);
});
test('crash leaves only inert state and a replacement obtains a new identity', async () => {
  const role = unique(); const first = await childRuntime(role); const previous = await runtimeRequest(role);
  first.child.stdin.write('crash\n'); assert.equal(await first.exited, 0); assert.equal(await runtimeRequest(role), null);
  const second = await childRuntime(role); const current = await runtimeRequest(role); assert.notEqual(current.id, previous.id); await runtimeRequest(role, 'stop'); assert.equal(await second.exited, 0);
});
test('foreign root, malformed state and missing server are never trusted', async () => {
  const role = unique();
  try {
    await writeFile(runtimePath(role), JSON.stringify({ projectRoot: 'C:/unrelated', role, token: 'a'.repeat(64), pipe: pipeName(`${rootKey}-${role}`) })); assert.equal(await runtimeRequest(role), null);
    await writeFile(runtimePath(role), '{invalid'); assert.equal(await runtimeRequest(role), null);
    await writeFile(runtimePath(role), JSON.stringify({ projectRoot, role, pid: process.pid, token: 'a'.repeat(64), pipe: pipeName(`${rootKey}-${role}`) })); assert.equal(await runtimeRequest(role), null);
  } finally { await unlink(runtimePath(role)); }
});
