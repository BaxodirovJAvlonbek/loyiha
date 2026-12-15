import { createBot } from './bot';
import { internalClient } from './client';
import { startWorker } from './scheduler';
import { type WorkerHealth } from './scheduler';
import { createHash } from 'node:crypto';
import { exclusivePipe, exposeRuntime } from '../../../scripts/windows/runtime-control.mjs';
import { safeFailure } from './diagnostics';

async function main() {
  if (process.env.HOTELOS_DEMO === '1') throw new Error('Telegram polling and workers are disabled in the synthetic demo.');
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) { console.info('Telegram bot o‘chirilgan: TELEGRAM_BOT_TOKEN belgilanmagan.'); return; }
  const mode = process.env.BOT_MODE ?? 'all';
  if (!['all', 'worker', 'polling'].includes(mode)) throw new Error('Invalid BOT_MODE');
  const leases: (() => Promise<void>)[] = [];
  const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 32);
  // OS-held leases survive neither a crash nor stale PID files. Token text is never persisted.
  if (process.platform === 'win32' && mode !== 'worker') leases.push(await exclusivePipe(`telegram-poll-${hash(token)}`));
  if (process.platform === 'win32' && mode !== 'polling') {
    const redis = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
    const host = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(redis.hostname) ? 'loopback' : redis.hostname;
    leases.push(await exclusivePipe(`worker-${hash(`${host}:${redis.port || 6379}/${Number(redis.pathname.slice(1) || 0)}`)}`));
  }
  const call = internalClient(process.env.WORKER_API_URL ?? 'http://localhost:3001', process.env.INTERNAL_WORKER_SECRET ?? '');
  const bot = createBot(token, call);
  let telegram = 'connecting'; let telegramCode = ''; let lastPollSuccessAt = 0;
  let workerHealth: WorkerHealth = { worker: 'connecting', failures: {} };
  let worker: Awaited<ReturnType<typeof startWorker>> | undefined;
  let runtime: Awaited<ReturnType<typeof exposeRuntime>> | undefined;
  let stopping = false; let stopped: Promise<void> | undefined; let workerModeDone: (() => void) | undefined;
  const startupAbort = new AbortController();
  let completeStartup: () => void = () => {};
  const startupDone = new Promise<void>(accept => { completeStartup = accept; });
  const stop = async () => {
    stopped ??= (async () => {
      stopping = true; startupAbort.abort(); await startupDone;
      try { if (bot.isRunning()) await bot.stop(); }
      catch (error) { console.error(`HotelOS Telegram stop acknowledgement unavailable; local shutdown continues. ${JSON.stringify(safeFailure(error))}`); }
      await worker?.close(); await runtime?.close(); for (const release of leases.reverse()) await release(); workerModeDone?.();
    })();
    await stopped;
  };
  process.once('SIGINT', () => { void stop(); });
  process.once('SIGTERM', () => { void stop(); });
  if (process.env.HOTELOS_LOCAL_CONTROL === '1') runtime = await exposeRuntime('bot', () => ({ state: stopping ? 'stopping' : 'running', mode, telegram, telegramCode, lastPollSuccessAt, ...workerHealth }), stop);
  bot.api.config.use(async (previous, method, payload, signal) => {
    try {
    const result = await previous(method, payload, signal);
    if (method === 'getUpdates') {
      if (result.ok) { telegram = 'connected'; telegramCode = ''; lastPollSuccessAt = Date.now(); }
      else { telegram = 'error'; telegramCode = result.error_code === 409 ? 'TELEGRAM_POLLING_CONFLICT' : `TELEGRAM_HTTP_${result.error_code}`; }
    }
    return result;
    } catch (error) {
      if (method === 'getUpdates' && !stopping) { telegram = 'error'; telegramCode = safeFailure(error).code; }
      throw error;
    }
  });
  try {
    try {
    if (process.env.HOTELOS_LOCAL_CONTROL === '1') await call('health', {});
    // grammY's Node types reference its legacy AbortSignal shim; the native
    // standard signal is runtime-compatible (covered by initialization-stop tests).
    await bot.init(startupAbort.signal as unknown as Parameters<typeof bot.init>[0]); telegram = 'authenticated';
    if (stopping) return;
    if (mode !== 'polling') worker = await startWorker(process.env.REDIS_URL ?? 'redis://localhost:6379', call, bot.api, 'hotelos-automation', state => { workerHealth = state; });
    } finally { completeStartup(); }
    if (stopping) return;
    if (mode === 'worker') { await new Promise<void>(accept => { workerModeDone = accept; if (stopping) accept(); }); return; }
    await bot.start({ timeout: 30, allowed_updates: ['message', 'callback_query'] });
  }
  catch (error) { if (!stopping) { telegram = 'error'; console.error(`HotelOS bot startup/runtime failure: ${JSON.stringify(safeFailure(error))}`); throw error; } }
  finally { await stop(); }
}
void main().catch(error => { console.error(`HotelOS Telegram/worker startup failed. ${JSON.stringify(safeFailure(error))}`); process.exitCode = 1; });
