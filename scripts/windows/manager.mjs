import { access, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execute, hiddenDetached, http, waitFor } from './common.mjs';
import { projectRoot, runtimeRequest } from './runtime-control.mjs';
import { tailscaleStatus } from './tailscale.mjs';

const ports = { api: 3001, web: 3000 };
export class WindowsHost {
  constructor(config, log) { this.config = config; this.log = log; }
  remoteStatus() { return tailscaleStatus(); }
  async prerequisites() {
    const pkg = JSON.parse(await readFile(join(projectRoot, 'package.json')));
    if (pkg.name !== 'hotel-os') throw new Error('This is not the HotelOS project directory.');
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 12)) throw new Error('Node.js 22.12 or newer is required.');
    await access(join(projectRoot, 'node_modules', 'tsx'));
    await execute('where.exe', ['npm.cmd'], { windowsHide: true, timeout: 5000 });
    try { await execute('where.exe', ['docker.exe'], { windowsHide: true, timeout: 5000 }); }
    catch { throw new Error('Docker CLI was not found in PATH. Install Docker Desktop or refresh the Windows environment, then retry.'); }
    await this.localDocker();
    if (!this.config.env.DATABASE_URL) throw new Error('.env DATABASE_URL is missing; no database or administrator will be created automatically.');
    if (this.config.botConfigurationError) throw new Error('Telegram configuration is invalid. Check the token format and internal-secret length; no credentials were printed or changed.');
    if (this.config.env.API_PORT && this.config.env.API_PORT !== '3001') throw new Error('The local launcher requires API_PORT=3001. Existing configuration was not changed.');
  }
  async docker(args, timeout = 15000) {
    return (await execute('docker', args, { cwd: projectRoot, env: this.config.env, windowsHide: true, timeout, maxBuffer: 1024 * 1024 })).stdout.trim();
  }
  compose(args, timeout = 15000) { return this.docker(['compose', '--project-name', 'hotel-os', '--file', join(projectRoot, 'docker-compose.yml'), '--env-file', join(projectRoot, '.env'), ...args], timeout); }
  async localDocker() {
    const endpoint = this.config.env.DOCKER_HOST || await this.docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], 5000);
    if (!/^(npipe:|unix:|tcp:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::|\/|$))/.test(endpoint)) throw new Error('Docker context is not local. Refusing to start or stop containers on another computer.');
  }
  async dockerReady() { try { return Boolean(await this.docker(['info', '--format', '{{.ServerVersion}}'], 5000)); } catch { return false; } }
  async startDocker() {
    const candidates = [join(process.env.ProgramFiles ?? 'C:/Program Files', 'Docker', 'Docker', 'Docker Desktop.exe'), join(process.env.LOCALAPPDATA ?? '', 'Docker', 'Docker Desktop.exe')];
    for (const path of candidates) { try { await access(path); hiddenDetached(path, []); this.log.write('Docker Desktop requested; waiting for docker info to succeed.'); return; } catch { /* next known location */ } }
    throw new Error('Docker Engine is unavailable and Docker Desktop.exe was not found. Start Docker Desktop manually and retry.');
  }
  async container(service) {
    try {
      const ids = await this.docker(['ps', '-aq', '--filter', 'label=com.docker.compose.project=hotel-os', '--filter', `label=com.docker.compose.service=${service}`]);
      if (!ids) return { state: 'missing', owned: true };
      if (ids.split(/\s+/).length !== 1) return { state: 'conflict', owned: false };
      const data = JSON.parse(await this.docker(['inspect', '--format', '{{json .}}', ids]));
      // Never print inspect output: Config.Env contains secrets.
      const labels = data.Config.Labels;
      const sameRoot = resolve(labels['com.docker.compose.project.working_dir'] ?? '').toLowerCase() === projectRoot.toLowerCase();
      const bindings = Object.values(data.HostConfig.PortBindings ?? {}).flat();
      const privatePorts = bindings.every(binding => ['127.0.0.1', '::1'].includes(binding.HostIp));
      return { state: data.State.Running ? data.State.Health?.Status ?? 'no-healthcheck' : data.State.Status, owned: sameRoot && privatePorts, id: data.Id, volume: (data.Mounts ?? []).filter(mount => mount.Type === 'volume').map(mount => mount.Name) };
    } catch { return { state: 'unavailable', owned: false }; }
  }
  async composeUp() {
    await this.localDocker();
    for (const name of ['postgres', 'redis']) { const state = await this.container(name); if (!state.owned || ['conflict', 'unavailable'].includes(state.state)) throw new Error(`${name}: another project/container or non-loopback binding conflicts with HotelOS. Nothing was recreated.`); }
    await this.compose(['up', '-d', '--no-deps', '--no-recreate', 'postgres', 'redis'], 90000);
  }
  async composeStop() {
    await this.localDocker();
    for (const name of ['postgres', 'redis']) if (!(await this.container(name)).owned) throw new Error(`${name}: container ownership could not be verified; refusing to stop it.`);
    await this.compose(['stop', '--timeout', '30', 'postgres', 'redis'], 75000);
  }
  async inventory() {
    const shell = join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const { stdout } = await execute(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(projectRoot, 'scripts/windows/Processes.ps1'), '-ProjectRoot', projectRoot], { windowsHide: true, timeout: 10000 });
    return JSON.parse(stdout.replace(/^\uFEFF/, ''));
  }
  async service(role) {
    const runtime = await runtimeRequest(role);
    const runner = await runtimeRequest(`runner-${role}`);
    const inventory = await this.inventory();
    if (role === 'bot') {
      if (runtime) {
        const connected = runtime.telegram === 'connected' && Date.now() - runtime.lastPollSuccessAt < 120000;
        const healthyWorker = runtime.worker === 'ready' && !Object.keys(runtime.failures ?? {}).length;
        return { state: runtime.stopping ? 'stopping' : connected && healthyWorker && runtime.mode === 'all' ? 'ready' : 'starting', managed: true, runtime, bot: connected ? 'connected' : runtime.telegram, worker: runtime.worker, failures: runtime.failures ?? {} };
      }
      if (runner) return { state: 'starting', managed: true };
      const candidates = inventory.processes.filter(item => item.role === 'bot');
      if (candidates.length) return { state: 'external', managed: false, detail: 'Bot process detected; Telegram connection and worker state cannot be verified. No second poller will be started.' };
      return { state: runner ? 'starting' : 'missing', managed: Boolean(runner) };
    }
    const listeners = inventory.ports.filter(item => item.port === ports[role]);
    if (runtime && listeners.some(listener => listener.pid !== runtime.pid)) return { state: 'conflict', managed: false, detail: `${role}: local control PID does not own port ${ports[role]}; refusing to adopt or stop another process.` };
    const owned = listeners.every(listener => runtime?.pid === listener.pid || inventory.processes.some(item => item.pid === listener.pid && item.role === role && item.verifiedRoot));
    if (listeners.length && !owned) return { state: 'conflict', managed: false, detail: `Port ${ports[role]} belongs to an unrelated or unverified process. It will not be terminated.` };
    if (listeners.some(listener => !['127.0.0.1', '::1'].includes(listener.address))) return { state: 'conflict', managed: Boolean(runtime), detail: `${role}: port ${ports[role]} is exposed outside loopback. Stop the old HotelOS launch terminal and restart with START-HOTELOS. No process was killed.` };
    const ready = role === 'api' ? await http('http://127.0.0.1:3001/health', async response => (await response.json()).service === 'hotel-os-api') && await http('http://127.0.0.1:3001/health/ready', async response => (await response.json()).database === 'connected') : await http('http://127.0.0.1:3000', async response => /<title[^>]*>HotelOS<\/title>/.test(await response.text()));
    if (ready && listeners.length) return { state: 'ready', managed: Boolean(runtime), runtime, detail: runtime ? `Owned authenticated local control${role === 'web' ? `; ${runtime.mode ?? 'legacy development'} runtime` : ''}` : 'Existing HotelOS service reused; runtime mode/shutdown unverified. Stop once before normal production startup.' };
    const candidates = inventory.processes.some(item => item.role === role && (item.verifiedRoot || (role === 'api' && !listeners.length)));
    return { state: listeners.length || runner || runtime || candidates ? 'starting' : 'missing', managed: Boolean(runtime || runner), runtime };
  }
  async launch(role) {
    if (role === 'web') {
      this.log.write('Building production frontend in isolated .next-hotelos directory. No migrations or seeds.');
      try {
        const result = await execute(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', 'npm.cmd run build -w @hotel-os/web'], { cwd: projectRoot, env: { ...this.config.env, NODE_ENV: 'production', HOTELOS_BUILD_DIR: '.next-hotelos', NEXT_TELEMETRY_DISABLED: '1' }, windowsHide: true, timeout: 240000, maxBuffer: 1024 * 1024 });
        this.log.write(result.stdout); this.log.write(result.stderr);
      } catch (error) { this.log.write(error.stdout ?? ''); this.log.write(error.stderr ?? ''); throw new Error('Production web build failed. Existing application data was not changed. Inspect sanitized startup log.', { cause: error }); }
    }
    hiddenDetached(process.execPath, [join(projectRoot, 'scripts/windows/runner.mjs'), role], { cwd: projectRoot, env: this.config.env });
    await waitFor(`${role} launcher`, async () => Boolean(await runtimeRequest(`runner-${role}`)), 15000, 250);
  }
  async stop(role) {
    const runtime = await runtimeRequest(role);
    if (!runtime) throw new Error(`${role}: no authenticated local shutdown channel. Stop its old manual terminal with Ctrl+C once. No PID was killed.`);
    if (!(await runtimeRequest(role, 'stop'))) throw new Error(`${role}: shutdown request was not acknowledged. No force termination was attempted.`);
    await waitFor(`${role} graceful shutdown`, async () => {
      const inventory = await this.inventory();
      return !await runtimeRequest(role) && !await runtimeRequest(`runner-${role}`) && (role === 'bot' || !inventory.ports.some(item => item.port === ports[role]));
    }, 90000, 1000);
  }
  async openBrowser() { await execute(join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', 'http://localhost:3000'], { windowsHide: true, timeout: 15000 }); }
}

export class HotelOSManager {
  constructor(host, log, options = {}) { this.host = host; this.log = log; this.options = { dockerTimeout: 180000, containerTimeout: 120000, serviceTimeout: 120000, interval: 1000, openBrowser: true, ...options }; }
  wait(label, probe, timeout) { return waitFor(label, probe, timeout, this.options.interval); }
  async prepare(role) {
    const current = await this.host.service(role);
    if (current.state === 'conflict') throw new Error(current.detail);
    if (role === 'web' && current.state === 'ready' && current.managed && current.runtime?.mode === 'development') {
      this.log.write('web: gracefully replacing managed development server with the normal production runtime.');
      await this.host.stop(role); await this.host.launch(role); return current;
    }
    if (current.state === 'missing') { this.log.write(`${role}: starting a single managed instance.`); await this.host.launch(role); }
    else this.log.write(`${role}: reusing ${current.state}${current.managed ? ' (managed)' : ' (existing manual service)'}.`);
    return current;
  }
  async ready(role) {
    await this.wait(`${role} readiness`, async () => {
      const status = await this.host.service(role);
      if (status.state === 'conflict') throw new Error(status.detail);
      if (status.state === 'missing') throw new Error(`${role} exited before readiness. Inspect its sanitized service log; no duplicate was started.`);
      return status.state === 'ready';
    }, this.options.serviceTimeout);
  }
  async start(botConfigured) {
    await this.host.prerequisites();
    if (!await this.host.dockerReady()) { await this.host.startDocker(); await this.wait('Docker Engine', () => this.host.dockerReady(), this.options.dockerTimeout); }
    this.log.write('Docker Engine ready.'); await this.host.composeUp();
    await this.wait('PostgreSQL and Redis health', async () => {
      const services = await Promise.all(['postgres', 'redis'].map(name => this.host.container(name)));
      if (services.some(service => !service.owned)) throw new Error('Container ownership/port binding could not be verified.');
      return services.every(service => service.state === 'healthy');
    }, this.options.containerTimeout);
    this.log.write('PostgreSQL and Redis are healthy. No migration or seed was run.');
    await this.prepare('api'); await this.ready('api'); this.log.write('API and authenticated database readiness succeeded.');
    await this.prepare('web');
    let bot = { state: 'disabled' };
    if (botConfigured) { bot = await this.prepare('bot'); if (bot.state !== 'external') await this.ready('bot'); }
    else this.log.write('Telegram bot and worker DISABLED: token or 32-character internal secret is missing. Core services may still run.');
    await this.ready('web');
    const states = await Promise.all(['api', 'web'].map(role => this.host.service(role)));
    if (states.some(state => state.state !== 'ready')) throw new Error('Core service health changed before startup finished. Services are not all ready.');
    if (botConfigured && bot.state !== 'external' && (await this.host.service('bot')).state !== 'ready') throw new Error('Bot/worker health changed before startup finished. Services are not all ready.');
    if (states.some(state => !state.managed)) this.log.write('NOTICE: reused manual services have no automatic shutdown channel. Stop those launch terminals once before the next managed start.');
    if (bot.state === 'external') this.log.write(`WARNING: ${bot.detail} Bot/worker connection is UNVERIFIED.`);
    this.log.write(bot.state === 'external' ? 'Core services ready; bot/worker UNVERIFIED (not an all-ready result).' : botConfigured ? 'API, web, Telegram polling and worker are ready.' : 'API and web ready; bot/worker explicitly disabled.');
    const remote = await this.host.remoteStatus?.();
    if (remote) this.log.write(`Tailscale: ${remote.detail}`);
    if (this.options.openBrowser) await this.host.openBrowser();
    return bot.state === 'external' || remote?.ready === false ? 3 : 0;
  }
  async stop() {
    const errors = [];
    for (const role of ['bot', 'web', 'api']) {
      const status = await this.host.service(role);
      if (status.state === 'missing') { this.log.write(`${role}: already stopped.`); continue; }
      if (!status.managed || status.state === 'conflict') { errors.push(`${role}: manual/unverified service remains. Stop its launch terminal once with Ctrl+C; no unrelated process was touched.`); continue; }
      try { await this.host.stop(role); this.log.write(`${role}: gracefully stopped.`); } catch (error) { errors.push(error.message); }
    }
    if (errors.length) { for (const error of errors) this.log.write(`STOP INCOMPLETE: ${error}`); this.log.write('Database/Redis left running because application shutdown is incomplete.'); return 1; }
    if (await this.host.dockerReady()) { await this.host.composeStop(); this.log.write('HotelOS PostgreSQL and Redis stopped. Containers, records, volumes and Docker Desktop preserved.'); }
    else this.log.write('Docker Engine is already unavailable; no volume/container deletion was attempted.');
    return 0;
  }
  async status(botConfigured) {
    const remote = await this.host.remoteStatus?.();
    if (remote) this.log.write(`Tailscale: ${remote.detail}`);
    const docker = await this.host.dockerReady(); this.log.write(`Docker Engine: ${docker ? 'READY' : 'UNAVAILABLE (not started by STATUS)'}`);
    for (const name of ['postgres', 'redis']) { const state = docker ? await this.host.container(name) : { state: 'unknown', owned: false }; this.log.write(`${name}: ${state.state}${state.owned ? '' : ' (ownership/health not verified)'}`); }
    const states = {};
    for (const role of ['api', 'web', 'bot']) { states[role] = await this.host.service(role); const state = states[role]; this.log.write(`${role}: ${state.state}${state.managed ? ' (managed)' : ''}${state.detail ? `; ${state.detail}` : ''}`); }
    const bot = states.bot;
    if (bot.runtime) {
      this.log.write(`Telegram: ${bot.bot}${bot.runtime.telegramCode ? ` (${bot.runtime.telegramCode})` : ''}; worker: ${bot.worker}; polling success: ${bot.runtime.lastPollSuccessAt ? new Date(bot.runtime.lastPollSuccessAt).toISOString() : 'not yet verified'}`);
      for (const failure of Object.values(bot.failures)) this.log.write(`Worker job issue: ${JSON.stringify(failure)}`);
    } else this.log.write(`Telegram connection: ${bot.state === 'missing' && !botConfigured ? 'DISABLED (configuration missing)' : 'UNVERIFIED'}; Worker: ${bot.state === 'missing' && !botConfigured ? 'DISABLED' : 'UNVERIFIED'}`);
    return remote?.ready !== false && docker && states.api.state === 'ready' && states.web.state === 'ready' && (!botConfigured || bot.state === 'ready') ? 0 : 1;
  }
}
