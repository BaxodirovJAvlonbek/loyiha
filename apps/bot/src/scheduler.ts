import { Queue, Worker } from 'bullmq';
import { GrammyError, type Api } from 'grammy';
import { type InternalCall } from './client';
import { telegramChunks } from '@hotel-os/shared';
import { jobFailure, safeFailure } from './diagnostics';
export type WorkerHealth = { worker: 'connecting' | 'ready' | 'degraded' | 'stopped'; failures: Record<string, ReturnType<typeof jobFailure>> };

export const jobSchedules = { BREAKFAST: '0 0 4 * * *', HOUSEKEEPING: '0 0 4 * * *' } as const;
export const jobOptions = { attempts: 5, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 100, removeOnFail: 1000 };
export function redisConnection(value: string) {
  const url = new URL(value);
  if (!['redis:', 'rediss:'].includes(url.protocol)) throw new Error('Redis configuration is invalid');
  return { host: url.hostname, port: Number(url.port || 6379), username: url.username ? decodeURIComponent(url.username) : undefined, password: url.password ? decodeURIComponent(url.password) : undefined,
    db: Number(url.pathname.slice(1) || 0), ...(url.protocol === 'rediss:' ? { tls: {} } : {}), maxRetriesPerRequest: null };
}
export async function registerSchedules(queue: Pick<Queue, 'upsertJobScheduler'>) {
  // Reuse the old housekeeping scheduler ID: BullMQ replaces its 08:00 pattern
  // and pending scheduler occurrence instead of registering a second recurrence.
  for (const [type, pattern] of Object.entries(jobSchedules)) await queue.upsertJobScheduler(`hotelos-${type.toLowerCase()}`, { pattern, tz: 'Asia/Tashkent' }, { name: type, data: { type }, opts: jobOptions });
  await queue.upsertJobScheduler('hotelos-outbox', { every: 10000 }, { name: 'OUTBOX', data: {}, opts: jobOptions });
  // Durable periodic recovery covers an API outage during worker startup as well as downtime.
  await queue.upsertJobScheduler('hotelos-recovery', { every: 60000 }, { name: 'RECOVER', data: {}, opts: jobOptions });
}
export async function deliverOutbox(call: InternalCall, api: Pick<Api, 'sendMessage'>) {
  const claims = await call<{ id: string; claimToken: string }[]>('outbox/claim', {});
  for (const claim of claims) {
    const message = await call<{ telegramUserId: string; text: string; reply_markup?: { inline_keyboard: { text: string; callback_data: string }[][] } } | null>('outbox/prepare', claim);
    if (!message) continue;
    let messageId: string;
    try { messageId = ''; for (const chunk of telegramChunks(message.text)) messageId = String((await api.sendMessage(message.telegramUserId, chunk, message.reply_markup ? { reply_markup: message.reply_markup } : undefined)).message_id); }
    catch (error) {
      const rate = error instanceof GrammyError && error.error_code === 429;
      const permanent = error instanceof GrammyError && [400, 401, 403].includes(error.error_code);
      await call('outbox/finish', { ...claim, error: rate ? 'TELEGRAM_RATE_LIMIT' : permanent ? 'TELEGRAM_BLOCKED' : 'DELIVERY_UNCERTAIN', permanent, ...(rate ? { retryAfter: error.parameters.retry_after ?? 30 } : {}) });
      continue;
    }
    // If this acknowledgement fails, leave SENDING for lease recovery. Do not classify a
    // successful remote send as a definite failure; Telegram cannot deduplicate sendMessage.
    await call('outbox/finish', { ...claim, messageId });
  }
}
export async function startWorker(redisUrl: string, call: InternalCall, api: Pick<Api, 'sendMessage'>, queueName = 'hotelos-automation', observe: (state: WorkerHealth) => void = () => {}) {
  const health: WorkerHealth = { worker: 'connecting', failures: {} };
  const publish = () => observe({ ...health, failures: { ...health.failures } }); publish();
  const connection = redisConnection(redisUrl);
  const queue = new Queue(queueName, { connection: { ...connection, maxRetriesPerRequest: 1, connectTimeout: 5000 } });
  queue.on('error', error => { health.worker = 'degraded'; publish(); console.error(`HotelOS queue connection failed. ${JSON.stringify(safeFailure(error))}`); });
  let startupTimeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([registerSchedules(queue), new Promise<never>((_resolve, reject) => { startupTimeout = setTimeout(() => reject(new Error('QUEUE_STARTUP_TIMEOUT')), 20000); })]);
  } catch {
    await queue.close();
    throw new Error('QUEUE_STARTUP_FAILED');
  } finally { clearTimeout(startupTimeout); }
  const worker = new Worker(queueName, async job => {
    if (job.name === 'OUTBOX') await deliverOutbox(call, api);
    else await call('automation', { type: job.name === 'RECOVER' ? 'RECOVER' : job.name });
  }, { connection, concurrency: 1 });
  worker.on('failed', (job, error) => { const detail = jobFailure(job, error); health.failures[detail.job] = detail; publish(); console.error(`HotelOS job failed: ${detail.job} ${JSON.stringify(detail)}`); });
  worker.on('error', error => { health.worker = 'degraded'; publish(); console.error(`HotelOS worker connection failed. ${JSON.stringify(safeFailure(error))}`); });
  worker.on('ready', () => { health.worker = 'ready'; publish(); });
  worker.on('completed', job => { delete health.failures[job.name]; health.worker = 'ready'; publish(); });
  try { await queue.add('RECOVER', {}, { ...jobOptions, jobId: `recovery-${Date.now()}` }); }
  catch { await worker.close(true); await queue.close(); throw new Error('QUEUE_STARTUP_FAILED'); }
  let readyTimeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([worker.waitUntilReady(), new Promise<never>((_accept, reject) => { readyTimeout = setTimeout(() => reject(new Error('QUEUE_STARTUP_TIMEOUT')), 20000); })]);
  } catch { await worker.close(true); await queue.close(); throw new Error('QUEUE_STARTUP_FAILED'); }
  finally { clearTimeout(readyTimeout); }
  health.worker = 'ready'; publish();
  return { close: async () => { await worker.close(); await queue.close(); health.worker = 'stopped'; publish(); } };
}
