import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Queue } from 'bullmq';
import type { Api } from 'grammy';
import { redisConnection, startWorker } from '../apps/bot/src/scheduler';
import type { InternalCall } from '../apps/bot/src/client';

// Explicit opt-in real-Redis gate. Normal tests mock the transport; no silent skips.
const url = process.env.TEST_REDIS_URL;
if (!url) throw new Error('TEST_REDIS_URL is required for npm run test:redis');
const name = `hotelos-test-${randomBytes(12).toString('hex')}`;
const queue = new Queue(name, { connection: redisConnection(url) });
let worker: Awaited<ReturnType<typeof startWorker>>;
let failures = 1;
const processed = vi.fn(async () => { if (failures-- > 0) throw new Error('temporary-test-failure'); return {}; });
const call: InternalCall = async <T>(path: string) => { if (path === 'automation') return await processed() as T; return [] as T; };
const api = { sendMessage: vi.fn() } as unknown as Pick<Api, 'sendMessage'>;
beforeAll(async () => { await queue.upsertJobScheduler('hotelos-housekeeping', { pattern: '0 0 8 * * *', tz: 'Asia/Tashkent' }, { name: 'HOUSEKEEPING' }); worker = await startWorker(url!, call, api, name); });
afterAll(async () => { await worker?.close(); await queue.obliterate({ force: true }); await queue.close(); });
it('persists stable timezone schedules across restart and retries temporary processor failures', async () => {
  await expect.poll(async () => (await queue.getJobs(['completed'])).some(job => job.name === 'RECOVER' && job.attemptsMade >= 2), { timeout: 20000 }).toBe(true);
  const before = await queue.getJobSchedulers();
  expect(before).toHaveLength(4); expect(before.some(job => job.pattern === '0 0 8 * * *')).toBe(false);
  expect(before.find(job => job.key === 'hotelos-breakfast')).toMatchObject({ pattern: '0 0 4 * * *', tz: 'Asia/Tashkent' });
  expect(before.find(job => job.key === 'hotelos-housekeeping')).toMatchObject({ pattern: '0 0 4 * * *', tz: 'Asia/Tashkent' });
  await worker.close(); worker = await startWorker(url!, call, api, name);
  expect(await queue.getJobSchedulers()).toHaveLength(4);
  expect(before.find(job => job.key === 'hotelos-breakfast')!.next).toBe((await queue.getJobSchedulers()).find(job => job.key === 'hotelos-breakfast')!.next);
});
