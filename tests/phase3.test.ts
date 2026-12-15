import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../apps/api/src/app';
import { hashPassword } from '../apps/api/src/auth';
import { csrfToken, hashToken, newToken } from '../apps/api/src/security';
import { hotelDate, hotelDay } from '../apps/api/src/hotel-time';
import { seedHotel } from '../prisma/seed';
import { testDatabase } from './support/database';

describe('Phase 3 native PostgreSQL HTTP workflows', () => {
  let setup: Awaited<ReturnType<typeof testDatabase>>;
  let app: INestApplication;
  let url: string;
  type Session = { cookie: string; csrf: string; id: string };
  const sessions: Record<string, Session> = {};
  const stays: Record<string, string> = {};
  const rooms: Record<number, string> = {};
  const people: Record<string, string[]> = {};
  const paymentKey = randomUUID();
  const tomorrow = () => hotelDate(hotelDay().end);
  async function request(path: string, method = 'GET', body?: unknown, role = 'ADMIN') {
    const session = sessions[role]!;
    const response = await fetch(`${url}${path}`, { method, headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', cookie: session.cookie, 'x-csrf-token': session.csrf }, body: body === undefined ? undefined : JSON.stringify(body) });
    // Each endpoint's runtime contract is asserted below.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const payload: any = await response.json();
    return { status: response.status, body: payload };
  }
  async function guest() {
    return setup.db.guest.create({ data: { firstName: 'Sinov', lastName: 'Phase3', passportSeries: 'TEST', passportNumber: randomBytes(8).toString('hex'), nationality: 'UZ' } });
  }
  async function checkIn(roomNumber: number, count = 1, departureDate = tomorrow()) {
    const guests = await Promise.all(Array.from({ length: count }, () => guest()));
    const result = await request('/stays/check-in', 'POST', { roomId: rooms[roomNumber], guestIds: guests.map(person => person.id), primaryGuestId: guests[0]!.id, departureDate }, 'RECEPTIONIST');
    expect(result.status).toBe(201);
    people[result.body.id] = guests.map(person => person.id);
    return result.body.id as string;
  }
  const pay = (stayId: string, amount: string, method = 'CASH', idempotencyKey = randomUUID(), role = 'RECEPTIONIST') => request('/payments', 'POST', { stayId, amount, method, idempotencyKey }, role);
  async function confirmation(stayId: string, acknowledgeUnpaid = false) {
    const detail = (await request(`/stays/${stayId}/payments`)).body;
    return { confirm: true, acknowledgeUnpaid, expectedTotalAmount: detail.billing.totalAmount as string, expectedPaidAmount: detail.billing.paidAmount as string };
  }
  beforeAll(async () => {
    setup = await testDatabase();
    await seedHotel(setup.db);
    await setup.db.room.updateMany({ data: { nightlyRate: 100000n } });
    for (const room of await setup.db.room.findMany()) rooms[room.number] = room.id;
    const passwordHash = await hashPassword(randomBytes(24).toString('hex'));
    for (const role of ['ADMIN', 'RECEPTIONIST', 'CHEF', 'HOUSEKEEPER'] as const) {
      const user = await setup.db.user.create({ data: { username: role.toLowerCase(), role, passwordHash } });
      const token = newToken();
      await setup.db.authSession.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600000) } });
      sessions[role] = { id: user.id, cookie: `hotelos_session=${token}`, csrf: csrfToken(token) };
    }
    app = await createApp(setup.db);
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
    stays.today = await checkIn(1, 2);
    stays.overdue = await checkIn(2);
    const future = hotelDate(new Date(hotelDay().end.getTime() + 86400000));
    stays.continuing = await checkIn(15, 3, future);
    const oldArrival = new Date(hotelDay().start.getTime() - 2 * 86400000);
    await setup.db.stay.update({ where: { id: stays.today }, data: { plannedCheckIn: oldArrival, actualCheckIn: oldArrival, plannedCheckOut: new Date(`${hotelDate()}T12:00:00+05:00`) } });
    await setup.db.stay.update({ where: { id: stays.overdue }, data: { plannedCheckIn: oldArrival, actualCheckIn: oldArrival, plannedCheckOut: new Date(hotelDay().start.getTime() - 86400000 + 12 * 3600000) } });
  }, 60000);
  afterAll(async () => { if (app) await app.close(); if (setup) await setup.close(); });

  it('computes room KPIs, six individual guests, stayovers and outstanding balances from database state', async () => {
    const result = await request('/dashboard/summary', 'GET', undefined, 'RECEPTIONIST');
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ totalRooms: 22, sellableRooms: 21, occupiedRooms: 3, vacantRooms: 18, readyRooms: 18, dirtyRooms: 0, currentGuests: 6, stayingGuests: 3, expectedCheckouts: 1, outstandingBalance: '400000', unpaidStays: 3, timezone: 'Asia/Tashkent' });
    expect(result.body.overdueDepartures).toBe(1 + Number(new Date(result.body.asOf) >= new Date(`${hotelDate()}T12:00:00+05:00`)));
  });
  it('paginates today departures and continuing stays with counts, prices and primary guests', async () => {
    const departures = await request('/dashboard/departures?pageSize=1');
    expect(departures.body.total).toBe(1);
    expect(departures.body.items[0]).toMatchObject({ id: stays.today, guestCount: 2, paymentStatus: 'UNPAID', remainingBalance: '100000' });
    const continuing = await request('/dashboard/stayovers');
    expect(continuing.body.items[0]).toMatchObject({ id: stays.continuing, guestCount: 3, remainingNights: 2, room: { cleanliness: 'CLEAN' } });
    expect((await request('/dashboard/departures?search=9999999999999999999999999')).status).toBe(200);
  });
  it('shows overdue and unavailable alerts without automatically releasing rooms or closing stays', async () => {
    const alerts = await request('/dashboard/alerts?type=OVERDUE&pageSize=1');
    expect(alerts.status).toBe(200);
    expect(alerts.body.items[0].stayId).toBe(stays.overdue);
    expect((await request(`/stays/${stays.overdue}`)).body.status).toBe('ACTIVE');
    expect((await request(`/rooms/${rooms[2]}`)).body.occupancy).toBe('OCCUPIED');
    expect((await request('/dashboard/alerts?type=UNAVAILABLE')).body.items.some((item: { roomNumber: number }) => item.roomNumber === 9)).toBe(true);
  });
  it('denies chef/housekeeper dashboard, payment history, payment creation and checkout', async () => {
    for (const role of ['CHEF', 'HOUSEKEEPER']) {
      for (const path of ['/dashboard/summary', '/dashboard/departures', '/dashboard/stayovers', '/dashboard/alerts', '/payments', `/stays/${stays.today}/payments`]) expect((await request(path, 'GET', undefined, role)).status).toBe(403);
      expect((await pay(stays.today!, '1', 'CASH', randomUUID(), role)).status).toBe(403);
      expect((await request(`/stays/${stays.today}/check-out`, 'POST', { confirm: true }, role)).status).toBe(403);
    }
  });
  it('records partial payment and deduplicates sequential and concurrent retries of one payment key', async () => {
    const result = await pay(stays.today!, '25000', 'CASH', paymentKey);
    expect(result.status).toBe(201);
    expect(result.body.billing).toMatchObject({ totalAmount: '100000', paidAmount: '25000', remainingBalance: '75000', paymentStatus: 'PARTIAL' });
    const repeats = await Promise.all([pay(stays.today!, '25000', 'CASH', paymentKey), pay(stays.today!, '25000', 'CASH', paymentKey)]);
    expect(repeats.map(value => value.body.payment.id)).toEqual([result.body.payment.id, result.body.payment.id]);
    expect(await setup.db.payment.count({ where: { idempotencyKey: paymentKey } })).toBe(1);
    expect(await setup.db.auditLog.count({ where: { action: 'PAYMENT_RECORDED', entityId: result.body.payment.id } })).toBe(1);
    expect((await pay(stays.today!, '25001', 'CASH', paymentKey)).status).toBe(409);
  });
  it('filters payment history by room, individual guest, hotel date, method and derived/transaction status', async () => {
    const query = new URLSearchParams({ roomId: rooms[1]!, guestId: people[stays.today!]![1]!, from: hotelDate(), to: hotelDate(), method: 'CASH', status: 'PARTIAL', transactionStatus: 'COMPLETED', search: 'Phase3', pageSize: '1' });
    const result = await request(`/payments?${query}`);
    expect(result.status).toBe(200);
    expect(result.body.total).toBe(1);
    expect(result.body.items[0]).toMatchObject({ amount: '25000', roomNumber: 1, paymentStatus: 'PARTIAL' });
    expect((await request('/payments?method=CARD')).body.total).toBe(0);
    expect((await request(`/stays/${stays.today}/payments?pageSize=1`)).body.billing.paidAmount).toBe('25000');
  });
  it('ignores pending/voided payments and completes a stay with a second payment', async () => {
    for (const status of ['PENDING', 'VOIDED'] as const) await setup.db.payment.create({ data: { stayId: stays.today!, recordedById: sessions.ADMIN!.id, amount: 50000n, method: 'CARD', status, idempotencyKey: randomUUID() } });
    expect((await request(`/stays/${stays.today}/payments`)).body.billing.paidAmount).toBe('25000');
    const result = await pay(stays.today!, '75000', 'CARD');
    expect(result.body.billing).toMatchObject({ paidAmount: '100000', remainingBalance: '0', paymentStatus: 'PAID', creditAmount: '0' });
    expect((await pay(stays.today!, '1')).status).toBe(409);
  });
  it('rejects invalid money/methods, changed retry payloads and silent transaction edits/deletes', async () => {
    for (const amount of ['0', '-1', '1.5', '9223372036854775808']) expect((await pay(stays.overdue!, amount)).status).toBe(400);
    expect((await pay(stays.overdue!, '1', 'BANK')).status).toBe(400);
    expect((await pay(stays.overdue!, '25000', 'CASH', paymentKey)).status).toBe(409);
    const payment = await setup.db.payment.findUniqueOrThrow({ where: { idempotencyKey: paymentKey } });
    expect((await request(`/payments/${payment.id}`, 'PATCH', { amount: '1' })).status).toBe(404);
    expect((await request(`/payments/${payment.id}`, 'DELETE')).status).toBe(404);
    expect((await setup.db.payment.findUniqueOrThrow({ where: { id: payment.id } })).amount).toBe(25000n);
  });
  it('serializes concurrent payments with different keys to prevent overpayment', async () => {
    const results = await Promise.all([pay(stays.continuing!, '200000'), pay(stays.continuing!, '200000')]);
    expect(results.map(result => result.status).sort()).toEqual([201, 409]);
    expect((await request(`/stays/${stays.continuing}/payments`)).body.billing.paidAmount).toBe('200000');
  });
  it('requires explicit confirmation, fresh totals and acknowledgement of unpaid checkout', async () => {
    const body = await confirmation(stays.overdue!);
    expect((await request(`/stays/${stays.overdue}/check-out`, 'POST', {})).status).toBe(400);
    expect((await request(`/stays/${stays.overdue}/check-out`, 'POST', { ...body, expectedPaidAmount: '1' })).status).toBe(409);
    expect((await request(`/stays/${stays.overdue}/check-out`, 'POST', body)).status).toBe(409);
    expect((await setup.db.stay.findUniqueOrThrow({ where: { id: stays.overdue } })).status).toBe('ACTIVE');
  });
  it('confirms unpaid checkout atomically, resolves a related pending report and cancels light cleaning', async () => {
    await setup.db.checkoutReport.create({ data: { stayId: stays.overdue!, roomId: rooms[2]!, reportedByUserId: sessions.HOUSEKEEPER!.id } });
    await setup.db.cleaningTask.create({ data: { stayId: stays.overdue!, roomId: rooms[2]!, serviceDate: hotelDay().serviceDate, type: 'LIGHT_CLEANING' } });
    const result = await request(`/stays/${stays.overdue}/check-out`, 'POST', await confirmation(stays.overdue!, true), 'RECEPTIONIST');
    expect(result.status).toBe(201);
    expect(result.body.stay).toMatchObject({ status: 'CHECKED_OUT', remainingBalance: '100000', paymentStatus: 'UNPAID', room: { occupancy: 'VACANT', cleanliness: 'DIRTY' } });
    expect(result.body.stay.actualCheckOut).toBeTruthy();
    expect(result.body.cleaningTask).toMatchObject({ type: 'FULL_CLEANING', status: 'PENDING', stayId: stays.overdue });
    expect(await setup.db.cleaningTask.count({ where: { stayId: stays.overdue, type: 'FULL_CLEANING' } })).toBe(1);
    expect((await setup.db.checkoutReport.findFirstOrThrow({ where: { stayId: stays.overdue } })).status).toBe('CONFIRMED');
    expect((await setup.db.cleaningTask.findFirstOrThrow({ where: { stayId: stays.overdue, type: 'LIGHT_CLEANING' } })).status).toBe('CANCELLED');
  });
  it('makes simultaneous checkout requests idempotent with one audit event and cleaning task', async () => {
    const body = await confirmation(stays.continuing!);
    const results = await Promise.all([request(`/stays/${stays.continuing}/check-out`, 'POST', body), request(`/stays/${stays.continuing}/check-out`, 'POST', body)]);
    expect(results.map(result => result.status)).toEqual([201, 201]);
    expect(results.filter(result => result.body.replayed)).toHaveLength(1);
    expect(results[0].body.stay.actualCheckOut).toBe(results[1].body.stay.actualCheckOut);
    expect(await setup.db.cleaningTask.count({ where: { stayId: stays.continuing, type: 'FULL_CLEANING' } })).toBe(1);
    expect(await setup.db.auditLog.count({ where: { entityId: stays.continuing, action: 'STAY_CHECKED_OUT' } })).toBe(1);
  });
  it('keeps unpaid historical balances visible, permits later settlement and preserves guest/payment history', async () => {
    expect((await request('/dashboard/summary')).body.outstandingBalance).toBe('100000');
    const result = await pay(stays.overdue!, '100000');
    expect(result.body.billing.paymentStatus).toBe('PAID');
    expect((await request(`/guests/${people[stays.overdue!]![0]}`)).body.stays[0].stay.status).toBe('CHECKED_OUT');
    expect((await request(`/stays/${stays.today}/payments`)).body.total).toBe(4);
    expect((await request('/dashboard/summary')).body.outstandingBalance).toBe('0');
  });
  it('prevents check-in into VACANT + DIRTY, STAFF_ONLY and OUT_OF_SERVICE rooms', async () => {
    const person = await guest();
    for (const room of [2, 9, 10]) {
      if (room === 10) expect((await request(`/rooms/${rooms[10]}`, 'PATCH', { occupancy: 'OUT_OF_SERVICE' })).status).toBe(200);
      expect((await request('/stays/check-in', 'POST', { roomId: rooms[room], guestIds: [person.id], primaryGuestId: person.id, departureDate: tomorrow() })).status).toBe(409);
    }
    expect((await request('/dashboard/summary')).body.dirtyRooms).toBe(2);
    expect((await request('/dashboard/alerts?type=DIRTY')).body.total).toBe(2);
  });
  it('does not overwrite a new active stay when an old checkout is retried', async () => {
    // Simulate Phase 4 cleaning in this database fixture only; no cleaning API is claimed.
    await setup.db.room.update({ where: { id: rooms[2] }, data: { cleanliness: 'CLEAN' } });
    const next = await checkIn(2);
    const retry = await request(`/stays/${stays.overdue}/check-out`, 'POST', await confirmation(stays.overdue!));
    expect(retry.body.replayed).toBe(true);
    expect((await request(`/rooms/${rooms[2]}`)).body).toMatchObject({ occupancy: 'OCCUPIED', cleanliness: 'CLEAN' });
    expect((await request(`/stays/${next}`)).body.status).toBe('ACTIVE');
  });
  it('preserves integer precision above Number.MAX_SAFE_INTEGER', async () => {
    const id = await checkIn(16);
    const amount = '9007199254740993';
    await setup.db.stay.update({ where: { id }, data: { totalAmount: BigInt(amount), nightlyRate: BigInt(amount) } });
    const result = await pay(id, amount, 'CARD');
    expect(result.status).toBe(201);
    expect(result.body.payment.amount).toBe(amount);
    expect(result.body.billing.paidAmount).toBe(amount);
    expect(result.body.billing.remainingBalance).toBe('0');
  });
  it('rolls back room, stay and task changes if audit persistence fails', async () => {
    const id = await checkIn(7);
    await setup.db.$executeRawUnsafe(`CREATE FUNCTION fail_checkout_audit() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'STAY_CHECKED_OUT' THEN RAISE EXCEPTION 'test audit failure'; END IF; RETURN NEW; END $$`);
    await setup.db.$executeRawUnsafe(`CREATE TRIGGER fail_checkout_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_checkout_audit()`);
    try {
      const result = await request(`/stays/${id}/check-out`, 'POST', await confirmation(id, true));
      expect(result.status).toBeGreaterThanOrEqual(400);
      expect((await setup.db.stay.findUniqueOrThrow({ where: { id } })).status).toBe('ACTIVE');
      expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[7] } })).cleanliness).toBe('CLEAN');
      expect(await setup.db.cleaningTask.count({ where: { stayId: id } })).toBe(0);
    } finally { await setup.db.$executeRawUnsafe('DROP TRIGGER fail_checkout_audit ON "AuditLog"'); await setup.db.$executeRawUnsafe('DROP FUNCTION fail_checkout_audit()'); }
  });
});
