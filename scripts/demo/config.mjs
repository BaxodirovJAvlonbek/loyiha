import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { execute, waitFor } from '../windows/common.mjs';
import { projectRoot } from '../windows/runtime-control.mjs';
import { systemEnvironment, isolatedEnvironment } from './safety.mjs';

export const demoDirectory = join(projectRoot, '.hotelos-demo');
export async function demoConfiguration() {
  await mkdir(demoDirectory, { recursive: true, mode: 0o700 });
  const path = join(demoDirectory, 'demo.json'); let config;
  try { config = JSON.parse(await readFile(path, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Private demo configuration is unreadable; refusing to overwrite it.', { cause: error });
    config = { version: 1, installId: randomUUID(), databasePassword: randomBytes(32).toString('hex'), adminPassword: randomBytes(24).toString('hex'), loginPassword: `Demo-${randomBytes(18).toString('base64url')}` };
    await writeFile(path, JSON.stringify(config), { mode: 0o600, flag: 'wx' });
  }
  if (config.version !== 1 || !/^[a-f0-9-]{36}$/.test(config.installId) || !/^[a-f0-9]{64}$/.test(config.databasePassword)
    || !/^[a-f0-9]{48}$/.test(config.adminPassword) || !/^Demo-[A-Za-z0-9_-]{24}$/.test(config.loginPassword)) throw new Error('Invalid private demo configuration; no reset attempted.');
  config.emptyEnvPath = join(demoDirectory, 'empty.env'); await writeFile(config.emptyEnvPath, '', { mode: 0o600 });
  try { await access(join(demoDirectory, 'DEMO-LOGIN.txt')); }
  catch { await writeFile(join(demoDirectory, 'DEMO-LOGIN.txt'), `HotelOS DEMO — synthetic database only\r\nLogin: demo_reception\r\nPassword: ${config.loginPassword}\r\nNever use a production HotelOS account in this demo.\r\n`, { mode: 0o600 }); }
  return { config, env: isolatedEnvironment(config) };
}
export async function findCloudflared() {
  const candidates = [join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', 'cloudflared/cloudflared.exe'), join(process.env.ProgramFiles ?? 'C:/Program Files', 'cloudflared/cloudflared.exe')];
  try { candidates.unshift((await execute('where.exe', ['cloudflared.exe'], { timeout: 5000 })).stdout.trim().split(/\r?\n/)[0]); } catch { /* known installation paths below */ }
  for (const path of candidates) {
    try {
      await access(path);
      const { stdout: version } = await execute(path, ['--version'], { env: systemEnvironment(), windowsHide: true, timeout: 7000 });
      const { stdout, stderr } = await execute(path, ['tunnel', '--help'], { env: systemEnvironment(), windowsHide: true, timeout: 7000 });
      if (!/cloudflared version 2026\./.test(version) || !`${stdout}${stderr}`.includes('--allowed-mail')) throw new Error('Installed cloudflared does not advertise protected Quick Tunnels.');
      return path;
    } catch { /* never launch an unsupported connector */ }
  }
  throw new Error('Protected cloudflared was not found. Install the official version supporting --allowed-mail; no unprotected fallback exists.');
}
export class DemoDocker {
  constructor(config) { this.config = config; this.env = { ...systemEnvironment(), HOTELOS_DEMO_DATABASE_PASSWORD: config.databasePassword }; }
  async docker(args, timeout = 20000) { return (await execute('docker.exe', args, { cwd: projectRoot, env: this.env, timeout, windowsHide: true, maxBuffer: 1024 * 1024 })).stdout.trim(); }
  async local() {
    // Do not inherit DOCKER_HOST/CONTEXT or any production .env values.
    const endpoint = await this.docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
    if (!/^(npipe:|unix:|tcp:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::|\/|$))/.test(endpoint)) throw new Error('Demo requires a local Docker context.');
  }
  async ready() { try { return Boolean(await this.docker(['info', '--format', '{{.ServerVersion}}'], 10000)); } catch { return false; } }
  async ensureEngine() {
    await this.local();
    // Desktop must never become a descendant of the demo's kill-on-close Job.
    if (!await this.ready()) throw new Error('Start Docker Desktop outside the demo supervisor, then retry.');
  }
  compose(args, timeout = 60000) { return this.docker(['compose', '--project-name', 'hotelos-demo', '--project-directory', projectRoot, '--env-file', this.config.emptyEnvPath, '--file', join(projectRoot, 'deploy/demo/compose.yml'), ...args], timeout); }
  async container() {
    const ids = await this.docker(['ps', '-aq', '--filter', 'label=com.docker.compose.project=hotelos-demo', '--filter', 'label=com.docker.compose.service=postgres']);
    if (!ids) return { missing: true, owned: true };
    if (ids.split(/\s+/).length !== 1) throw new Error('Multiple demo database containers found; refusing adoption.');
    const data = JSON.parse(await this.docker(['inspect', '--format', '{{json .}}', ids]));
    const labels = data.Config.Labels; const bindings = data.HostConfig.PortBindings?.['5432/tcp'] ?? [];
    const owned = labels['com.docker.compose.project.working_dir']?.replaceAll('\\', '/').toLowerCase() === projectRoot.replaceAll('\\', '/').toLowerCase()
      && bindings.length === 1 && bindings[0].HostIp === '127.0.0.1' && bindings[0].HostPort === '55432'
      && data.Mounts.length === 1 && data.Mounts[0].Type === 'volume' && data.Mounts[0].Name === 'hotelos-demo_postgres_data';
    if (!owned) throw new Error('Demo database ownership, volume or loopback binding mismatch. Production resources were not touched.');
    return { owned, healthy: data.State.Running && data.State.Health?.Status === 'healthy', running: data.State.Running };
  }
  async start() { await this.ensureEngine(); await this.container(); await this.compose(['up', '-d', '--no-deps', '--no-recreate', 'postgres']); await waitFor('Isolated demo PostgreSQL', async () => (await this.container()).healthy, 120000); }
  async stop() { if (!await this.ready()) return; await this.local(); const state = await this.container(); if (!state.missing) await this.compose(['stop', '--timeout', '30', 'postgres']); }
}
