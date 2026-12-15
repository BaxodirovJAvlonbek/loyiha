import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import { logger, logStream, waitFor, http, execute } from '../windows/common.mjs';
import { exposeRuntime, exclusivePipe, projectRoot, rootKey, runtimeRequest } from '../windows/runtime-control.mjs';
import { createDemoGateway } from './gateway.mjs';
import { edgeProbe, authenticationRedirect } from './edge-probe.mjs';
import { demoConfiguration, demoDirectory, DemoDocker, findCloudflared } from './config.mjs';
import { apiPort, metricsPort, exactTunnelOrigin, isolatedEnvironment, protectedTunnelArguments, systemEnvironment } from './safety.mjs';
import { prepareNgrok, ngrokRequest, isNgrokChallenge } from './ngrok.mjs';

let release;
try { release = await exclusivePipe(`${rootKey}-demo-lifecycle`); }
catch { console.info('Another HotelOS demo start/stop already owns the lifecycle.'); process.exit(2); }
const { config, env: initialEnv } = await demoConfiguration();
const log = await logger('startup', initialEnv, demoDirectory);
let phase = 'preflight'; let state = 'starting'; let origin; let control; let gateway; let connector; let api; let apiLog; let dnsFallback = false;
const docker = new DemoDocker(config); let stopPromise; let stopping = false; let failed = false;
const provider = process.env.HOTELOS_DEMO_TRANSPORT === 'ngrok' ? 'ngrok' : 'cloudflare';
let ngrok;
const exited = child => child.exitCode !== null || child.signalCode !== null;
const startupAbort = new AbortController();
const save = async error => writeFile(join(demoDirectory, 'status.json'), JSON.stringify({ state, phase, origin, provider, error: error ? 'Startup failed; inspect sanitized demo startup log.' : undefined, time: new Date().toISOString() }), { mode: 0o600 });
async function stop() {
  stopPromise ??= (async () => {
    stopping = true; startupAbort.abort();
    state = 'stopping'; gateway?.closeGate();
    const cleanup = async (name, action) => { try { await action(); } catch { failed = true; log.write(`Demo ${name} cleanup incomplete; only the private Job descendants will be closed. No unrelated PID was touched.`); } };
    // Only this daemon's actual ChildProcess handles, never process-name/PID scans.
    await cleanup('connector', async () => { if (connector && !exited(connector)) { connector.kill(); await waitFor('Owned demo connector shutdown', async () => exited(connector), 15000, 100); } });
    await cleanup('API', async () => { if (api && !exited(api)) {
      await waitFor('Demo API initialization/exit before shutdown', async () => exited(api) || Boolean(await runtimeRequest('demo-api')), 15000, 100);
    }
    if (await runtimeRequest('demo-api')) { await runtimeRequest('demo-api', 'stop'); await waitFor('Demo API graceful shutdown', async () => !await runtimeRequest('demo-api') && (!api || exited(api)), 30000, 100); } });
    await cleanup('gateway', async () => gateway?.close()); await cleanup('database', () => docker.stop());
    state = 'stopped'; await cleanup('state', () => save()); await cleanup('control', async () => control?.close()); await cleanup('lease', () => release());
    try { await log.flush(); await apiLog?.flush(); } catch { failed = true; }
    // The enclosing Windows Job then closes any remaining CLI descendants.
    process.exit(failed ? 1 : 0);
  })(); return stopPromise;
}
const setPhase = async value => { if (stopping) throw new Error('Demo startup cancelled.'); phase = value; log.write(`Demo: ${phase}`); await save(); if (stopping) throw new Error('Demo startup cancelled.'); };
try {
  control = await exposeRuntime('demo', () => ({ state, phase, origin, provider, protected: state === 'ready', dnsFallback, email: provider === 'cloudflare' ? 'oromhotel44@gmail.com' : undefined, apiPort, metricsPort, telegram: 'disabled', worker: 'disabled' }), () => stop());
  process.once('SIGINT', () => { void stop(); }); process.once('SIGTERM', () => { void stop(); });
  ngrok = provider === 'ngrok' ? await prepareNgrok(demoDirectory) : undefined;
  const cloudflared = provider === 'cloudflare' ? await findCloudflared() : undefined;
  for (const port of [apiPort, ...(provider === 'cloudflare' ? [metricsPort] : [])]) { const reservation = createServer(); await new Promise((accept, reject) => { reservation.once('error', reject); reservation.listen(port, '127.0.0.1', accept); }); await new Promise(accept => reservation.close(accept)); }
  gateway = await createDemoGateway(projectRoot, ngrok ? { provider, origin: ngrok.config.origin, originSecret: ngrok.config.originSecret } : {}); await gateway.listen();
  await setPhase('isolated database readiness'); await docker.start();
  const seedEnv = isolatedEnvironment({ ...config, origin: undefined });
  const run = async args => {
    try { const result = await execute(process.execPath, args, { cwd: projectRoot, env: seedEnv, windowsHide: true, signal: startupAbort.signal, timeout: 120000, maxBuffer: 1024 * 1024 }); log.write(result.stdout); log.write(result.stderr); }
    catch (error) { log.write(error.stdout ?? ''); log.write(error.stderr ?? ''); throw new Error('Demo migration/bootstrap command failed; production configuration was not loaded.', { cause: error }); }
  };
  await setPhase('demo-only migrations and synthetic bootstrap');
  await run([join(projectRoot, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy']);
  await run([join(projectRoot, 'node_modules/tsx/dist/cli.mjs'), '--tsconfig', join(projectRoot, 'apps/api/tsconfig.json'), join(projectRoot, 'scripts/demo/bootstrap.ts')]);
  if (ngrok) {
    origin = ngrok.config.origin;
    await setPhase('ngrok Basic Auth and private origin proof; origin gate closed');
    connector = spawn(ngrok.config.executable, ngrok.arguments, { cwd: demoDirectory, env: systemEnvironment(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let connectorError = false; connector.once('error', () => { connectorError = true; });
    const capture = stream => {
      let pending = '';
      stream.on('data', chunk => {
        pending = (pending + chunk.toString()).slice(-16384); const lines = pending.split(/\r?\n/); pending = lines.pop() ?? '';
        for (const line of lines) { try { const event = JSON.parse(line); if (['warn', 'error', 'crit'].includes(event.lvl)) {
          const code = String(event.err ?? event.error ?? '').match(/\bERR_NGROK_\d+\b/)?.[0] ?? 'NGROK_CONNECTOR_ERROR';
          log.write(`ngrok connector ${event.lvl}: ${code}. Raw request/configuration data suppressed.`);
        } } catch { /* Never echo unstructured connector output that could contain secrets. */ } }
      });
    }; capture(connector.stdout); capture(connector.stderr);
    await waitFor('ngrok mandatory access gate', async () => {
      if (stopping || connectorError || exited(connector)) throw new Error('Owned ngrok connector did not remain running. Check the sanitized startup log/account limits.');
      const nonce = randomUUID(); gateway.beginProbe(nonce);
      let anonymous; try { anonymous = await ngrokRequest(origin, ngrok.config, nonce); } catch { return false; }
      const protectedEdge = isNgrokChallenge(anonymous); await anonymous.body?.cancel();
      if (gateway.probeReached()) throw new Error('Anonymous traffic reached the demo origin. No unprotected fallback permitted.');
      if (!protectedEdge) return false;
      const authenticated = await ngrokRequest(origin, ngrok.config, nonce, true);
      const closedDemo = authenticated.status === 503 && authenticated.headers.get('x-hotelos-demo-gateway') === '1' && gateway.probeReached();
      await authenticated.body?.cancel(); return closedDemo;
    }, 120000, 1500);
  } else {
  await setPhase('protected Quick Tunnel discovery; origin gate closed');
  const home = join(demoDirectory, 'connector-home'); await mkdir(home, { recursive: true });
  connector = spawn(cloudflared, protectedTunnelArguments(), { cwd: home, env: { ...systemEnvironment(), USERPROFILE: home, HOME: home, NO_AUTOUPDATE: 'true' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const capture = stream => {
    let buffer = ''; let lines = '';
    stream.on('data', chunk => {
      buffer = (buffer + chunk.toString()).slice(-16384);
      lines = (lines + chunk.toString()).slice(-16384);
      const complete = lines.split(/\r?\n/); lines = complete.pop() ?? '';
      for (const line of complete) if (/\bERR\b|\berror\b|failed|Incorrect Usage/i.test(line)) {
        log.write(`Protected connector: ${line.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[JWT REDACTED]').replace(/(https?:\/\/[^\s?]+)\?[^\s]+/g, '$1?[REDACTED]')}`);
      }
      const match = buffer.match(/https:\/\/([a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com)(?=[\s/]|$)/i);
      if (match && !origin) { try { origin = exactTunnelOrigin(match[0]); } catch { /* ignore invalid output */ } }
    });
  }; capture(connector.stdout); capture(connector.stderr);
  await waitFor('Protected Quick Tunnel URL', async () => { if (stopping) throw new Error('Demo startup cancelled.'); if (exited(connector)) throw new Error('Protected connector exited before URL discovery; no fallback tunnel launched.'); return Boolean(origin); }, 90000, 200);
  const nonce = randomUUID(); gateway.beginProbe(nonce);
  await waitFor('Cloudflare email gate', async () => {
    if (stopping) throw new Error('Demo startup cancelled.');
    if (exited(connector)) throw new Error('Protected connector exited.');
    if (!await http(`http://127.0.0.1:${metricsPort}/metrics`, async result => /^cloudflared_tunnel_ha_connections\s+[1-9]\d*/m.test(await result.text()))) return false;
    let response; try { const result = await edgeProbe(origin, nonce); response = result.response; dnsFallback = result.dnsFallback; } catch { return false; }
    if (gateway.probeReached()) throw new Error('Anonymous traffic reached the origin; demo gate remains closed and connector will stop.');
    const location = response.headers.get('location') ?? '';
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      return authenticationRedirect(location, origin);
    }
    await response.body?.cancel();
    return false;
  }, 180000, 1500);
  }
  config.origin = origin; config.provider = provider;
  if (dnsFallback) log.write('Windows DNS could not resolve the fresh tunnel. A per-probe Cloudflare DNS fallback verified HTTPS without disabling certificate checks; client DNS requires separate verification.');
  await writeFile(join(demoDirectory, 'demo.json'), JSON.stringify(config), { mode: 0o600 });
  await setPhase('isolated API with exact discovered origin');
  const env = isolatedEnvironment(config); apiLog = await logger('api', env, demoDirectory);
  api = spawn(process.execPath, [join(projectRoot, 'node_modules/tsx/dist/cli.mjs'), '--tsconfig', join(projectRoot, 'apps/api/tsconfig.json'), join(projectRoot, 'apps/api/src/main.ts')], { cwd: projectRoot, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  logStream(api.stdout, apiLog, 'stdout'); logStream(api.stderr, apiLog, 'stderr');
  await waitFor('Demo API readiness', async () => { if (exited(api)) throw new Error('Demo API exited before readiness.'); return Boolean(await runtimeRequest('demo-api')) && await http(`http://127.0.0.1:${apiPort}/health/ready`, async response => (await response.json()).database === 'connected'); }, 60000, 200);
  if (stopping) throw new Error('Demo startup cancelled.');
  if (exited(connector) || exited(api)) throw new Error('Demo service exited before final readiness.');
  gateway.open(origin);
  if (ngrok) {
    const response = await ngrokRequest(origin, ngrok.config, randomUUID(), true);
    const live = response.status === 200 && response.headers.get('x-hotelos-demo-gateway') === '1' && (await response.text()).includes('data-transport="ngrok"');
    if (!live) throw new Error('Authenticated public ngrok readiness failed; demo will close.');
  }
  state = 'ready'; phase = 'ready';
  await save(); await writeFile(join(demoDirectory, 'URL.txt'), `${origin}\r\n`, { mode: 0o600 });
  log.write(`Protected synthetic demo ready: ${origin}. Telegram/worker disabled. Credentials remain in private DEMO-LOGIN.txt.`);
  await log.flush();
  // Loss of the edge connector or API immediately closes the synthetic origin.
  connector.once('exit', () => { gateway.closeGate(); if (state === 'ready') { failed = true; state = 'failed'; void stop(); } });
  api.once('exit', () => { gateway.closeGate(); if (state === 'ready') { failed = true; state = 'failed'; void stop(); } });
} catch (error) {
  failed = !stopping; state = 'failed'; log.write(`Demo startup failed during ${phase}: ${error.message}`); await save(error);
  await writeFile(join(demoDirectory, 'failure.json'), JSON.stringify({ time: Date.now(), phase, failed: true }), { mode: 0o600 });
  try { await stop(); } catch { log.write('Demo cleanup incomplete; no unrelated process was terminated.'); }
  await log.flush(); process.exitCode = 1;
}
