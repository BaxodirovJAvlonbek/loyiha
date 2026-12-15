import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { configuration, logger, logStream } from './common.mjs';
import { exposeRuntime, projectRoot, runtimeRequest } from './runtime-control.mjs';

const role = process.argv[2];
if (!['api', 'web', 'bot'].includes(role)) throw new Error('Unknown HotelOS role');
const { env } = await configuration();
const log = await logger(role, env);
let child; let exited = false;
let control;
try {
  control = await exposeRuntime(`runner-${role}`, () => ({ state: exited ? 'exited' : 'starting', childPid: child?.pid ?? null }), async () => {
    const runtime = await runtimeRequest(role);
    if (!runtime) { log.write('Graceful control unavailable. Refusing to terminate an unverified child.'); return; }
    await runtimeRequest(role, 'stop');
  });
} catch { log.write('Another HotelOS runner already owns this service. No duplicate started.'); await log.flush(); process.exit(2); }
const script = { api: 'dev:api', web: 'start:web:local', bot: 'dev:bot' }[role];
const childEnv = { ...env, HOTELOS_LOCAL_CONTROL: '1', API_HOST: '127.0.0.1', API_PORT: '3001', PORT: '3000', WEB_ORIGIN: 'http://localhost:3000', INTERNAL_API_URL: 'http://127.0.0.1:3001', WORKER_API_URL: 'http://127.0.0.1:3001', ...(role === 'bot' ? { BOT_MODE: 'all' } : {}) };
childEnv.WEB_ORIGINS = env.WEB_ORIGINS ?? 'http://localhost:3000,https://javlonbee.tail410de4.ts.net';
if (role === 'web') {
  childEnv.NODE_ENV = 'production'; childEnv.HOTELOS_BUILD_DIR = '.next-hotelos';
  childEnv.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --require "${join(projectRoot, 'scripts/windows/web-control.cjs').replaceAll('\\', '/')}"`.trim();
}
// Only fixed, validated npm script names enter cmd. No .env values enter its command text.
child = spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `npm.cmd run ${script}`], { cwd: projectRoot, env: childEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
logStream(child.stdout, log, 'stdout'); logStream(child.stderr, log, 'stderr');
child.on('error', () => { log.write('npm.cmd could not be launched. Check Node.js installation.'); });
child.on('close', (code, signal) => { void (async () => { exited = true; log.write(`Process exited: code=${code ?? 'none'}, signal=${signal ?? 'none'}${role === 'web' && code === 143 ? ' (Next SIGTERM cleanup)' : ''}`); await control.close(); await log.flush(); process.exitCode = code ?? 1; })(); });
log.write(`Started HotelOS ${role}; npm.cmd ${script}. Logs contain sanitized output.`);
