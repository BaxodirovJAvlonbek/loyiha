import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../apps/api/src/app';
import { hashPassword } from '../apps/api/src/auth';
import { csrfToken, hashToken, newToken } from '../apps/api/src/security';
import { TelegramService } from '../apps/api/src/telegram';
import { BreakfastReportService } from '../apps/api/src/breakfast';
import { AutomationService, dueJobs } from '../apps/api/src/automation';
import { NotificationsService } from '../apps/api/src/notifications';
import { StaffReportsService } from '../apps/api/src/staff-reports';
import { telegramChunks } from '../packages/shared/src/telegram-reports';
import { HousekeepingService } from '../apps/api/src/housekeeping';
import { hotelDate, hotelDay } from '../apps/api/src/hotel-time';
import { seedHotel } from '../prisma/seed';
import { testDatabase } from './support/database';
import { createBot } from '../apps/bot/src/bot';
import { internalClient } from '../apps/bot/src/client';
import { deliverOutbox, registerSchedules, startWorker } from '../apps/bot/src/scheduler';
import { GrammyError, type Api, type Bot } from 'grammy';
import type { InternalCall } from '../apps/bot/src/client';
import type { Update } from 'grammy/types';

describe('Phase 5 native PostgreSQL, HTTP and grammY acceptance', () => {
  let setup: Awaited<ReturnType<typeof testDatabase>>;
  let app: INestApplication;
  let url: string;
  let telegram: TelegramService;
  let breakfast: BreakfastReportService;
  let automation: AutomationService;
  let notifications: NotificationsService;
  const sessions: Record<string, { id: string; cookie: string; csrf: string }> = {};
  const rooms: Record<number, string> = {};
  const secret = randomBytes(32).toString('hex');
  const today = hotelDate();
  const at = (time: string) => new Date(`${today}T${time}:00+05:00`);
  const after = (days: number) => new Date(hotelDay().start.getTime() + days * 86400000 + 12 * 3600000);
  async function call(path: string, method = 'GET', body?: unknown, role = 'ADMIN', extra: Record<string, string> = {}) {
    const session = sessions[role]!;
    const response = await fetch(`${url}${path}`, { method, headers: { origin: 'http://localhost:3000', 'content-type': 'application/json', cookie: session.cookie, 'x-csrf-token': session.csrf, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    // Each runtime endpoint contract is asserted at its call site.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: response.status, body: await response.json() as any };
  }
  const botCall = (action: string, id = '101', extra: Record<string, unknown> = {}) => call('/internal/telegram', 'POST', { telegramUserId: id, action, ...extra }, 'ADMIN', { authorization: `Bearer ${secret}` });
  it('local startup can validate worker authentication without claiming jobs or exposing a public health route', async () => {
    expect((await call('/internal/health', 'POST', {})).status).toBe(401);
    expect((await call('/internal/health', 'POST', {}, 'ADMIN', { authorization: `Bearer ${secret}` })).body).toEqual({ status: 'ok', service: 'hotel-os-worker-api' });
    expect((await call('/docs-json')).body.paths['/internal/health']).toBeUndefined();
  });
  async function link(role = 'HOUSEKEEPER', id = 101n) { const result = await telegram.generate(sessions[role]!.id, sessions.ADMIN!.id); await telegram.link(id, result.code); return result.code; }
  async function stay(number = 1, count = 1, departure = after(2)) {
    return setup.db.$transaction(async tx => {
      const guests = [];
      for (let i = 0; i < count; i++) guests.push(await tx.guest.create({ data: { firstName: 'Private', lastName: 'Phase5', nationality: 'UZ', passportSeries: 'SECRET', passportNumber: randomBytes(8).toString('hex') } }));
      const result = await tx.stay.create({ data: { roomId: rooms[number]!, actualCheckIn: new Date(Math.min(at('01:00').getTime(), Date.now() - 60000)), plannedCheckIn: new Date(Math.min(at('01:00').getTime(), Date.now() - 60000)), plannedCheckOut: departure, nightlyRate: 100000n, totalAmount: 100000n, guests: { create: guests.map((guest, index) => ({ guestId: guest.id, isPrimary: index === 0 })) } } });
      await tx.room.update({ where: { id: rooms[number] }, data: { occupancy: 'OCCUPIED' } });
      return result;
    });
  }
  async function checkout(id: string) { return call(`/stays/${id}/check-out`, 'POST', { confirm: true, acknowledgeUnpaid: true, expectedTotalAmount: '100000', expectedPaidAmount: '0' }); }
  async function task() { const s = await stay(); await app.get(HousekeepingService).generateDaily(); const result = await setup.db.cleaningTask.findFirstOrThrow({ where: { stayId: s.id } }); await app.get(HousekeepingService).assign(result.id, sessions.HOUSEKEEPER!.id, sessions.ADMIN!.id); return result; }
  beforeAll(async () => {
    process.env.INTERNAL_WORKER_SECRET = secret;
    setup = await testDatabase(); await seedHotel(setup.db);
    for (const room of await setup.db.room.findMany()) rooms[room.number] = room.id;
    const passwordHash = await hashPassword(randomBytes(24).toString('hex'));
    for (const name of ['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPER', 'WORKER2', 'CHEF']) {
      const role = name === 'WORKER2' ? 'HOUSEKEEPER' : name as 'ADMIN' | 'RECEPTIONIST' | 'HOUSEKEEPER' | 'CHEF';
      const user = await setup.db.user.create({ data: { username: name.toLowerCase(), role, passwordHash } });
      const token = newToken(); await setup.db.authSession.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600000) } });
      sessions[name] = { id: user.id, cookie: `hotelos_session=${token}`, csrf: csrfToken(token) };
    }
    app = await createApp(setup.db); await app.listen(0, '127.0.0.1'); url = await app.getUrl();
    telegram = app.get(TelegramService); breakfast = app.get(BreakfastReportService); automation = app.get(AutomationService); notifications = app.get(NotificationsService);
  }, 60000);
  beforeEach(async () => {
    await setup.db.$executeRawUnsafe('TRUNCATE "AuditLog", "Notification", "ScheduledJobRun", "BreakfastReportSnapshot", "TelegramLinkCode", "TelegramAttempt", "CheckoutReport", "CleaningTask", "Payment", "StayGuest", "Stay", "Guest" CASCADE');
    await setup.db.user.updateMany({ data: { active: true, telegramEnabled: true, telegramUserId: null, telegramVersion: 0 } });
    await setup.db.authSession.updateMany({ data: { revokedAt: null } });
    await setup.db.room.updateMany({ data: { occupancy: 'VACANT', cleanliness: 'CLEAN' } });
    await setup.db.setting.update({ where: { key: 'inspectionEnabled' }, data: { value: false } });
  });
  afterAll(async () => { await app?.close(); await setup?.close(); delete process.env.INTERNAL_WORKER_SECRET; });

  it.each(['HOUSEKEEPER', 'CHEF'])('links eligible active %s with a hashed single-use code', async role => {
    const code = await link(role); const stored = await setup.db.telegramLinkCode.findFirstOrThrow();
    expect(stored.codeHash).not.toContain(code); expect(stored.usedAt).not.toBeNull(); expect((await telegram.actor(101n)).role).toBe(role);
    expect(JSON.stringify(await setup.db.auditLog.findMany())).not.toContain(code);
    const status = await telegram.status(sessions[role]!.id, sessions.ADMIN!.id); expect(status.linked).toBe(true); expect(JSON.stringify(status)).not.toContain(code);
    await expect(telegram.link(102n, code)).rejects.toThrow();
  });
  it('rejects invalid and expired codes and preserves failed-attempt limits', async () => {
    await expect(telegram.link(101n, 'invalid')).rejects.toThrow();
    const code = await telegram.generate(sessions.CHEF!.id, sessions.ADMIN!.id, new Date(Date.now() - 700000));
    await expect(telegram.link(101n, code.code)).rejects.toThrow();
    for (let i = 0; i < 3; i++) await expect(telegram.link(101n, 'invalid')).rejects.toThrow();
    await expect(telegram.link(101n, 'invalid')).rejects.toThrow('Urinishlar ko‘p');
    expect((await setup.db.telegramAttempt.findUniqueOrThrow({ where: { telegramUserId: 101n } })).attempts).toBe(5);
  });
  it('replacement invalidates the previous unused code without deleting history', async () => {
    const first = await telegram.generate(sessions.CHEF!.id, sessions.ADMIN!.id); const second = await telegram.generate(sessions.CHEF!.id, sessions.ADMIN!.id);
    await expect(telegram.link(101n, first.code)).rejects.toThrow(); await telegram.link(101n, second.code); expect(await setup.db.telegramLinkCode.count()).toBe(2);
  });
  it('prevents inactive, disabled and ineligible staff linking', async () => {
    const code = await telegram.generate(sessions.HOUSEKEEPER!.id, sessions.ADMIN!.id); await setup.db.user.update({ where: { id: sessions.HOUSEKEEPER!.id }, data: { active: false } });
    await expect(telegram.link(101n, code.code)).rejects.toThrow(); await expect(telegram.generate(sessions.ADMIN!.id, sessions.ADMIN!.id)).rejects.toThrow();
    await telegram.revoke(sessions.CHEF!.id, sessions.ADMIN!.id, false); await expect(telegram.generate(sessions.CHEF!.id, sessions.ADMIN!.id)).rejects.toThrow();
  });
  it('serializes concurrent use of one code and prevents duplicate numeric ID bindings', async () => {
    const first = await telegram.generate(sessions.HOUSEKEEPER!.id, sessions.ADMIN!.id);
    const results = await Promise.allSettled([telegram.link(101n, first.code), telegram.link(102n, first.code)]); expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const linked = await setup.db.user.findUniqueOrThrow({ where: { id: sessions.HOUSEKEEPER!.id } });
    const second = await telegram.generate(sessions.CHEF!.id, sessions.ADMIN!.id); await expect(telegram.link(linked.telegramUserId!, second.code)).rejects.toThrow();
  });
  it('revocation immediately denies future requests and logout preserves web credentials', async () => {
    await link(); await telegram.revoke(sessions.HOUSEKEEPER!.id, sessions.ADMIN!.id); expect((await botCall('today')).status).toBe(401);
    await link(); const previous = await setup.db.user.findUniqueOrThrow({ where: { id: sessions.HOUSEKEEPER!.id } }); await telegram.logout(101n);
    const current = await setup.db.user.findUniqueOrThrow({ where: { id: previous.id } }); expect(current.passwordHash).toBe(previous.passwordHash); expect(current.telegramUserId).toBeNull(); expect((await botCall('today')).status).toBe(401);
  });
  it('role change revokes Telegram binding, old codes and future delivery', async () => {
    await link(); expect((await call(`/users/${sessions.HOUSEKEEPER!.id}`, 'PATCH', { role: 'CHEF' })).status).toBe(200);
    expect((await botCall('today')).status).toBe(401);
    await setup.db.user.update({ where: { id: sessions.HOUSEKEEPER!.id }, data: { role: 'HOUSEKEEPER' } });
  });
  it('requires internal credentials and rejects forged role/actor fields', async () => {
    expect((await call('/internal/telegram', 'POST', { action: 'menu', telegramUserId: '101' }, 'ADMIN', { 'x-role': 'ADMIN' })).status).toBe(401);
    expect((await botCall('menu', '101', { role: 'ADMIN' })).status).toBe(400); expect((await botCall('today')).status).toBe(401);
    expect((await call('/telegram/link-code', 'POST', { userId: sessions.CHEF!.id }, 'RECEPTIONIST')).status).toBe(403);
    const docs = await call('/docs-json'); expect(docs.body.paths['/internal/telegram']).toBeUndefined(); expect(docs.body.paths['/telegram/link-code'].post.requestBody).toBeDefined();
  });
  it('chef cannot execute housekeeping and housekeeper cannot request breakfast/checkout/private guests', async () => {
    const t = await task(); await link('CHEF'); expect((await botCall('start', '101', { id: t.id })).status).toBe(403);
    await link('HOUSEKEEPER', 102n); expect((await botCall('breakfast', '102')).status).toBe(403); expect((await botCall('confirm', '102', { id: t.id })).status).toBe(400);
    for (const path of ['/guests', '/payments', '/breakfast/current']) expect((await call(path, 'GET', undefined, 'HOUSEKEEPER')).status).toBe(403);
    const response = await botCall('today', '102'); for (const forbidden of ['passport', 'totalAmount', 'nightlyRate', 'Private', 'SECRET']) expect(JSON.stringify(response.body)).not.toContain(forbidden);
  });
  it('housekeeper cannot execute another employee task or replay after reassignment', async () => {
    const t = await task(); await link('WORKER2'); expect((await botCall('start', '101', { id: t.id })).status).toBe(403);
    await link('HOUSEKEEPER', 102n); expect((await botCall('start', '102', { id: t.id })).status).toBe(201);
    await app.get(HousekeepingService).assign(t.id, sessions.WORKER2!.id, sessions.ADMIN!.id);
    expect((await botCall('complete', '102', { id: t.id })).status).toBe(403); expect((await botCall('complete', '101', { id: t.id })).body.status).toBe('COMPLETED');
  });
  it('bot departure report preserves occupied state and reuses manager financial checkout', async () => {
    const s = await stay(); await link(); expect((await botCall('report', '101', { id: s.id })).status).toBe(201); expect((await botCall('report', '101', { id: s.id })).status).toBe(201); expect(await setup.db.checkoutReport.count()).toBe(1);
    expect((await setup.db.room.findUniqueOrThrow({ where: { id: s.roomId } })).occupancy).toBe('OCCUPIED'); expect(await setup.db.cleaningTask.count()).toBe(0);
    const report = await setup.db.checkoutReport.findFirstOrThrow(); const result = await call(`/checkout-reports/${report.id}/confirm`, 'POST', { confirm: true, acknowledgeUnpaid: true, expectedTotalAmount: '100000', expectedPaidAmount: '0' }, 'RECEPTIONIST');
    expect(result.status).toBe(201); expect(await setup.db.cleaningTask.count({ where: { type: 'FULL_CLEANING' } })).toBe(1);
  });
  it('counts people/additional guests in all guest categories and includes planned/overdue departures', async () => {
    await stay(1, 2); await stay(15, 3); await stay(8, 1, at('12:00')); const overdue = await stay(2); await setup.db.stay.update({ where: { id: overdue.id }, data: { actualCheckIn: new Date(at('01:00').getTime() - 86400000), plannedCheckIn: new Date(at('01:00').getTime() - 86400000), plannedCheckOut: new Date(at('01:00').getTime() - 3600000) } });
    const report = await breakfast.calculate(at('04:00')); expect(report.guestCount).toBe(7); expect(report.roomCounts.reduce((sum, room) => sum + room.guests, 0)).toBe(7); expect(report.roomCounts.some(room => room.room === 9)).toBe(false);
  });
  it('excludes actual checkouts/future arrivals and can calculate earlier actual occupancy', async () => {
    const s = await stay(1, 2); await setup.db.$transaction(async tx => { await tx.stay.update({ where: { id: s.id }, data: { status: 'CHECKED_OUT', actualCheckOut: at('03:00') } }); await tx.room.update({ where: { id: s.roomId }, data: { occupancy: 'VACANT' } }); });
    const future = await stay(2); await setup.db.stay.update({ where: { id: future.id }, data: { actualCheckIn: at('10:00') } });
    expect((await breakfast.calculate(at('04:00'))).guestCount).toBe(0); expect((await breakfast.calculate(at('02:00'))).guestCount).toBe(2);
  });
  it('creates one immutable daily snapshot and current calculation reflects later registrations', async () => {
    await stay(1, 2); const initial = await breakfast.generate(today, at('04:00')); await stay(2);
    const repeated = await Promise.all([breakfast.generate(today, at('09:00')), breakfast.generate(today, at('09:00'))]);
    expect(repeated.map(result => result.id)).toEqual([initial.id, initial.id]); expect(repeated[0]!.guestCount).toBe(2); expect((await breakfast.calculate(at('09:00'))).guestCount).toBe(3); expect(await setup.db.breakfastReportSnapshot.count()).toBe(1);
  });
  it('rejects pre-04:00 generation and marks delayed current-day recovery without backdating', async () => {
    await stay(); await expect(breakfast.generate(today, at('03:59'))).rejects.toThrow(); const report = await breakfast.generate(today, at('10:00'));
    expect(report.delayed).toBe(true); expect(report.snapshotAt).toEqual(at('10:00')); expect(report.scheduledFor).toEqual(at('04:00'));
    await expect(breakfast.generate('2020-01-01', at('10:00'))).rejects.toThrow();
  });
  it('uses explicit Tashkent boundaries independently of process timezone', () => {
    expect(dueJobs(new Date('2030-01-01T22:59:59Z'))).toEqual([]); expect(dueJobs(new Date('2030-01-01T23:00:00Z'))).toEqual(['BREAKFAST', 'HOUSEKEEPING']);
    expect(dueJobs(new Date('2030-01-02T02:59:59Z'))).toEqual(['BREAKFAST', 'HOUSEKEEPING']); expect(dueJobs(new Date('2030-01-02T03:00:00Z'))).toEqual(['BREAKFAST', 'HOUSEKEEPING']);
  });
  it('concurrent/restarted daily job processing has one official snapshot/outbox/ledger', async () => {
    await stay(1, 2); await link('CHEF'); await Promise.all([automation.run('BREAKFAST', at('04:00')), automation.run('BREAKFAST', at('04:00'))]);
    expect(await automation.run('BREAKFAST', at('09:00'))).toMatchObject({ replayed: true }); expect(await setup.db.breakfastReportSnapshot.count()).toBe(1);
    expect(await setup.db.notification.count({ where: { type: 'BREAKFAST_DAILY' } })).toBe(1); expect((await setup.db.scheduledJobRun.findFirstOrThrow()).status).toBe('COMPLETED');
  });
  it('daily housekeeping reuses Phase4 generator without arbitrary assignments and alerts managers', async () => {
    const s = await stay(); await stay(2, 1, at('12:00')); await Promise.all([automation.run('HOUSEKEEPING', at('08:00')), automation.run('HOUSEKEEPING', at('08:00'))]);
    expect(await setup.db.cleaningTask.count({ where: { stayId: s.id } })).toBe(1); expect(await setup.db.cleaningTask.count({ where: { type: 'FULL_CLEANING' } })).toBe(0);
    expect((await setup.db.cleaningTask.findFirstOrThrow()).assignedToId).toBeNull(); expect(await setup.db.notification.count({ where: { type: 'UNASSIGNED_CLEANING_ALERT', channel: 'IN_APP' } })).toBe(2);
    expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[2] } })).occupancy).toBe('OCCUPIED');
  });
  it('daily delivery contains only assigned tasks and safe awaiting-checkout rooms', async () => {
    await link('HOUSEKEEPER', 101n); await link('WORKER2', 102n);
    const first = await stay(1); const second = await stay(2); await stay(3, 1, at('12:00'));
    const service = app.get(HousekeepingService); await service.generateDaily();
    const a = await setup.db.cleaningTask.findFirstOrThrow({ where: { stayId: first.id } });
    const b = await setup.db.cleaningTask.findFirstOrThrow({ where: { stayId: second.id } });
    await service.assign(a.id, sessions.HOUSEKEEPER!.id, sessions.ADMIN!.id); await service.assign(b.id, sessions.WORKER2!.id, sessions.ADMIN!.id);
    await automation.run('HOUSEKEEPING', at('08:00'));
    let daily = '';
    for (let i = 0; i < 4; i++) {
      const claim = (await notifications.claim())[0]!;
      const record = await setup.db.notification.findUniqueOrThrow({ where: { id: claim.id } });
      const message = await notifications.prepare(claim.id, claim.claimToken);
      if (record.type === 'HOUSEKEEPING_DAILY' && record.userId === sessions.HOUSEKEEPER!.id) daily = message!.text;
      if (message) await notifications.finish(claim.id, claim.claimToken, { messageId: String(i + 1) });
    }
    expect(daily).toContain('1-xona'); expect(daily).toContain('3-xona — 1 kishi · hali band'); expect(daily).toContain('2-xona — 1 kishi'); expect(daily).not.toContain('SECRET');
  });
  it('missed-job recovery creates only today and retries failed jobs safely', async () => {
    await stay(); const spy = vi.spyOn(breakfast, 'generate').mockRejectedValueOnce(new Error('failure'));
    await expect(automation.recover(at('10:00'))).rejects.toThrow(); expect((await setup.db.scheduledJobRun.findFirstOrThrow()).status).toBe('FAILED'); spy.mockRestore();
    await automation.recover(at('10:00')); await automation.recover(at('10:01'));
    expect(await setup.db.scheduledJobRun.count()).toBe(2); expect(await setup.db.breakfastReportSnapshot.count()).toBe(1); expect((await setup.db.breakfastReportSnapshot.findFirstOrThrow()).delayed).toBe(true);
  });
  it('checkout creates one durable manager alert and assignment queues the eligible full-task recipient', async () => {
    const s = await stay(); await checkout(s.id); await checkout(s.id); expect(await setup.db.notification.count({ where: { type: 'UNASSIGNED_CLEANING_ALERT' } })).toBe(2);
    await link(); const t = await setup.db.cleaningTask.findFirstOrThrow(); await app.get(HousekeepingService).assign(t.id, sessions.HOUSEKEEPER!.id, sessions.ADMIN!.id); await app.get(HousekeepingService).assign(t.id, sessions.HOUSEKEEPER!.id, sessions.ADMIN!.id);
    expect(await setup.db.notification.count({ where: { type: 'NEW_FULL_CLEANING' } })).toBe(1); expect(await setup.db.notification.count({ where: { type: 'UNASSIGNED_CLEANING_ALERT', resolvedAt: null } })).toBe(0);
  });
  it('checkout failure rolls back its logical notification event too', async () => {
    const s = await stay(); await setup.db.$executeRawUnsafe(`CREATE FUNCTION fail_outbox_audit() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'STAY_CHECKED_OUT' THEN RAISE EXCEPTION 'failure'; END IF; RETURN NEW; END $$`); await setup.db.$executeRawUnsafe(`CREATE TRIGGER fail_outbox_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_outbox_audit()`);
    try { expect((await checkout(s.id)).status).toBeGreaterThanOrEqual(400); expect(await setup.db.notification.count()).toBe(0); }
    finally { await setup.db.$executeRawUnsafe('DROP TRIGGER fail_outbox_audit ON "AuditLog"'); await setup.db.$executeRawUnsafe('DROP FUNCTION fail_outbox_audit()'); }
  });
  it('delivery claims serialize, successful acknowledgments are idempotent and history remains', async () => {
    await link('CHEF'); await automation.run('BREAKFAST', at('04:00')); const claims = (await Promise.all([notifications.claim(), notifications.claim()])).flat(); expect(claims).toHaveLength(1);
    const claim = claims[0]!; const message = await notifications.prepare(claim.id, claim.claimToken); expect(message!.telegramUserId).toBe('101'); expect(message!.text).toContain('04:00');
    await notifications.finish(claim.id, claim.claimToken, { messageId: '123' }); expect((await notifications.finish(claim.id, claim.claimToken, { messageId: '123' })).accepted).toBe(false);
    expect((await setup.db.notification.findUniqueOrThrow({ where: { id: claim.id } }))).toMatchObject({ status: 'SENT', externalMessageId: '123', attempts: 1 }); expect((await notifications.list({}, sessions.ADMIN!.id)).total).toBe(1);
  });
  it('revoked/relinked user cannot receive queued old-link messages', async () => {
    await link('CHEF'); await automation.run('BREAKFAST', at('04:00')); await telegram.revoke(sessions.CHEF!.id, sessions.ADMIN!.id); await link('CHEF', 102n);
    const claim = (await notifications.claim())[0]!; expect(await notifications.prepare(claim.id, claim.claimToken)).toBeNull(); expect((await setup.db.notification.findUniqueOrThrow({ where: { id: claim.id } })).status).toBe('FAILED');
  });
  it('does not send reassigned tasks to their previous employee', async () => {
    await link(); const t = await task(); await app.get(HousekeepingService).assign(t.id, sessions.WORKER2!.id, sessions.ADMIN!.id);
    const claim = (await notifications.claim())[0]!; expect(await notifications.prepare(claim.id, claim.claimToken)).toBeNull();
  });
  it('temporary failure backs off, bounded attempts fail and stale lease acknowledgments are fenced', async () => {
    await link('CHEF'); await automation.run('BREAKFAST', at('04:00')); let claim = (await notifications.claim(at('10:00')))[0]!;
    await notifications.finish(claim.id, claim.claimToken, { error: 'TELEGRAM_RATE_LIMIT', retryAfter: 60 }, at('10:00')); expect(await notifications.claim(at('10:00'))).toEqual([]);
    claim = (await notifications.claim(at('10:02')))[0]!; const old = claim.claimToken;
    claim = (await notifications.claim(at('10:05')))[0]!; expect(claim.claimToken).not.toBe(old); expect((await notifications.finish(claim.id, old, { messageId: '55' })).accepted).toBe(false);
    await notifications.finish(claim.id, claim.claimToken, { error: 'TELEGRAM_BLOCKED', permanent: true }); expect((await setup.db.notification.findUniqueOrThrow({ where: { id: claim.id } })).status).toBe('FAILED');
  });
  it('stops failed daily jobs after five durable attempts', async () => {
    const spy = vi.spyOn(breakfast, 'generate').mockRejectedValue(new Error('failure'));
    try {
      for (let i = 0; i < 5; i++) await expect(automation.run('BREAKFAST', at('10:00'))).rejects.toThrow();
      expect(await automation.run('BREAKFAST', at('10:01'))).toMatchObject({ exhausted: true });
      expect((await setup.db.scheduledJobRun.findFirstOrThrow()).attempts).toBe(5);
    } finally { spy.mockRestore(); }
  });
  it('stops delivery retries after five attempts and preserves a permanent failure record', async () => {
    await link('CHEF'); await automation.run('BREAKFAST', at('04:00'));
    let id = '';
    for (let i = 0; i < 5; i++) {
      const clock = new Date(at('10:00').getTime() + i * 180000);
      const claim = (await notifications.claim(clock))[0]!; id = claim.id;
      await notifications.finish(claim.id, claim.claimToken, { error: 'DELIVERY_UNCERTAIN' }, clock);
    }
    expect(await notifications.claim(at('12:00'))).toEqual([]);
    expect(await setup.db.notification.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'FAILED', attempts: 5 });
  });
  it('excludes historical staff-room registration even if its actual interval covers breakfast', async () => {
    const guest = await setup.db.guest.create({ data: { firstName: 'Staff', lastName: 'Only', nationality: 'UZ', passportSeries: 'STAFF', passportNumber: 'staff' } });
    await setup.db.stay.create({ data: { roomId: rooms[9]!, actualCheckIn: at('01:00'), plannedCheckIn: at('01:00'), plannedCheckOut: after(1), actualCheckOut: at('10:00'), status: 'CHECKED_OUT', nightlyRate: 0n, totalAmount: 0n, guests: { create: { guestId: guest.id, isPrimary: true } } } });
    expect((await breakfast.calculate(at('04:00'))).guestCount).toBe(0);
  });
  it('bounds startup failure when Redis is unavailable and closes its connection', async () => {
    const probe = createServer(); await new Promise<void>(done => probe.listen(0, '127.0.0.1', done));
    const address = probe.address(); if (!address || typeof address === 'string') throw new Error('Test port unavailable');
    await new Promise<void>(done => probe.close(() => done()));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try { await expect(startWorker(`redis://127.0.0.1:${address.port}`, internalClient(url, secret), { sendMessage: vi.fn() } as unknown as Pick<Api, 'sendMessage'>, `test-unavailable-${randomBytes(8).toString('hex')}`)).rejects.toThrow('QUEUE_STARTUP_FAILED'); }
    finally { log.mockRestore(); }
  }, 30000);
  it('registers stable restart-safe BullMQ schedules with timezone and bounded retries', async () => {
    const upsertJobScheduler = vi.fn().mockResolvedValue(undefined);
    await registerSchedules({ upsertJobScheduler }); await registerSchedules({ upsertJobScheduler });
    expect(upsertJobScheduler).toHaveBeenCalledWith('hotelos-breakfast', { pattern: '0 0 4 * * *', tz: 'Asia/Tashkent' }, expect.objectContaining({ opts: expect.objectContaining({ attempts: 5 }) }));
    expect(upsertJobScheduler).toHaveBeenCalledWith('hotelos-housekeeping', { pattern: '0 0 4 * * *', tz: 'Asia/Tashkent' }, expect.anything());
    expect(new Set(upsertJobScheduler.mock.calls.map(args => args[0])).size).toBe(4);
  });
  it('mock Telegram delivery uses real claims and persists success without live messages', async () => {
    await link('CHEF'); await automation.run('BREAKFAST', at('04:00')); const sendMessage = vi.fn().mockResolvedValue({ message_id: 44 });
    await deliverOutbox(internalClient(url, secret), { sendMessage } as unknown as Pick<Api, 'sendMessage'>); expect(sendMessage).toHaveBeenCalledOnce(); expect((await setup.db.notification.findFirstOrThrow()).status).toBe('SENT'); expect((await notifications.summary(sessions.ADMIN!.id)).lastSuccessfulNotification?.sentAt).toEqual(expect.any(Date));
    await deliverOutbox(internalClient(url, secret), { sendMessage } as unknown as Pick<Api, 'sendMessage'>); expect(sendMessage).toHaveBeenCalledOnce();
  });

  it.each([429, 403, 0])('classifies Telegram transport failure %s without persisting raw errors', async code => {
    await link('CHEF'); await automation.run('BREAKFAST', at('04:00'));
    const error = code ? new GrammyError('private transport detail', { ok: false, error_code: code, description: 'private secret', parameters: { retry_after: 60 } }, 'sendMessage', {}) : new Error('private secret');
    const sendMessage = vi.fn().mockRejectedValue(error);
    const before = Date.now();
    await deliverOutbox(internalClient(url, secret), { sendMessage } as unknown as Pick<Api, 'sendMessage'>);
    const row = await setup.db.notification.findFirstOrThrow();
    expect(row.status).toBe(code === 403 ? 'FAILED' : 'PENDING');
    expect(row.lastError).not.toContain('secret');
    if (code === 429) expect(row.nextAttemptAt!.getTime()).toBeGreaterThanOrEqual(before + 60000);
  });
  it('recovers an ambiguous accepted Telegram send after lease expiry with documented duplicate risk', async () => {
    await link('CHEF'); await automation.run('BREAKFAST', at('04:00'));
    const original = internalClient(url, secret);
    const lostAck: InternalCall = async <T>(path: string, body: unknown) => { if (path === 'outbox/finish') throw new Error('acknowledgment unavailable'); return original<T>(path, body); };
    const sendMessage = vi.fn().mockResolvedValue({ message_id: 44 });
    await expect(deliverOutbox(lostAck, { sendMessage } as unknown as Pick<Api, 'sendMessage'>)).rejects.toThrow();
    expect((await setup.db.notification.findFirstOrThrow()).status).toBe('SENDING');
    await setup.db.notification.updateMany({ data: { claimedAt: new Date(Date.now() - 121000) } });
    await deliverOutbox(original, { sendMessage } as unknown as Pick<Api, 'sendMessage'>);
    expect(sendMessage).toHaveBeenCalledTimes(2); expect((await setup.db.notification.findFirstOrThrow()).status).toBe('SENT');
  });
  it('V2 both roles share a frozen 04:00 count regardless of job order and later arrivals', async () => {
    await link('CHEF', 101n); await link('HOUSEKEEPER', 102n); await stay(1, 2, at('12:00'));
    await automation.run('HOUSEKEEPING', at('04:00')); await stay(2, 1); await automation.run('BREAKFAST', at('05:00'));
    const snapshot = await breakfast.daily(); expect(snapshot!.guestCount).toBe(2); expect((await breakfast.calculate(at('05:00'))).guestCount).toBe(3);
    const chef = await setup.db.notification.findFirstOrThrow({ where: { type: 'BREAKFAST_DAILY' } });
    const worker = await setup.db.notification.findFirstOrThrow({ where: { type: 'HOUSEKEEPING_DAILY', userId: sessions.HOUSEKEEPER!.id } });
    await setup.db.notification.updateMany({ where: { id: { in: [chef.id, worker.id] } }, data: { status: 'SENDING', claimToken: '11111111-1111-4111-8111-111111111111' } });
    const a = await notifications.prepare(chef.id, '11111111-1111-4111-8111-111111111111'); const b = await notifications.prepare(worker.id, '11111111-1111-4111-8111-111111111111');
    expect(a!.text).toContain('2 kishiga'); expect(a!.text).not.toContain('1-xona'); expect(b!.text).toContain('Jami mehmonlar: 2'); expect(b!.text).toContain('1-xona — 2 kishi'); expect(b!.text).not.toContain('2-xona');
    expect(await setup.db.breakfastReportSnapshot.count()).toBe(1);
  });
  it('V2 chef HTTP and bot report responses expose counts without room or personal details', async () => {
    await stay(1, 2); await link('CHEF'); await breakfast.generate(today, at('04:00'));
    for (const result of [(await botCall('breakfast')).body, (await call('/breakfast/current', 'GET', undefined, 'CHEF')).body, (await call('/breakfast/daily', 'GET', undefined, 'CHEF')).body]) {
      expect(JSON.stringify(result)).not.toMatch(/roomCounts|plannedCheckOut|passport|Private/);
    }
  });
  it('V2 current one-night/final-day/overdue classification stays planned until actual checkout', async () => {
    await link(); const one = await stay(1, 2, at('12:00')); const four = await stay(2, 1, after(3));
    const report = await app.get(StaffReportsService).overview(sessions.HOUSEKEEPER!.id);
    expect(report.guestCount).toBe(3); expect(report.plannedFull.map(r => r.room)).toContain(1); expect(report.continuing.map(r => r.room)).toContain(2);
    await setup.db.stay.update({ where: { id: four.id }, data: { plannedCheckOut: at('12:00') } });
    const finalDay = await app.get(StaffReportsService).overview(sessions.HOUSEKEEPER!.id); expect(finalDay.plannedFull.map(r => r.room)).toEqual([1, 2]);
    expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } })).occupancy).toBe('OCCUPIED'); expect(await setup.db.cleaningTask.count({ where: { stayId: one.id, type: 'FULL_CLEANING' } })).toBe(0);
  });
  it('V2 bot refresh recalculates an extended stay and preserves the historical snapshot', async () => {
    await link(); const s = await stay(1, 1, at('12:00')); await breakfast.generate(today, at('04:00'));
    expect((await botCall('overview')).body.report.plannedFull.map((r: { room: number }) => r.room)).toContain(1);
    const departureDate = hotelDate(after(3)); expect((await call(`/stays/${s.id}`, 'PATCH', { departureDate })).status).toBe(200);
    const current = (await botCall('overview')).body.report; expect(current.plannedFull).toHaveLength(0); expect(current.continuing.map((r: { room: number }) => r.room)).toContain(1);
    expect(await setup.db.cleaningTask.count({ where: { stayId: s.id, type: 'LIGHT_CLEANING' } })).toBe(1); expect((await breakfast.daily())!.guestCount).toBe(1);
  });
  it('V2 early checkout immediately creates one assigned notification with a task button', async () => {
    process.env.HOUSEKEEPING_AUTO_ASSIGN_SINGLE = 'true';
    try {
      await setup.db.user.update({ where: { id: sessions.WORKER2!.id }, data: { active: false } }); await link(); const s = await stay(3, 1, after(4));
      expect((await checkout(s.id)).status).toBe(201); const t = await setup.db.cleaningTask.findFirstOrThrow({ where: { stayId: s.id } }); expect(t.assignedToId).toBe(sessions.HOUSEKEEPER!.id);
      const claim = (await notifications.claim())[0]!; const message = await notifications.prepare(claim.id, claim.claimToken); expect(message!.reply_markup!.inline_keyboard[0]![0]!.callback_data).toBe(`start:${t.id}`);
      expect((await botCall('start', '101', { id: t.id })).body.status).toBe('IN_PROGRESS'); expect((await botCall('complete', '101', { id: t.id })).body.status).toBe('COMPLETED');
      expect(await setup.db.room.findUniqueOrThrow({ where: { id: rooms[3] } })).toMatchObject({ occupancy: 'VACANT', cleanliness: 'CLEAN' });
      expect((await botCall('tasks', '101', { status: 'COMPLETED' })).body.items.map((t: { id: string }) => t.id)).toContain(t.id);
    } finally { delete process.env.HOUSEKEEPING_AUTO_ASSIGN_SINGLE; }
  });
  it('V2 explicit single-housekeeper policy never randomly assigns among multiple employees', async () => {
    process.env.HOUSEKEEPING_AUTO_ASSIGN_SINGLE = 'true';
    try { const s = await stay(); await checkout(s.id); expect((await setup.db.cleaningTask.findFirstOrThrow({ where: { stayId: s.id } })).assignedToId).toBeNull(); }
    finally { delete process.env.HOUSEKEEPING_AUTO_ASSIGN_SINGLE; }
  });
  it('V2 maintenance tasks remain visible as blocked but are excluded from actionable reports', async () => {
    await link(); const s = await stay(); await checkout(s.id); const t = await setup.db.cleaningTask.findFirstOrThrow({ where: { stayId: s.id } }); await app.get(HousekeepingService).assign(t.id, sessions.HOUSEKEEPER!.id, sessions.ADMIN!.id);
    await call(`/rooms/${s.roomId}`, 'PATCH', { occupancy: 'OUT_OF_SERVICE', restrictionReason: 'Taʼmirlash' });
    const report = (await botCall('overview')).body.report; expect(report.fullCleaning).toHaveLength(0); expect(report.blocked).toHaveLength(1);
    expect((await botCall('start', '101', { id: t.id })).status).toBe(409); expect((await setup.db.room.findUniqueOrThrow({ where: { id: s.roomId } })).occupancy).toBe('OUT_OF_SERVICE');
  });
  it('V2 delayed shared reports are labeled honestly and repeated recovery stays deduplicated', async () => {
    await link('CHEF'); await stay(1, 2); await automation.recover(at('07:00')); await automation.recover(at('09:00'));
    expect(await setup.db.scheduledJobRun.count()).toBe(2); expect(await setup.db.notification.count({ where: { type: 'BREAKFAST_DAILY' } })).toBe(1);
    const report = await breakfast.daily(); expect(report!.snapshotAt).toEqual(at('07:00')); expect(report!.delayed).toBe(true);
    const claim = (await notifications.claim())[0]!; expect((await notifications.prepare(claim.id, claim.claimToken))!.text).toContain('kechiktirilgan');
  });
  it('V2 full-cleaning overview requires dirty or cleaning state as well as a valid stay', async () => {
    await link(); const s = await stay(); await checkout(s.id); const t = await setup.db.cleaningTask.findFirstOrThrow({ where: { stayId: s.id } }); await app.get(HousekeepingService).assign(t.id, sessions.HOUSEKEEPER!.id, sessions.ADMIN!.id);
    expect((await app.get(StaffReportsService).overview(sessions.HOUSEKEEPER!.id)).fullCleaning).toHaveLength(1);
    await setup.db.room.update({ where: { id: s.roomId }, data: { cleanliness: 'CLEAN' } });
    expect((await app.get(StaffReportsService).overview(sessions.HOUSEKEEPER!.id)).fullCleaning).toHaveLength(0);
  });
  it('V2 even a short missed-job recovery is explicitly labeled delayed', async () => {
    await stay(); await automation.recover(at('04:01')); expect((await breakfast.daily())!.delayed).toBe(true); expect((await breakfast.daily())!.snapshotAt).toEqual(at('04:01'));
  });
  it('V2 stale daily chef outbox records are suppressed after prolonged downtime', async () => {
    await link('CHEF'); await automation.run('BREAKFAST', at('04:00')); const row = await setup.db.notification.findFirstOrThrow({ where: { type: 'BREAKFAST_DAILY' } });
    await setup.db.notification.update({ where: { id: row.id }, data: { payload: { date: '2000-01-01' } } });
    const claim = (await notifications.claim())[0]!; expect(await notifications.prepare(claim.id, claim.claimToken)).toBeNull(); expect(await setup.db.notification.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: 'FAILED', lastError: 'STALE_DAILY_PLAN' });
  });
  it('V2 report chunks honor Telegram size boundaries without splitting surrogate pairs', () => {
    const text = ('Xona maʼlumotlari ☀️\n').repeat(800); const parts = telegramChunks(text); expect(parts.length).toBeGreaterThan(1); expect(parts.every(part => part.length <= 3500 && !/[\uD800-\uDBFF]$/.test(part))).toBe(true);
  });
  const info = { id: 99999, is_bot: true as const, first_name: 'HotelOS', username: 'hotelos_test_bot', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false, has_topics_enabled: false, allows_users_to_create_topics: false, can_manage_bots: false, supports_join_request_queries: false };
  function mockBot() {
    const bot = createBot('99999:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijk', internalClient(url, secret), { botInfo: info });
    const sent: { text?: string; reply_markup?: unknown }[] = [];
    // grammY's documented transformer boundary mocks Telegram only, not HotelOS services.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    bot.api.config.use(async (_previous, method, payload) => { if (method === 'sendMessage') sent.push(payload as typeof sent[number]); return { ok: true, result: method === 'sendMessage' ? { message_id: sent.length, date: 1, chat: { id: 101, type: 'private' }, text: '' } : true } as any; });
    return { bot, sent };
  }
  let updateId = 1;
  async function message(bot: Bot, text: string, id = 101, group = false) {
    await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: 1, from: { id, is_bot: false, first_name: 'Test' }, chat: group ? { id: -1, type: 'group', title: 'Group' } : { id, type: 'private', first_name: 'Test' }, text, ...(text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0]!.length }] } : {}) } } as Update);
  }
  async function callback(bot: Bot, data: string, id = 101) { await bot.handleUpdate({ update_id: updateId++, callback_query: { id: String(updateId), from: { id, is_bot: false, first_name: 'Test' }, chat_instance: 'test', data, message: { message_id: 1, date: 1, chat: { id, type: 'private', first_name: 'Test' }, text: 'Task' } } } as Update); }
  it('V2 grammY chef menu contains required simple actions without room disclosures', async () => {
    await link('CHEF'); await stay(1, 2); const { bot, sent } = mockBot(); await message(bot, '/start'); const text = JSON.stringify(sent.at(-1));
    expect(text).toContain('🍳 Bugungi nonushta'); expect(text).toContain('🔄 Mehmonlar sonini yangilash'); expect(text).toContain('ℹ️ Yordam'); await callback(bot, 'breakfast'); expect(sent.at(-1)!.text).toContain('2 kishiga'); expect(sent.at(-1)!.text).not.toContain('1-xona');
  });
  it('V2 grammY housekeeper overview, category and completed menus use authoritative records', async () => {
    await link(); const t = await task(); const { bot, sent } = mockBot(); await message(bot, '/start'); const menu = JSON.stringify(sent.at(-1));
    for (const label of ['📊 Bugungi hisobot', '🔴 To‘liq tozalash', '🟡 Yengil tozalash', '🟢 Tozalangan xonalar', '🚪 Mehmon ketganini bildirish', '🔄 Yangilash', 'ℹ️ Yordam']) expect(menu).toContain(label);
    await callback(bot, 'overview'); expect(sent.at(-1)!.text).toContain('Jami mehmonlar: 1'); await callback(bot, 'light:1'); expect(JSON.stringify(sent.at(-1))).toContain(`start:${t.id}`);
    await callback(bot, `start:${t.id}`); await callback(bot, `complete:${t.id}`); await callback(bot, 'done:1'); expect(sent.at(-1)!.text).toContain('✅ Tozalandi');
  });
  it('real grammY onboarding/link/menu/task callbacks execute Phase4 services', async () => {
    const t = await task(); const code = await telegram.generate(sessions.HOUSEKEEPER!.id, sessions.ADMIN!.id); const { bot, sent } = mockBot();
    await message(bot, '/start'); expect(sent.at(-1)!.text).toContain('bir martalik'); await message(bot, code.code); expect(sent.at(-1)!.text).toContain('ulandi');
    await message(bot, '/today'); expect(JSON.stringify(sent.at(-1))).toContain(`start:${t.id}`);
    await callback(bot, `start:${t.id}`); await callback(bot, `complete:${t.id}`); expect((await setup.db.cleaningTask.findUniqueOrThrow({ where: { id: t.id } })).status).toBe('COMPLETED');
    await callback(bot, 'rooms'); const s = await setup.db.stay.findFirstOrThrow(); await callback(bot, `report:${s.id}`); expect(sent.at(-1)!.text).toContain('Hozircha xona band');
    await message(bot, '/logout'); expect(sent.at(-1)!.text).toContain('Web login va parolingiz o‘zgarmadi'); await message(bot, '/today'); expect(sent.at(-1)!.text).toContain('Ulanish faol emas');
  });
  it('real grammY chef current report updates; private-chat enforcement and malformed callbacks fail safely', async () => {
    await link('CHEF'); await stay(1, 2); const { bot, sent } = mockBot(); await message(bot, '/breakfast'); expect(sent.at(-1)!.text).toContain('2 kishiga');
    await stay(2); await message(bot, '/today'); expect(sent.at(-1)!.text).toContain('3 kishiga');
    const length = sent.length; await message(bot, '/today', 101, true); expect(sent).toHaveLength(length);
    await callback(bot, 'start:forged'); expect(sent).toHaveLength(length); await message(bot, '/help'); expect(JSON.stringify(sent.at(-1))).not.toContain('rooms');
    for (const forbidden of ['SECRET', 'passport', 'Private', '100000']) expect(JSON.stringify(sent)).not.toContain(forbidden);
  });
});
