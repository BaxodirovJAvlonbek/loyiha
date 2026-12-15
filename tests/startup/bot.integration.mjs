import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, copyFile, cp, writeFile, readFile, rm, symlink, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { projectRoot } from '../../scripts/windows/runtime-control.mjs';
import { waitFor } from '../../scripts/windows/common.mjs';

async function fixture(mode = 'all', delay = 0, pollDelay = 50) {
  assert.equal(process.platform, 'win32');
  const base = resolve(projectRoot, '.test-db/startup-bot-probes'); await mkdir(base, { recursive: true }); const root = await mkdtemp(join(base, 'case-'));
  await mkdir(join(root, 'scripts/windows'), { recursive: true }); await mkdir(join(root, 'apps/bot'), { recursive: true });
  await cp(join(projectRoot, 'apps/bot/src'), join(root, 'apps/bot/src'), { recursive: true });
  const botFactory = join(root, 'apps/bot/src/bot.ts');
  const factorySource = await readFile(botFactory, 'utf8');
  assert.ok(factorySource.includes('client: { timeoutSeconds: 65 }'));
  await writeFile(botFactory, factorySource.replace('client: { timeoutSeconds: 65 }', 'client: { timeoutSeconds: 65, fetch: globalThis.fetch }'));
  await copyFile(join(projectRoot, 'scripts/windows/runtime-control.mjs'), join(root, 'scripts/windows/runtime-control.mjs'));
  await copyFile(join(projectRoot, 'apps/bot/tsconfig.json'), join(root, 'apps/bot/tsconfig.json')); await copyFile(join(projectRoot, 'tsconfig.base.json'), join(root, 'tsconfig.base.json'));
  const dependencyLink = join(root, 'node_modules'); await symlink(join(projectRoot, 'node_modules'), dependencyLink, 'junction');
  const metrics = join(root, 'events.txt'); await writeFile(metrics, '');
  // The entry point, client, bot and Windows leases are real. Only transport and
  // worker are substituted; the real worker is independently covered by Redis tests.
  await writeFile(join(root, 'apps/bot/src/scheduler.ts'), `import {appendFileSync} from 'node:fs'; export type WorkerHealth={worker:'ready';failures:Record<string,unknown>}; export async function startWorker(a:unknown,b:unknown,c:unknown,d:unknown,observe:(s:WorkerHealth)=>void){appendFileSync(process.env.PROBE_METRICS!,'worker-started\\n');const timer=setInterval(()=>{},1000);observe({worker:'ready',failures:{}});return{close:async()=>{clearInterval(timer);appendFileSync(process.env.PROBE_METRICS!,'worker-closed\\n')}}}`);
  await writeFile(join(root, 'transport.mjs'), `import{appendFileSync,existsSync}from'node:fs';globalThis.fetch=async(input,options={})=>{const url=new URL(String(input));const method=url.pathname.split('/').pop();appendFileSync(process.env.PROBE_METRICS,method+'\\n');if(method==='health')return Response.json({status:'ok'});if(!['getMe','getUpdates','deleteWebhook'].includes(method))throw Error('Unexpected mocked transport');if(method==='getUpdates'&&existsSync(process.env.PROBE_FAILURE))throw Object.assign(Error('Test network loss'),{code:'ECONNRESET'});if(method==='getMe')await new Promise(r=>setTimeout(r,Number(process.env.PROBE_DELAY)));if(method==='getUpdates')await new Promise((accept,reject)=>{if(options.signal?.aborted){reject(new DOMException('Stopped','AbortError'));return;}const timer=setTimeout(accept,JSON.parse(options.body??'{}').timeout?Number(process.env.PROBE_POLL_DELAY):0);options.signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('Stopped','AbortError'))},{once:true})});return Response.json({ok:true,result:method==='getMe'?{id:99999999,is_bot:true,first_name:'Fixture',username:'fixture_bot',can_join_groups:true,can_read_all_group_messages:false,supports_inline_queries:false}:method==='getUpdates'?[]:true})};`);
  const token = `99999999:${randomBytes(30).toString('base64url')}`;
  const control = await import(pathToFileURL(join(root, 'scripts/windows/runtime-control.mjs')).href);
  const children = [];
  function launch() {
    const child = spawn(process.execPath, [join(projectRoot, 'node_modules/tsx/dist/cli.mjs'), '--tsconfig', join(root, 'apps/bot/tsconfig.json'), join(root, 'apps/bot/src/main.ts')], { cwd: root, env: { ...process.env, HOTELOS_LOCAL_CONTROL: '1', BOT_MODE: mode, TELEGRAM_BOT_TOKEN: token, INTERNAL_WORKER_SECRET: 'a'.repeat(64), WORKER_API_URL: 'http://127.0.0.1:1', REDIS_URL: `redis://127.0.0.1:${40000 + Number.parseInt(token.slice(-3).replace(/[^0-9]/g, '') || '1', 10)}/probe-${root.slice(-6)}`, NODE_OPTIONS: `--import "${pathToFileURL(join(root, 'transport.mjs')).href}"`, PROBE_METRICS: metrics, PROBE_FAILURE: join(root, 'fail-polling'), PROBE_DELAY: String(delay), PROBE_POLL_DELAY: String(pollDelay) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { output += bytes.toString(); });
    const exited = new Promise(accept => child.once('exit', code => accept(code))); children.push(child);
    return { child, exited, output: () => output };
  }
  async function close() {
    await control.runtimeRequest('bot', 'stop');
    await waitFor('bot probe cleanup', async () => children.every(child => child.exitCode !== null), 10000, 50);
    assert.ok(root.startsWith(base + sep)); await unlink(dependencyLink); await rm(root, { recursive: true });
  }
  return { launch, control, close, failPolling: () => writeFile(join(root, 'fail-polling'), '1'), events: () => readFile(metrics, 'utf8'), token };
}

test('real bot entry verifies polling, rejects a duplicate, closes worker and can restart', { timeout: 45000 }, async () => {
  const f = await fixture();
  try {
    const first = f.launch(); await waitFor('mocked Telegram success', async () => (await f.control.runtimeRequest('bot'))?.telegram === 'connected', 15000, 50);
    assert.equal((await f.control.runtimeRequest('bot')).worker, 'ready');
    const duplicate = f.launch(); assert.equal(await duplicate.exited, 1); assert.ok(duplicate.output().includes('EADDRINUSE')); assert.ok(!duplicate.output().includes(f.token)); assert.equal(first.child.exitCode, null);
    await f.control.runtimeRequest('bot', 'stop'); await waitFor('first bot exit', async () => first.child.exitCode !== null, 10000, 50); assert.equal(await first.exited, 0); assert.ok((await f.events()).includes('worker-closed'));
    const next = f.launch(); await waitFor('bot restart', async () => (await f.control.runtimeRequest('bot'))?.telegram === 'connected', 15000, 50); await f.control.runtimeRequest('bot', 'stop'); await waitFor('restarted bot exit', async () => next.child.exitCode !== null, 10000, 50); assert.equal(await next.exited, 0);
  } finally { await f.close(); }
});
test('worker-only mode remains running until graceful stop and never polls', { timeout: 25000 }, async () => {
  const f = await fixture('worker');
  try { const worker = f.launch(); await waitFor('worker mode', async () => (await f.control.runtimeRequest('bot'))?.worker === 'ready', 15000, 50); assert.equal(worker.child.exitCode, null); assert.ok(!(await f.events()).includes('getUpdates')); await f.control.runtimeRequest('bot', 'stop'); await waitFor('worker stop', async () => worker.child.exitCode !== null, 10000, 50); assert.equal(await worker.exited, 0); }
  finally { await f.close(); }
});
test('stop during initialization never starts polling or a late worker', { timeout: 25000 }, async () => {
  const f = await fixture('all', 500);
  try { const bot = f.launch(); await waitFor('initializing bot control', async () => Boolean(await f.control.runtimeRequest('bot')), 15000, 20); await f.control.runtimeRequest('bot', 'stop'); await waitFor('initialization stop', async () => bot.child.exitCode !== null, 10000, 50); assert.equal(await bot.exited, 0); const events = await f.events(); assert.ok(!events.includes('getUpdates')); assert.ok(!events.includes('worker-started')); }
  finally { await f.close(); }
});

test('a polling transport failure immediately removes the connected status', { timeout: 25000 }, async () => {
  const f = await fixture();
  try {
    const bot = f.launch(); await waitFor('polling established', async () => (await f.control.runtimeRequest('bot'))?.telegram === 'connected', 15000, 50);
    await f.failPolling(); await waitFor('polling degraded status', async () => (await f.control.runtimeRequest('bot'))?.telegram === 'error', 5000, 20);
    assert.ok(['ECONNRESET', 'TELEGRAM_NETWORK_ERROR'].includes((await f.control.runtimeRequest('bot')).telegramCode));
    await f.control.runtimeRequest('bot', 'stop'); await waitFor('degraded bot graceful exit', async () => bot.child.exitCode !== null, 10000, 50); assert.equal(await bot.exited, 0);
  } finally { await f.close(); }
});

test('an idle Telegram long poll survives the previous 30-second HTTP deadline', { timeout: 55000 }, async () => {
  const f = await fixture('all', 0, 31000);
  try {
    const bot = f.launch();
    await waitFor('long polling response beyond old deadline', async () => (await f.control.runtimeRequest('bot'))?.telegram === 'connected', 45000, 100);
    assert.equal(bot.child.exitCode, null);
    await f.control.runtimeRequest('bot', 'stop');
    await waitFor('long polling graceful exit', async () => bot.child.exitCode !== null, 10000, 50);
  } finally { await f.close(); }
});
