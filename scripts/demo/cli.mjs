import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { execute, waitFor, http } from '../windows/common.mjs';
import { runtimeRequest, projectRoot } from '../windows/runtime-control.mjs';
import { demoConfiguration, demoDirectory, DemoDocker } from './config.mjs';
import { apiPort, metricsPort } from './safety.mjs';
import { prepareNgrok, readNgrokConfiguration, ngrokRequest, isNgrokChallenge } from './ngrok.mjs';

const health = async state => {
  if (!await http(`http://127.0.0.1:${apiPort}/health/ready`, async response => (await response.json()).database === 'connected')) return false;
  if (state.provider !== 'ngrok') return http(`http://127.0.0.1:${metricsPort}/metrics`, async response => /^cloudflared_tunnel_ha_connections\s+[1-9]\d*/m.test(await response.text()));
  try { const config = await readNgrokConfiguration(demoDirectory); if (state.origin !== config.origin) return false;
    const response = await ngrokRequest(state.origin, config, 'status'); const protectedEdge = isNgrokChallenge(response); await response.body?.cancel(); return protectedEdge;
  } catch { return false; }
};

const action = process.argv[2];
if (!['start', 'stop', 'status'].includes(action)) throw new Error('Use demo start, stop or status.');
try {
  const providerArgument = process.argv.find(value => value.startsWith('--provider='))?.slice('--provider='.length);
  if (providerArgument && !['cloudflare', 'ngrok'].includes(providerArgument)) throw new Error('Unknown requested demo provider.');
  let state = await runtimeRequest('demo');
  if (state && providerArgument && (state.provider ?? 'cloudflare') !== providerArgument && action !== 'status') throw new Error('Another demo transport is already running. Stop only that demo explicitly before switching; no duplicate or production process was touched.');
  if (action === 'start') {
    const provider = providerArgument ?? 'cloudflare';
    if (provider === 'ngrok') await prepareNgrok(demoDirectory);
    const attempt = Date.now();
    let observed = Boolean(state);
    if (!state) {
      const shell = join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
      const launched = await execute(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(projectRoot, 'scripts/demo/Launch.ps1'), '-Provider', provider], { cwd: projectRoot, windowsHide: true, timeout: 15000 });
      console.log(launched.stdout.trim());
    }
    await waitFor('Protected HotelOS demo startup', async () => {
      state = await runtimeRequest('demo');
      if (state) observed = true;
      if (!observed && Date.now() - attempt > 30000) throw new Error('Private demo supervisor did not register. Inspect supervisor.log; no fallback launched.');
      try { const failure = JSON.parse(await readFile(join(demoDirectory, 'failure.json'), 'utf8')); if (failure.failed && failure.time >= attempt) throw new Error(`Demo startup failed during ${failure.phase}. Inspect private demo startup log.`); }
      catch (error) { if (error.message.startsWith('Demo startup failed during')) throw error; }
      return state?.state === 'ready';
    }, 420000, 1000);
    if (!await health(state)) throw new Error('Demo API or protected remote connection health changed before completion. No duplicate started.');
    console.log(`HotelOS DEMO ready: ${state.origin}`);
    if (state.dnsFallback) console.log('NOTICE: server DNS required a per-probe fallback. Verify normal DNS/TLS access on the reception computer; no system DNS setting was changed.');
    console.log(state.provider === 'ngrok' ? `Outer access credentials: ${join(demoDirectory, 'DEMO-ACCESS.txt')}. HotelOS credentials: ${join(demoDirectory, 'DEMO-LOGIN.txt')}` : `Email PIN: oromhotel44@gmail.com. Demo login: demo_reception. Private password: ${join(demoDirectory, 'DEMO-LOGIN.txt')}`);
    console.log('Production HotelOS, Tailscale and Telegram were not restarted.');
    if (!process.argv.includes('--no-browser')) await execute(join(process.env.SystemRoot ?? 'C:/Windows', 'System32/rundll32.exe'), ['url.dll,FileProtocolHandler', state.origin], { windowsHide: true, timeout: 15000 });
  } else if (action === 'stop') {
    if (state) {
      await runtimeRequest('demo', 'stop');
      const { config } = await demoConfiguration(); const docker = new DemoDocker(config);
      await waitFor('Demo-only safe shutdown', async () => !await runtimeRequest('demo') && !await runtimeRequest('demo-api') && !(await docker.container()).running, 90000, 500);
    } else {
      if (await runtimeRequest('demo-api')) throw new Error('Unsupervised demo API detected; refusing arbitrary PID termination.');
      const { config } = await demoConfiguration(); await new DemoDocker(config).stop();
    }
    console.log('HotelOS DEMO stopped. Demo volume and production services preserved.');
  } else {
    if (!state) { try { const previous = JSON.parse(await readFile(join(demoDirectory, 'status.json'), 'utf8')); state = { ...previous, state: 'stopped', lastState: previous.state }; } catch { state = { state: 'stopped' }; } }
    else if (state.state === 'ready' && !await health(state)) { state.state = 'degraded'; process.exitCode = 1; }
    console.log(JSON.stringify({ state: state.state, phase: state.phase, provider: state.provider ?? 'cloudflare', origin: state.origin, dnsFallback: state.dnsFallback, protected: state.protected, telegram: 'disabled', worker: 'disabled' }, null, 2));
  }
} catch (error) { console.error(`DEMO ${action} failed: ${error.message}. No unprotected fallback or production reset.`); process.exitCode = 1; }
