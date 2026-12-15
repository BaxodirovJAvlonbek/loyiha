import { randomBytes } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { createServer as httpsServer } from 'node:https';
import { request as httpRequest } from 'node:http';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createApp } from '../apps/api/src/app';
import { bootstrapAdmin } from '../apps/api/src/bootstrap-admin';
import { seedHotel } from '../prisma/seed';
import { testDatabase } from './support/database';
import { json, type Request, type Response } from 'express';
import { phase3Fixture, phase4Fixture, phase5Fixture, phase6Fixture } from './e2e-fixtures';
import { AutomationService } from '../apps/api/src/automation';
import { hotelDate } from '../apps/api/src/hotel-time';
import { browserTestBot } from './e2e-bot';
import { hotelProfileSchema } from '../apps/api/src/hotel-settings';

async function start() {
  process.env.WEB_ORIGIN = 'http://127.0.0.1:3200';
  process.env.WEB_ORIGINS = `${process.env.WEB_ORIGIN},https://javlonbee.tail410de4.ts.net:3443`;
  process.env.NODE_ENV = 'test';
  const setup = await testDatabase();
  await seedHotel(setup.db);
  // Explicit disposable tariffs; never imported by production seed or startup.
  await setup.db.room.updateMany({ where: { sellable: true, number: { not: 11 } }, data: { nightlyRate: 100000n } });
  const password = ` 🔐 O‘g‘iloy "\\${randomBytes(24).toString('hex')} `;
  const shutdownKey = randomBytes(24).toString('hex');
  process.env.INTERNAL_WORKER_SECRET = randomBytes(32).toString('hex');
  await bootstrapAdmin(setup.db, 'browser_admin', password);
  await mkdir('.test-db', { recursive: true });
  await writeFile('.test-db/e2e-auth.json', JSON.stringify({ username: 'browser_admin', password, shutdownKey }), { mode: 0o600 });
  const app = await createApp(setup.db);
  const updateBot = browserTestBot(process.env.INTERNAL_WORKER_SECRET);
  app.getHttpAdapter().getInstance().post('/__test_remote_setup', async (request: Request, response: Response) => {
    if (request.headers['x-test-shutdown'] !== shutdownKey) return response.status(403).end();
    await setup.db.setting.upsert({ where: { key: 'hotelProfile' }, create: { key: 'hotelProfile', value: hotelProfileSchema.parse({ name: 'TLS Fixture Hotel', address: 'Disposable test address', phone: '+998000000000' }) }, update: {} });
    const room = await setup.db.room.findUniqueOrThrow({ where: { number: 22 } });
    const guest = await setup.db.guest.create({ data: { firstName: 'Remote', lastName: 'TLSFixture', nationality: 'UZ', passportSeries: 'TEST', passportNumber: randomBytes(8).toString('hex') } });
    const start = new Date(Date.now() - 10 * 86400000); const end = new Date(start.getTime() + 86400000);
    const stay = await setup.db.stay.create({ data: { roomId: room.id, status: 'CHECKED_OUT', plannedCheckIn: start, actualCheckIn: start, plannedCheckOut: end, actualCheckOut: end, nightlyRate: 100000n, totalAmount: 100000n, guests: { create: { guestId: guest.id, isPrimary: true } } } });
    response.json({ stayId: stay.id });
  });
  app.getHttpAdapter().getInstance().post('/__test_phase6_setup', async (request: Request, response: Response) => {
    if (request.headers['x-test-shutdown'] !== shutdownKey) return response.status(403).end();
    try { response.json(await phase6Fixture(setup.db, password)); } catch { response.status(409).json({ message: 'Browser fixture already exists or failed' }); }
  });
  app.getHttpAdapter().getInstance().post('/__test_phase6_breakfast', async (request: Request, response: Response) => {
    if (request.headers['x-test-shutdown'] !== shutdownKey) return response.status(403).end();
    // Fixed hotel clock is test-only; no scheduling/clock override exists in production routes.
    try { response.json(await app.get(AutomationService).run('BREAKFAST', new Date(`${hotelDate()}T08:00:00+05:00`))); } catch { response.status(409).end(); }
  });
  app.getHttpAdapter().getInstance().post('/__test_bot_update', json({ limit: '64kb' }), async (request: Request, response: Response) => {
    if (request.headers['x-test-shutdown'] !== shutdownKey) return response.status(403).end();
    try { response.json(await updateBot(request.body)); } catch { response.status(409).json({ message: 'Test bot update failed' }); }
  });
  app.getHttpAdapter().getInstance().post('/__test_phase5_setup', async (request: Request, response: Response) => {
    if (request.headers['x-test-shutdown'] !== shutdownKey) return response.status(403).end();
    try { response.json(await phase5Fixture(setup.db, password)); } catch { response.status(409).json({ message: 'Browser fixture already exists or failed' }); }
  });
  app.getHttpAdapter().getInstance().post('/__test_phase3_setup', async (request: Request, response: Response) => {
    if (request.headers['x-test-shutdown'] !== shutdownKey) return response.status(403).end();
    try { response.json(await phase3Fixture(setup.db)); } catch { response.status(409).json({ message: 'Browser fixture already exists or failed' }); }
  });
  app.getHttpAdapter().getInstance().post('/__test_phase4_setup', async (request: Request, response: Response) => {
    if (request.headers['x-test-shutdown'] !== shutdownKey) return response.status(403).end();
    try { response.json(await phase4Fixture(setup.db, password)); } catch { response.status(409).json({ message: 'Browser fixture already exists or failed' }); }
  });
  app.getHttpAdapter().getInstance().post('/__test_shutdown', (request: Request, response: Response) => {
    if (request.headers['x-test-shutdown'] !== shutdownKey) return response.status(403).end();
    response.json({ ok: true });
    setTimeout(() => { void stop(); }, 50);
  });
  await app.listen(3201, '127.0.0.1');
  // Disposable TLS proxy, not Tailscale. This key/cert is public TEST material only.
  const tlsProxy = httpsServer({ key: await readFile('tests/support/tls/fixture-key.pem'), cert: await readFile('tests/support/tls/fixture-cert.pem') }, (request, response) => {
    const upstream = httpRequest({ hostname: '127.0.0.1', port: 3200, path: request.url, method: request.method, headers: request.headers }, result => {
      response.writeHead(result.statusCode ?? 502, result.headers); result.pipe(response);
    });
    upstream.on('error', () => { response.writeHead(502); response.end(); });
    request.pipe(upstream);
  });
  await new Promise<void>(accept => tlsProxy.listen(3443, '127.0.0.1', accept));
  const web = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', 'apps/web', '--hostname', '127.0.0.1', '--port', '3200'], {
    stdio: 'inherit', windowsHide: true, env: { ...process.env, NODE_ENV: 'production', INTERNAL_API_URL: 'http://127.0.0.1:3201', NEXT_TELEMETRY_DISABLED: '1' },
  });
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    tlsProxy.closeAllConnections(); await new Promise<void>(accept => tlsProxy.close(() => accept()));
    web.kill();
    await app.close();
    await setup.close();
    await unlink('.test-db/e2e-auth.json');
    process.exitCode = 0;
  };
  process.on('SIGTERM', () => { void stop(); });
  process.on('SIGINT', () => { void stop(); });
  web.on('exit', () => { void stop(); });
}
start().catch(() => { console.error('Browser test environment failed to start'); process.exitCode = 1; });
