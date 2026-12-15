import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { projectRoot } from '../../scripts/windows/runtime-control.mjs';
import { waitFor, http } from '../../scripts/windows/common.mjs';

test('Windows supervisor job closes owned descendants when the manager exits', { timeout: 30000 }, async () => {
  assert.equal(process.platform, 'win32'); const base = join(projectRoot, '.test-db/demo-job-probes'); await mkdir(base, { recursive: true }); const folder = await mkdtemp(join(base, 'case-'));
  const reservation = createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done)); const port = reservation.address().port; await new Promise(done => reservation.close(done));
  const token = randomUUID(); const ready = join(folder, 'ready.json'); const childPath = join(folder, 'child.mjs'); const parentPath = join(folder, 'parent.mjs');
  await writeFile(childPath, `import{createServer}from'node:http';import{writeFile}from'node:fs/promises';const server=createServer((req,res)=>{res.end('owned-job-fixture');if(req.headers['x-test-stop']===${JSON.stringify(token)})server.close()});server.listen(${port},'127.0.0.1',async()=>{await writeFile(${JSON.stringify(ready)},JSON.stringify({pid:process.pid}));process.send('ready')});`);
  await writeFile(parentPath, `import{spawn}from'node:child_process';const child=spawn(process.execPath,[${JSON.stringify(childPath)}],{stdio:['ignore','ignore','ignore','ipc']});child.once('message',()=>setTimeout(()=>process.exit(0),3000));`);
  const shell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const supervisor = spawn(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(projectRoot, 'scripts/demo/Run-InJob.ps1'), '-Entry', parentPath], { cwd: projectRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let errors = ''; supervisor.stderr.on('data', bytes => { errors += bytes.toString(); });
  try {
    await waitFor('owned job fixture', async () => { try { await readFile(ready); return await http(`http://127.0.0.1:${port}`, async response => (await response.text()) === 'owned-job-fixture'); } catch { return false; } }, 15000, 100);
    await waitFor('supervisor normal exit', async () => supervisor.exitCode !== null, 10000, 100); assert.equal(supervisor.exitCode, 0, errors);
    await waitFor('OS job descendant cleanup', async () => !await http(`http://127.0.0.1:${port}`, async () => true), 5000, 100);
  } finally { try { await fetch(`http://127.0.0.1:${port}`, { headers: { 'x-test-stop': token }, signal: AbortSignal.timeout(1000) }); } catch { /* OS job already closed the owned server */ } }
});
