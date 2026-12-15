import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../apps/api/src/app';
import { csrfToken, hashToken, newToken } from '../apps/api/src/security';
import { testDatabase } from './support/database';
import { seedHotel } from '../prisma/seed';

describe('Guest room association and dismissal regression on native PostgreSQL', () => {
  let setup: Awaited<ReturnType<typeof testDatabase>>; let app: INestApplication; let url: string; let cookie: string; let csrf: string; let actorId: string;
  // The endpoint contracts are asserted below; this helper accepts their heterogeneous JSON shapes.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function call(path: string, method = 'GET', body?: unknown): Promise<{ status: number; body: any }> {
    const response = await fetch(url + path, { method, headers: { cookie, origin: 'http://localhost:3000', 'content-type': 'application/json', 'x-csrf-token': csrf }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  const guest = () => call('/guests', 'POST', { firstName: 'Dilnoza', lastName: 'Sinov', nationality: 'UZ', passportSeries: 'TEST', passportNumber: randomUUID() .slice(0, 24) });
  beforeAll(async () => {
    setup = await testDatabase(); await seedHotel(setup.db);
    const user = await setup.db.user.create({ data: { username: 'bugfix_admin', role: 'ADMIN', passwordHash: 'test-session-only' } }); actorId = user.id;
    const token = newToken(); cookie = `hotelos_session=${token}`; csrf = csrfToken(token);
    await setup.db.authSession.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600000) } });
    app = await createApp(setup.db); await app.listen(0, '127.0.0.1'); url = await app.getUrl();
  }, 60000);
  beforeEach(async () => {
    await setup.db.$executeRawUnsafe('TRUNCATE "Notification", "AuditLog", "CheckoutReport", "CleaningTask", "Payment", "StayGuest", "Stay", "Guest" CASCADE');
    await setup.db.room.updateMany({ where: { sellable: true }, data: { occupancy: 'VACANT', cleanliness: 'CLEAN', nightlyRate: 100000n } });
  });
  afterAll(async () => { await app?.close(); await setup?.close(); });
  async function checkIn(count = 1) {
    const room = await setup.db.room.findUniqueOrThrow({ where: { number: 18 } }); const people = [];
    for (let i = 0; i < count; i++) people.push((await guest()).body);
    const input = { roomId: room.id, guestIds: people.map(person => person.id), primaryGuestId: people[0].id, departureDate: '2030-12-01' };
    const result = await call('/stays/check-in', 'POST', input); expect(result.status).toBe(201); return { room, people, input, stay: result.body };
  }
  it('profile-only creation leaves every room vacant and exposes no fabricated active association', async () => {
    const person = await guest(); expect(person.status).toBe(201); expect((await call('/guests')).body.items[0].stays).toEqual([]);
    expect(await setup.db.stay.count()).toBe(0); expect(await setup.db.room.count({ where: { occupancy: 'OCCUPIED' } })).toBe(0);
  });
  it('links every registered person to the same real occupied room in guest list, history, room grid and stay', async () => {
    const { room, people, stay } = await checkIn(2);
    const list = (await call('/guests')).body.items;
    for (const person of people) { expect(list.find((item: { id: string }) => item.id === person.id).stays[0].stay.room.number).toBe(18); expect((await call(`/guests/${person.id}`)).body.stays[0].stay.id).toBe(stay.id); }
    const grid = (await call('/rooms')).body.find((item: { id: string }) => item.id === room.id); expect(grid.occupancy).toBe('OCCUPIED'); expect(grid.stays[0].guests).toHaveLength(2); expect(JSON.stringify(grid.stays)).not.toContain('passportNumber');
    expect((await call(`/stays/${stay.id}`)).body.room.number).toBe(18);
  });
  it('has no active-stay cancellation endpoint and preserves the original stay, occupancy and audit history', async () => {
    const { stay } = await checkIn(); const before = await setup.db.auditLog.count();
    expect((await call(`/stays/${stay.id}/cancel`, 'POST', { confirm: true })).status).toBe(404);
    expect((await call(`/stays/${stay.id}`, 'PATCH', { status: 'CANCELLED' })).status).toBe(400);
    expect((await call(`/stays/${stay.id}`)).body.status).toBe('ACTIVE'); expect(await setup.db.auditLog.count()).toBe(before);
  });
  it('rejects occupied and staff rooms with actionable messages without creating another stay', async () => {
    const { input } = await checkIn(); expect((await call('/stays/check-in', 'POST', input)).body.message).toContain('Boshqa bo‘sh xonani');
    const staff = await setup.db.room.findUniqueOrThrow({ where: { number: 9 } }); expect((await call('/stays/check-in', 'POST', { ...input, roomId: staff.id })).body.message).toContain('Xodimlar xonasi'); expect(await setup.db.stay.count()).toBe(1);
  });
  it('guest editing preserves linked stay, payment and audits and rejects duplicate passports', async () => {
    const { people, stay } = await checkIn(); const person = people[0]; const second = (await guest()).body;
    const payment = await call('/payments', 'POST', { stayId: stay.id, amount: '10000', method: 'CASH', idempotencyKey: randomUUID() }); expect(payment.status).toBe(201);
    const body = { firstName: person.firstName, lastName: person.lastName, nationality: person.nationality, passportSeries: person.passportSeries, passportNumber: person.passportNumber, phone: '+998001234567' };
    expect((await call(`/guests/${person.id}`, 'PATCH', body)).status).toBe(200); expect((await call(`/guests/${person.id}`, 'PATCH', { ...body, firstName: '' })).status).toBe(400);
    expect((await call(`/guests/${person.id}`, 'PATCH', { ...body, passportNumber: second.passportNumber })).status).toBe(409);
    expect(await setup.db.payment.count()).toBe(1); expect(await setup.db.stayGuest.count({ where: { guestId: person.id, stayId: stay.id } })).toBe(1);
    expect(await setup.db.auditLog.count({ where: { actorId, action: 'GUEST_UPDATED' } })).toBe(1);
  });
  it('overdue remains occupied, explicit checkout preserves payments and produces exactly one full task on retry', async () => {
    const { stay, room } = await checkIn(); await setup.db.stay.update({ where: { id: stay.id }, data: { plannedCheckIn: new Date(Date.now() - 2 * 86400000), actualCheckIn: new Date(Date.now() - 2 * 86400000), plannedCheckOut: new Date(Date.now() - 86400000) } });
    expect((await call(`/rooms/${room.id}`)).body.occupancy).toBe('OCCUPIED');
    await call('/payments', 'POST', { stayId: stay.id, amount: '10000', method: 'CASH', idempotencyKey: randomUUID() });
    const account = (await call(`/stays/${stay.id}/payments`)).body;
    const input = { confirm: true, acknowledgeUnpaid: true, expectedTotalAmount: account.billing.totalAmount, expectedPaidAmount: account.billing.paidAmount };
    expect((await call(`/stays/${stay.id}/check-out`, 'POST', input)).status).toBe(201); expect((await call(`/stays/${stay.id}/check-out`, 'POST', input)).status).toBe(201);
    expect(await setup.db.cleaningTask.count({ where: { stayId: stay.id, type: 'FULL_CLEANING' } })).toBe(1); expect(await setup.db.payment.count()).toBe(1);
    expect((await call(`/rooms/${room.id}`)).body).toMatchObject({ occupancy: 'VACANT', cleanliness: 'DIRTY' });
  });
});
