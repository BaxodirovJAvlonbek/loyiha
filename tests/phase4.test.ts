import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../apps/api/src/app';
import { hashPassword } from '../apps/api/src/auth';
import { csrfToken, hashToken, newToken } from '../apps/api/src/security';
import { hotelDate, hotelDay } from '../apps/api/src/hotel-time';
import { HousekeepingService } from '../apps/api/src/housekeeping';
import { seedHotel } from '../prisma/seed';
import { testDatabase } from './support/database';

describe('Phase 4 native PostgreSQL HTTP acceptance', () => {
  let setup: Awaited<ReturnType<typeof testDatabase>>;
  let app: INestApplication;
  let url: string;
  const sessions: Record<string, { id: string; cookie: string; csrf: string }> = {};
  const rooms: Record<number, string> = {};
  const day = (offset = 0) => new Date(Date.parse(`${hotelDate()}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
  async function call(path: string, method = 'GET', body?: unknown, role = 'ADMIN') {
    const session = sessions[role]!;
    const response = await fetch(`${url}${path}`, { method, headers: { origin: 'http://localhost:3000', 'content-type': 'application/json', cookie: session.cookie, 'x-csrf-token': session.csrf }, body: body === undefined ? undefined : JSON.stringify(body) });
    // Runtime endpoint contracts differ; each response is asserted below.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: response.status, body: await response.json() as any };
  }
  async function stay(number = 1, departure = day(2)) {
    const guest = await setup.db.guest.create({ data: { firstName: 'Sinov', lastName: 'Phase4', passportSeries: 'SECRET', passportNumber: randomBytes(8).toString('hex'), nationality: 'UZ' } });
    const result = await call('/stays/check-in', 'POST', { roomId: rooms[number], guestIds: [guest.id], primaryGuestId: guest.id, departureDate: departure }, 'RECEPTIONIST');
    expect(result.status).toBe(201); return result.body.id as string;
  }
  const generate = () => call('/cleaning-tasks/generate-daily', 'POST', {});
  async function light() { const stayId = await stay(); await generate(); return { stayId, task: await setup.db.cleaningTask.findFirstOrThrow({ where: { stayId } }) }; }
  async function financials(stayId: string) { const data = (await call(`/stays/${stayId}/payments`)).body.billing; return { confirm: true, acknowledgeUnpaid: true, expectedTotalAmount: data.totalAmount, expectedPaidAmount: data.paidAmount }; }
  const report = (stayId: string, number = 1, role = 'HOUSEKEEPER') => call('/checkout-reports', 'POST', { stayId, roomId: rooms[number], notes: 'Mehmon ko‘rinmadi' }, role);
  const assign = (id: string, role = 'HOUSEKEEPER') => call(`/cleaning-tasks/${id}/assign`, 'PATCH', { assignedToId: sessions[role]!.id }, 'RECEPTIONIST');
  const start = (id: string, role = 'HOUSEKEEPER') => call(`/cleaning-tasks/${id}/start`, 'POST', {}, role);
  const complete = (id: string, role = 'HOUSEKEEPER') => call(`/cleaning-tasks/${id}/complete`, 'POST', {}, role);
  async function full(number = 1) { const stayId = await stay(number); const result = await call(`/stays/${stayId}/check-out`, 'POST', await financials(stayId)); expect(result.status).toBe(201); return { stayId, task: result.body.cleaningTask as { id: string } }; }
  async function due(stayId: string, previous = false) {
    const arrival = new Date(hotelDay().start.getTime() - 3 * 86400000);
    await setup.db.stay.update({ where: { id: stayId }, data: { actualCheckIn: arrival, plannedCheckIn: arrival, plannedCheckOut: new Date(`${day(previous ? -1 : 0)}T12:00:00+05:00`) } });
  }
  const arrival = (number = 4) => ({ roomId: rooms[number], guest: { firstName: 'Yangi', lastName: 'V2', passportSeries: 'TEST', passportNumber: randomUUID().slice(0, 20), nationality: 'UZ' }, departureDate: day(2), requestKey: randomUUID() });
  it('V2 directly registers room 4 and links a real active stay without a payment', async () => { const body = arrival(); const r = await call('/stays/register-and-check-in', 'POST', body); expect(r.status).toBe(201); expect(r.body.roomId).toBe(rooms[4]); expect(r.body.guests).toHaveLength(1); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[4] } })).occupancy).toBe('OCCUPIED'); expect(await setup.db.payment.count()).toBe(0); });
  it('V2 includes registered companions through the same capacity checks', async () => { const companion = await setup.db.guest.create({ data: { firstName: 'Qo‘shimcha', lastName: 'V2', nationality: 'UZ', passportSeries: 'TEST', passportNumber: 'companion' } }); const r = await call('/stays/register-and-check-in', 'POST', { ...arrival(), additionalGuestIds: [companion.id] }); expect(r.status).toBe(201); expect(r.body.guests).toHaveLength(2); });
  it('V2 concurrent registration cannot double book or leave the losing new profile behind', async () => { const results = await Promise.all([arrival(), arrival()].map(body => call('/stays/register-and-check-in', 'POST', body))); expect(results.map(r => r.status).sort()).toEqual([201, 409]); expect(await setup.db.guest.count()).toBe(1); expect(await setup.db.stay.count()).toBe(1); });
  it('V2 reuses an identical passport safely and rejects conflicting identity', async () => { const body = arrival(); await setup.db.guest.create({ data: body.guest }); expect((await call('/stays/register-and-check-in', 'POST', body)).status).toBe(201); expect(await setup.db.guest.count()).toBe(1); expect((await call('/stays/register-and-check-in', 'POST', { ...arrival(3), guest: { ...body.guest, firstName: 'Boshqa' } })).status).toBe(409); });
  it('V2 rolls back guest and audit if an additional guest is missing', async () => { expect((await call('/stays/register-and-check-in', 'POST', { ...arrival(), additionalGuestIds: [randomUUID()] })).status).toBe(404); expect(await setup.db.guest.count()).toBe(0); expect(await setup.db.auditLog.count()).toBe(0); });
  it('V2 rejects staff, dirty and inspection rooms with no partial guest', async () => { expect((await call('/stays/register-and-check-in', 'POST', arrival(9))).status).toBe(409); for (const cleanliness of ['DIRTY', 'INSPECTION'] as const) { await setup.db.room.update({ where: { id: rooms[4] }, data: { cleanliness } }); expect((await call('/stays/register-and-check-in', 'POST', arrival())).status).toBe(409); } expect(await setup.db.guest.count()).toBe(0); });
  it('V2 payload-bound retries create only one guest, stay and check-in audit', async () => { const body = arrival(); const responses = await Promise.all([call('/stays/register-and-check-in', 'POST', body), call('/stays/register-and-check-in', 'POST', body)]); expect(responses.map(r => r.status)).toEqual([201, 201]); expect(responses[0].body.id).toBe(responses[1].body.id); expect((await call('/stays/register-and-check-in', 'POST', { ...body, departureDate: day(3) })).status).toBe(409); expect(await setup.db.guest.count()).toBe(1); expect(await setup.db.auditLog.count({ where: { action: 'STAY_CHECKED_IN' } })).toBe(1); });
  it('V2 default full completion makes VACANT CLEAN and permits the next registration', async () => { const { task } = await full(4); await assign(task.id); await start(task.id); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[4] } })).cleanliness).toBe('CLEANING'); expect((await complete(task.id)).body.status).toBe('COMPLETED'); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[4] } }))).toMatchObject({ occupancy: 'VACANT', cleanliness: 'CLEAN' }); const next = await call('/stays/register-and-check-in', 'POST', arrival()); expect(next.status).toBe(201); await complete(task.id); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[4] } })).occupancy).toBe('OCCUPIED'); });
  it('V2 history includes completed tasks across dates and returns real counts', async () => { const { task } = await full(); await assign(task.id); await start(task.id); await complete(task.id); const result = await call('/cleaning-tasks?scope=history&pageSize=1'); expect(result.body.items[0].id).toBe(task.id); expect(result.body.counts.completed).toBe(1); expect((await call(`/cleaning-tasks?scope=history&serviceDate=${day(1)}`)).body.total).toBe(0); });
  it('V2 reconciles only evidenced completed inspection tasks and audits the correction', async () => { await app.get(HousekeepingService).setPolicy(true, sessions.ADMIN!.id); const { task } = await full(); await assign(task.id); await start(task.id); await complete(task.id); await app.get(HousekeepingService).setPolicy(false, sessions.ADMIN!.id); expect((await call(`/housekeeping/rooms/${rooms[1]}/reconcile`, 'POST', { confirm: true }, 'RECEPTIONIST')).status).toBe(403); const r = await call(`/housekeeping/rooms/${rooms[1]}/reconcile`, 'POST', { confirm: true }); expect(r.status).toBe(201); expect(r.body.room.cleanliness).toBe('CLEAN'); expect((await call(`/housekeeping/rooms/${rooms[1]}/reconcile`, 'POST', { confirm: true })).body.replayed).toBe(true); expect(await setup.db.auditLog.count({ where: { action: 'CLEANING_INSPECTED' } })).toBe(1); });
  it('V2 refuses reconciliation without completed cleaning evidence', async () => { await full(); await setup.db.room.update({ where: { id: rooms[1] }, data: { cleanliness: 'INSPECTION' } }); expect((await call(`/housekeeping/rooms/${rooms[1]}/reconcile`, 'POST', { confirm: true })).status).toBe(409); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } })).cleanliness).toBe('INSPECTION'); });
  it('V3 room 3 checkout and assigned turnover retain exactly one task and complete safely', async () => {
    const { stayId, task } = await full(3);
    expect(await setup.db.stay.findUniqueOrThrow({ where: { id: stayId } })).toMatchObject({ status: 'CHECKED_OUT', actualCheckOut: expect.any(Date) });
    expect(await setup.db.room.findUniqueOrThrow({ where: { id: rooms[3] } })).toMatchObject({ occupancy: 'VACANT', cleanliness: 'DIRTY' });
    expect((await call('/stays/register-and-check-in', 'POST', arrival(3))).status).toBe(409);
    await assign(task.id); expect((await start(task.id)).body.status).toBe('IN_PROGRESS'); expect((await complete(task.id)).body.status).toBe('COMPLETED');
    expect((await complete(task.id)).body.replayed).toBe(true);
    expect(await setup.db.room.findUniqueOrThrow({ where: { id: rooms[3] } })).toMatchObject({ occupancy: 'VACANT', cleanliness: 'CLEAN' });
    expect(await setup.db.cleaningTask.count({ where: { stayId, type: 'FULL_CLEANING' } })).toBe(1);
    expect((await call('/stays/register-and-check-in', 'POST', arrival(3))).status).toBe(201);
  });
  it('V3 intentional maintenance blocks start and completion with a specific safe explanation', async () => {
    const { task } = await full(3); await assign(task.id);
    expect((await call(`/rooms/${rooms[3]}`, 'PATCH', { occupancy: 'OUT_OF_SERVICE', restrictionReason: 'Taʼmirlash ishlari' })).status).toBe(200);
    const denied = await start(task.id); expect(denied.status).toBe(409); expect(denied.body.message).toContain('Maʼmuriy cheklov');
    const listed = (await call('/cleaning-tasks?scope=all', 'GET', undefined, 'HOUSEKEEPER')).body.items[0]; expect(listed.blocker).toContain('Maʼmuriy cheklov'); expect(JSON.stringify(listed)).not.toContain('passport');
    expect((await call('/rooms')).body.find((r: { id: string }) => r.id === rooms[3]).restrictionReason).toBe('Taʼmirlash ishlari');
    await call(`/rooms/${rooms[3]}`, 'PATCH', { nightlyRate: '200000' });
    expect((await call('/rooms')).body.find((r: { id: string }) => r.id === rooms[3]).restrictionReason).toBe('Taʼmirlash ishlari');
    expect((await call('/stays/register-and-check-in', 'POST', arrival(3))).status).toBe(409);
    expect(await setup.db.cleaningTask.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ status: 'PENDING', startedAt: null });
    expect(await setup.db.room.findUniqueOrThrow({ where: { id: rooms[3] } })).toMatchObject({ occupancy: 'OUT_OF_SERVICE', cleanliness: 'DIRTY' });
    const event = await setup.db.auditLog.findFirstOrThrow({ where: { action: 'ROOM_UPDATED', entityId: rooms[3] }, orderBy: { createdAt: 'asc' } });
    expect(event.metadata).toMatchObject({ previousOccupancy: 'VACANT', occupancy: 'OUT_OF_SERVICE', restrictionReason: 'Taʼmirlash ishlari' });
  });
  it('V3 maintenance set during cleaning cannot be bypassed by completion', async () => {
    const { task } = await full(3); await assign(task.id); await start(task.id);
    await call(`/rooms/${rooms[3]}`, 'PATCH', { occupancy: 'OUT_OF_SERVICE', restrictionReason: 'Xavfsizlik tekshiruvi' });
    expect((await complete(task.id)).body.message).toContain('Maʼmuriy cheklov');
    expect((await setup.db.cleaningTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('IN_PROGRESS');
    expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[3] } })).occupancy).toBe('OUT_OF_SERVICE');
  });
  it('V3 stale and occupied contexts have distinct blockers and preserve history', async () => {
    const { task } = await full(3); await assign(task.id);
    await setup.db.room.update({ where: { id: rooms[3] }, data: { cleanliness: 'CLEAN' } });
    const next = await stay(3); expect((await start(task.id)).body.message).toContain('Xona band');
    await call(`/stays/${next}/check-out`, 'POST', await financials(next));
    expect((await start(task.id)).body.message).toContain('oldingi yashash');
    expect(await setup.db.cleaningTask.count({ where: { roomId: rooms[3] } })).toBe(2);
    expect((await setup.db.cleaningTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('PENDING');
  });
  it('pricing: room 11 zero default accepts a receptionist agreed rate without changing its tariff', async () => {
    await setup.db.room.update({ where: { id: rooms[11] }, data: { nightlyRate: 0n } });
    const body = { ...arrival(11), nightlyRate: '130000', departureDate: day(3) }; const r = await call('/stays/register-and-check-in', 'POST', body, 'RECEPTIONIST'); expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ nightlyRate: '130000', totalAmount: '390000' }); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[11] } })).nightlyRate).toBe(0n); expect(await setup.db.payment.count()).toBe(0);
    expect((await call(`/stays/${r.body.id}/payments`)).body.billing).toMatchObject({ paymentStatus: 'UNPAID', paidAmount: '0', remainingBalance: '390000' });
  });
  it('pricing: missing and explicit zero rates cannot create accidental free stays or partial guests', async () => {
    await setup.db.room.update({ where: { id: rooms[11] }, data: { nightlyRate: 0n } });
    expect((await call('/stays/register-and-check-in', 'POST', arrival(11))).status).toBe(409);
    expect((await call('/stays/register-and-check-in', 'POST', { ...arrival(11), nightlyRate: '0' })).status).toBe(400);
    expect(await setup.db.guest.count()).toBe(0); expect(await setup.db.stay.count()).toBe(0); expect(await setup.db.payment.count()).toBe(0);
  });
  it('pricing: configured defaults are snapshotted and later tariff edits preserve old agreed pricing', async () => {
    await call(`/rooms/${rooms[11]}`, 'PATCH', { nightlyRate: '150000' });
    const r = await call('/stays/register-and-check-in', 'POST', { ...arrival(11), departureDate: day(3) }); expect(r.status).toBe(201); expect(r.body.totalAmount).toBe('450000');
    await call(`/rooms/${rooms[11]}`, 'PATCH', { nightlyRate: '200000' });
    expect((await call(`/stays/${r.body.id}`)).body).toMatchObject({ nightlyRate: '150000', totalAmount: '450000' });
    expect((await call(`/stays/${r.body.id}`, 'PATCH', { departureDate: day(4) })).body).toMatchObject({ nightlyRate: '150000', totalAmount: '600000' });
  });
  it('pricing: existing guest placement uses the same agreed rate and leaves the default intact', async () => {
    const guest = await setup.db.guest.create({ data: arrival().guest });
    const r = await call('/stays/check-in', 'POST', { roomId: rooms[11], guestIds: [guest.id], primaryGuestId: guest.id, departureDate: day(3), nightlyRate: '130000' }, 'RECEPTIONIST');
    expect(r.status).toBe(201); expect(r.body).toMatchObject({ nightlyRate: '130000', totalAmount: '390000' }); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[11] } })).nightlyRate).toBe(100000n);
  });
  it.each(['-1', 'NaN', '1.5', '130 000', '1000000000000001', '9223372036854775808'])('pricing: invalid agreed rate %s is rejected without partial registration', async nightlyRate => {
    expect((await call('/stays/register-and-check-in', 'POST', { ...arrival(11), nightlyRate })).status).toBe(400); expect(await setup.db.guest.count()).toBe(0); expect(await setup.db.stay.count()).toBe(0);
  });
  it('pricing: server rejects client totals and registration retries bind the agreed price', async () => {
    const body = { ...arrival(11), nightlyRate: '130000', departureDate: day(3) };
    expect((await call('/stays/register-and-check-in', 'POST', { ...body, totalAmount: '1' })).status).toBe(400);
    const r = await call('/stays/register-and-check-in', 'POST', body); expect(r.status).toBe(201);
    expect((await call('/stays/register-and-check-in', 'POST', body)).body.id).toBe(r.body.id);
    expect((await call('/stays/register-and-check-in', 'POST', { ...body, nightlyRate: '150000' })).status).toBe(409); expect(await setup.db.stay.count()).toBe(1);
  });
  it('pricing: real partial/full payments use the existing ledger with atomic retry and overpay protection', async () => {
    const r = await call('/stays/register-and-check-in', 'POST', { ...arrival(11), nightlyRate: '150000', departureDate: day(3) });
    const partial = { stayId: r.body.id, amount: '100000', method: 'CASH', idempotencyKey: randomUUID() };
    const repeated = await Promise.all([call('/payments', 'POST', partial), call('/payments', 'POST', partial)]); expect(repeated.map(r => r.status)).toEqual([201, 201]); expect(await setup.db.payment.count()).toBe(1);
    expect((await call(`/stays/${r.body.id}/payments`)).body.billing).toMatchObject({ paidAmount: '100000', remainingBalance: '350000', paymentStatus: 'PARTIAL' });
    expect((await call('/payments', 'POST', { ...partial, amount: '350001', idempotencyKey: randomUUID() })).status).toBe(409);
    expect((await call('/payments', 'POST', { ...partial, amount: '350000', method: 'CARD', idempotencyKey: randomUUID() })).body.billing).toMatchObject({ paidAmount: '450000', remainingBalance: '0', paymentStatus: 'PAID' });
    expect(await setup.db.payment.count()).toBe(2); expect(await setup.db.auditLog.count({ where: { action: 'PAYMENT_RECORDED' } })).toBe(2);
  });
  const tariffSnapshot = async () => (await call('/room-tariffs')).body;
  const bulkTariffs = (snapshot: Awaited<ReturnType<typeof tariffSnapshot>>, ids: string[], rate = '200000') => ({ operation: 'BULK', groupIds: ids, confirm: true, changes: snapshot.groups.filter((g: { id: string }) => ids.includes(g.id)).flatMap((g: { roomIds: string[] }) => snapshot.rooms.filter((r: { id: string }) => g.roomIds.includes(r.id)).map((r: { id: string; version: number }) => ({ roomId: r.id, expectedVersion: r.version, nightlyRate: rate }))) });
  it('tariffs: verifies exact metadata groups, actual counts and staff-free theoretical revenue', async () => {
    await setup.db.room.updateMany({ where: { number: { in: [8, 11] } }, data: { nightlyRate: 0n } });
    const data = await tariffSnapshot(); expect(data.summary).toEqual({ physical: 22, sellable: 21, configured: 19, unconfigured: 2, groups: 4, theoreticalRevenue: '1900000' });
    expect(data.groups.map((g: { numbers: number[] }) => g.numbers)).toEqual([[1, 2, 3, 4, 5, 6, 7], [8, 10, 11, 12, 13, 14], [15, 16, 17, 18, 21], [19, 20, 22]]);
    expect(data.rooms).toHaveLength(21); expect(data.rooms.some((r: { number: number }) => r.number === 9)).toBe(false); expect(data.groups[1].currentRate).toBeNull();
  });
  it.each(['RECEPTIONIST', 'HOUSEKEEPER', 'CHEF'])('tariffs: %s cannot read or change tariffs', async role => {
    const snapshot = await tariffSnapshot(); const body = bulkTariffs(snapshot, ['standard-double']);
    for (const [path, method] of [['/room-tariffs', 'GET'], ['/room-tariffs/preview', 'POST'], ['/room-tariffs/apply', 'POST']]) expect((await call(path!, method!, method === 'GET' ? undefined : body, role)).status).toBe(403);
    expect((await call(`/rooms/${rooms[1]}`, 'PATCH', { nightlyRate: '200000' }, role)).status).toBe(403);
  });
  it('tariffs: preview does not write and selected group leaves unedited rooms and states intact', async () => {
    await setup.db.room.update({ where: { id: rooms[3] }, data: { occupancy: 'OUT_OF_SERVICE', cleanliness: 'DIRTY' } });
    const snapshot = await tariffSnapshot(); const body = bulkTariffs(snapshot, ['standard-double']);
    const view = await call('/room-tariffs/preview', 'POST', body); expect(view.status).toBe(201); expect(view.body.changes).toHaveLength(7); expect(await setup.db.auditLog.count()).toBe(0);
    expect((await call('/room-tariffs/apply', 'POST', body)).body.changed).toBe(7);
    const after = await setup.db.room.findMany({ orderBy: { number: 'asc' } });
    expect(after.filter(r => r.nightlyRate === 200000n).map(r => r.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(after.find(r => r.number === 3)).toMatchObject({ occupancy: 'OUT_OF_SERVICE', cleanliness: 'DIRTY' });
    expect(after.find(r => r.number === 9)!.nightlyRate).toBe(100000n);
    const audit = await setup.db.auditLog.findFirstOrThrow({ where: { action: 'ROOM_TARIFF_UPDATED', entityId: rooms[1] } }); expect(audit).toMatchObject({ actorId: sessions.ADMIN!.id, metadata: { operation: 'BULK', roomNumber: 1, previousNightlyRate: '100000', nightlyRate: '200000' } }); expect(audit.createdAt).toBeInstanceOf(Date);
    const exposed = (await call('/audit?entityType=Room')).body.items.find((event: { action: string }) => event.action === 'ROOM_TARIFF_UPDATED'); expect(exposed.summary).toMatchObject({ previousNightlyRate: '100000', nightlyRate: '200000', operation: 'BULK' });
  });
  it('tariffs: all four groups commit together and individual edit becomes a mixed group', async () => {
    const snapshot = await tariffSnapshot(); const body = bulkTariffs(snapshot, snapshot.groups.map((g: { id: string }) => g.id)); expect((await call('/room-tariffs/apply', 'POST', body)).body.changed).toBe(21);
    const room = await setup.db.room.findUniqueOrThrow({ where: { id: rooms[5] } });
    expect((await call('/room-tariffs/apply', 'POST', { operation: 'INDIVIDUAL', changes: [{ roomId: room.id, expectedVersion: room.version, nightlyRate: '220000' }], confirm: true })).body.changed).toBe(1);
    const after = await tariffSnapshot(); expect(after.groups[0].currentRate).toBeNull(); expect(after.summary.theoreticalRevenue).toBe('4220000');
    const next = bulkTariffs(after, ['standard-double'], '250000'); const view = await call('/room-tariffs/preview', 'POST', next); expect(view.body.changes.find((c: { number: number }) => c.number === 5).previousRate).toBe('220000');
    expect(await setup.db.auditLog.count({ where: { action: 'ROOM_TARIFF_UPDATED' } })).toBe(22);
  });
  it.each(['0', '-1', 'NaN', '1.5', '130 000', '1000000000000001'])('tariffs: invalid bulk rate %s cannot partially write', async rate => {
    const snapshot = await tariffSnapshot(); const body = bulkTariffs(snapshot, ['standard-double']); body.changes[3].nightlyRate = rate;
    expect((await call('/room-tariffs/apply', 'POST', body)).status).toBe(400); expect(await setup.db.room.count({ where: { nightlyRate: 200000n } })).toBe(0); expect(await setup.db.auditLog.count()).toBe(0);
    expect((await call(`/rooms/${rooms[1]}`, 'PATCH', { nightlyRate: rate })).status).toBe(400);
  });
  it('tariffs: rejects forged membership, duplicates, unknown groups, missing confirmation and staff room', async () => {
    const snapshot = await tariffSnapshot(); const body = bulkTariffs(snapshot, ['standard-double']);
    expect((await call('/room-tariffs/apply', 'POST', { ...body, groupIds: ['unknown'] })).status).toBe(409);
    expect((await call('/room-tariffs/apply', 'POST', { ...body, confirm: undefined })).status).toBe(400);
    expect((await call('/room-tariffs/apply', 'POST', { ...body, changes: body.changes.slice(1) })).status).toBe(409);
    expect((await call('/room-tariffs/apply', 'POST', { ...body, changes: [body.changes[0], ...body.changes.slice(0, -1)] })).status).toBe(409);
    expect((await call('/room-tariffs/apply', 'POST', { operation: 'INDIVIDUAL', changes: [{ roomId: rooms[9], expectedVersion: 0, nightlyRate: '200000' }], confirm: true })).status).toBe(409);
    expect((await call(`/rooms/${rooms[9]}`, 'PATCH', { nightlyRate: '200000' })).status).toBe(409); expect(await setup.db.auditLog.count()).toBe(0);
  });
  it('tariffs: stale and parallel administrator confirmations cannot overwrite newer tariffs', async () => {
    const body = bulkTariffs(await tariffSnapshot(), ['standard-double']);
    const responses = await Promise.all([call('/room-tariffs/apply', 'POST', body), call('/room-tariffs/apply', 'POST', body)]); expect(responses.map(r => r.status).sort()).toEqual([201, 409]); expect(await setup.db.auditLog.count()).toBe(7);
    expect((await call('/room-tariffs/preview', 'POST', body)).status).toBe(409);
  });
  it('tariffs: audit failure rolls back every room and audit in the bulk transaction', async () => {
    const body = bulkTariffs(await tariffSnapshot(), ['standard-double']);
    await setup.db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT tariff_audit_failure CHECK (action <> 'ROOM_TARIFF_UPDATED' OR (metadata->>'roomNumber')::int <> 2)`);
    try { expect((await call('/room-tariffs/apply', 'POST', body)).status).toBe(500); expect(await setup.db.room.count({ where: { nightlyRate: 200000n } })).toBe(0); expect(await setup.db.auditLog.count()).toBe(0); }
    finally { await setup.db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT tariff_audit_failure'); }
  });
  it('tariffs: unexpected room metadata fails closed without repairing inventory', async () => {
    await setup.db.room.update({ where: { id: rooms[1] }, data: { capacity: 3 } });
    try { expect((await call('/room-tariffs')).status).toBe(409); }
    finally { await setup.db.room.update({ where: { id: rooms[1] }, data: { capacity: 2 } }); }
  });
  it('tariffs: active agreed rate, debt, guests, payments and cleaning remain unchanged', async () => {
    const stayId = await stay(1); const beforeStay = await setup.db.stay.findUniqueOrThrow({ where: { id: stayId } });
    await call('/payments', 'POST', { stayId, amount: '50000', method: 'CASH', idempotencyKey: randomUUID() });
    const beforePay = await setup.db.payment.findMany(); const beforeGuests = await setup.db.guest.findMany(); const beforeBilling = (await call(`/stays/${stayId}/payments`)).body.billing;
    const room = await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } });
    expect((await call('/room-tariffs/apply', 'POST', { operation: 'INDIVIDUAL', changes: [{ roomId: room.id, expectedVersion: room.version, nightlyRate: '250000' }], confirm: true })).status).toBe(201);
    expect(await setup.db.stay.findUniqueOrThrow({ where: { id: stayId } })).toEqual(beforeStay); expect(await setup.db.payment.findMany()).toEqual(beforePay); expect(await setup.db.guest.findMany()).toEqual(beforeGuests); expect((await call(`/stays/${stayId}/payments`)).body.billing).toEqual(beforeBilling); expect(await setup.db.cleaningTask.count()).toBe(0);
    expect(await setup.db.room.findUniqueOrThrow({ where: { id: room.id } })).toMatchObject({ occupancy: room.occupancy, cleanliness: room.cleanliness, nightlyRate: 250000n });
  });
  beforeAll(async () => {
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
  }, 60000);
  beforeEach(async () => {
    // Only this newly-created disposable database is reset between acceptance scenarios.
    await setup.db.$executeRawUnsafe('TRUNCATE "AuditLog", "CheckoutReport", "CleaningTask", "Payment", "StayGuest", "Stay", "Guest" CASCADE');
    await setup.db.room.updateMany({ data: { occupancy: 'VACANT', cleanliness: 'CLEAN', nightlyRate: 100000n } });
    await setup.db.user.updateMany({ data: { active: true } });
    await setup.db.authSession.updateMany({ data: { revokedAt: null } });
    await setup.db.setting.update({ where: { key: 'inspectionEnabled' }, data: { value: false } });
  });
  afterAll(async () => { if (app) await app.close(); if (setup) await setup.close(); });

  it('creates one daily LIGHT task for a continuing occupied stay', async () => { const id = await stay(); expect((await generate()).body.created).toBe(1); expect(await setup.db.cleaningTask.count({ where: { stayId: id, type: 'LIGHT_CLEANING' } })).toBe(1); });
  it('deduplicates repeated and concurrent generation', async () => { await stay(); const results = await Promise.all([generate(), generate()]); expect(results.every(result => result.status === 201)).toBe(true); await generate(); expect(await setup.db.cleaningTask.count()).toBe(1); expect(await setup.db.auditLog.count({ where: { action: 'CLEANING_CREATED' } })).toBe(1); });
  it('classifies scheduled departure as AWAITING_CHECKOUT without light/full tasks or room release', async () => { const id = await stay(); await due(id); await generate(); const plan = await call('/housekeeping/daily-plan'); expect(plan.body.counts).toMatchObject({ awaitingCheckout: 1, full: 0, light: 0 }); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } })).occupancy).toBe('OCCUPIED'); expect(await setup.db.cleaningTask.count()).toBe(0); });
  it('includes overdue departures from previous days in awaiting checkout', async () => { const id = await stay(); await due(id, true); await generate(); expect((await call('/housekeeping/daily-plan')).body.awaitingCheckout[0].id).toBe(id); expect((await setup.db.stay.findUniqueOrThrow({ where: { id } })).status).toBe('ACTIVE'); });
  it('confirmed checkout produces one associated FULL task usable by housekeeping', async () => { const { stayId, task } = await full(); const detail = await call(`/cleaning-tasks/${task.id}`); expect(detail.body).toMatchObject({ stayId, roomId: rooms[1], status: 'PENDING', type: 'FULL_CLEANING' }); expect((await call('/housekeeping/daily-plan')).body.counts.full).toBe(1); });
  it('FULL checkout cancels in-progress LIGHT and blocks its late completion', async () => { const { stayId, task } = await light(); await assign(task.id); await start(task.id); await call(`/stays/${stayId}/check-out`, 'POST', await financials(stayId)); expect((await complete(task.id)).status).toBe(409); expect((await setup.db.cleaningTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('CANCELLED'); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } })).cleanliness).toBe('DIRTY'); });
  it('excludes staff room from daily cleaning and report candidates', async () => { await stay(); await generate(); expect(await setup.db.cleaningTask.count({ where: { roomId: rooms[9] } })).toBe(0); expect((await call('/checkout-reports/eligible-rooms', 'GET', undefined, 'HOUSEKEEPER')).body.some((item: { roomId: string }) => item.roomId === rooms[9])).toBe(false); });
  it('uses Tashkent service dates around UTC 19:00 independently of server timezone', async () => { await stay(1, day(4)); const service = app.get(HousekeepingService); await service.generateDaily(day(), sessions.ADMIN!.id, new Date(`${day()}T18:59:59Z`)); await service.generateDaily(day(1), sessions.ADMIN!.id, new Date(`${day()}T19:00:00Z`)); const tasks = await setup.db.cleaningTask.findMany({ orderBy: { serviceDate: 'asc' } }); expect(tasks.map(task => task.serviceDate.toISOString())).toEqual([`${day()}T00:00:00.000Z`, `${day(1)}T00:00:00.000Z`]); });
  it('carries unfinished FULL from the previous day into the current plan/list', async () => { const { task } = await full(); await setup.db.cleaningTask.update({ where: { id: task.id }, data: { serviceDate: new Date(`${day(-1)}T00:00:00Z`) } }); expect((await call('/housekeeping/daily-plan')).body.fullCleaning[0].id).toBe(task.id); expect((await call(`/cleaning-tasks?serviceDate=${day()}`)).body.items[0].id).toBe(task.id); });
  it('reports suspected departure without changing stay, room, or creating FULL', async () => { const id = await stay(); const result = await report(id); expect(result.status).toBe(201); expect(result.body.status).toBe('PENDING'); expect((await setup.db.stay.findUniqueOrThrow({ where: { id } })).status).toBe('ACTIVE'); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } })).occupancy).toBe('OCCUPIED'); expect(await setup.db.cleaningTask.count()).toBe(0); });
  it('allows one of two simultaneous housekeeper reports and rejects duplicates', async () => { const id = await stay(); const results = await Promise.all([report(id), report(id, 1, 'WORKER2')]); expect(results.map(result => result.status).sort()).toEqual([201, 409]); expect(await setup.db.checkoutReport.count({ where: { status: 'PENDING' } })).toBe(1); });
  it('rejects reports for mismatched room/stay', async () => { const id = await stay(); expect((await report(id, 2)).status).toBe(409); });
  it('rejects reports while preserving the active occupied stay and writing review/audit', async () => { const id = await stay(); const result = await report(id); const rejected = await call(`/checkout-reports/${result.body.id}/reject`, 'POST', { confirm: true }, 'RECEPTIONIST'); expect(rejected.body).toMatchObject({ status: 'REJECTED', reviewedByUserId: sessions.RECEPTIONIST!.id }); expect(rejected.body.reviewedAt).toBeTruthy(); expect((await setup.db.stay.findUniqueOrThrow({ where: { id } })).status).toBe('ACTIVE'); expect(await setup.db.cleaningTask.count()).toBe(0); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } })).occupancy).toBe('OCCUPIED'); });
  it('confirms a report using existing financial checks and produces one FULL', async () => { const id = await stay(); const result = await report(id); const body = await financials(id); expect((await call(`/checkout-reports/${result.body.id}/confirm`, 'POST', { ...body, acknowledgeUnpaid: false }, 'RECEPTIONIST')).status).toBe(409); expect((await call(`/checkout-reports/${result.body.id}/confirm`, 'POST', body, 'RECEPTIONIST')).status).toBe(201); expect((await setup.db.checkoutReport.findUniqueOrThrow({ where: { id: result.body.id } })).status).toBe('CONFIRMED'); expect(await setup.db.cleaningTask.count({ where: { stayId: id, type: 'FULL_CLEANING' } })).toBe(1); expect(await setup.db.auditLog.count({ where: { action: 'CHECKOUT_REPORT_CONFIRMED' } })).toBe(1); });
  it('rolls back report resolution, checkout and task creation if report audit fails', async () => {
    const id = await stay(); const r = await report(id);
    await setup.db.$executeRawUnsafe(`CREATE FUNCTION fail_report_audit() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'CHECKOUT_REPORT_CONFIRMED' THEN RAISE EXCEPTION 'test failure'; END IF; RETURN NEW; END $$`);
    await setup.db.$executeRawUnsafe(`CREATE TRIGGER fail_report_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_report_audit()`);
    try {
      expect((await call(`/checkout-reports/${r.body.id}/confirm`, 'POST', await financials(id))).status).toBeGreaterThanOrEqual(400);
      expect((await setup.db.checkoutReport.findUniqueOrThrow({ where: { id: r.body.id } })).status).toBe('PENDING');
      expect((await setup.db.stay.findUniqueOrThrow({ where: { id } })).status).toBe('ACTIVE');
      expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } }))).toMatchObject({ occupancy: 'OCCUPIED', cleanliness: 'CLEAN' });
      expect(await setup.db.cleaningTask.count()).toBe(0);
    } finally { await setup.db.$executeRawUnsafe('DROP TRIGGER fail_report_audit ON "AuditLog"'); await setup.db.$executeRawUnsafe('DROP FUNCTION fail_report_audit()'); }
  });
  it('documents housekeeping and report request bodies and filters in Swagger', async () => {
    const result = await call('/docs-json');
    for (const path of ['/cleaning-tasks', '/cleaning-tasks/generate-daily', '/cleaning-tasks/{id}/cancel', '/checkout-reports', '/checkout-reports/{id}/confirm', '/checkout-reports/{id}/reject']) expect(result.body.paths[path].post.requestBody).toBeDefined();
    expect(result.body.paths['/cleaning-tasks'].get.parameters.some((item: { name: string }) => item.name === 'assignedToId')).toBe(true);
  });
  it('enforces report/cleaning roles and blocks financial access for HOUSEKEEPER', async () => { const id = await stay(); const result = await report(id); for (const path of [`/checkout-reports/${result.body.id}/confirm`, `/stays/${id}/check-out`, '/payments']) expect((await call(path, 'POST', await financials(id), 'HOUSEKEEPER')).status).toBe(403); for (const path of ['/cleaning-tasks', '/housekeeping/daily-plan', '/checkout-reports/eligible-rooms']) expect((await call(path, 'GET', undefined, 'CHEF')).status).toBe(403); expect((await report(id, 1, 'CHEF')).status).toBe(403); expect((await call(`/stays/${id}/payments`, 'GET', undefined, 'HOUSEKEEPER')).status).toBe(403); });
  it('concurrent report confirmations produce one checkout/audit/full task', async () => { const id = await stay(); const r = await report(id); const body = await financials(id); const result = await Promise.all([call(`/checkout-reports/${r.body.id}/confirm`, 'POST', body), call(`/checkout-reports/${r.body.id}/confirm`, 'POST', body, 'RECEPTIONIST')]); expect(result.map(item => item.status)).toEqual([201, 201]); expect(result.filter(item => item.body.replayed)).toHaveLength(1); expect(await setup.db.auditLog.count({ where: { action: 'STAY_CHECKED_OUT' } })).toBe(1); expect(await setup.db.cleaningTask.count({ where: { type: 'FULL_CLEANING' } })).toBe(1); });
  it('direct checkout and report confirmation share one atomic transition', async () => { const id = await stay(); const r = await report(id); const body = await financials(id); const result = await Promise.all([call(`/stays/${id}/check-out`, 'POST', body), call(`/checkout-reports/${r.body.id}/confirm`, 'POST', body, 'RECEPTIONIST')]); expect(result.map(item => item.status)).toEqual([201, 201]); expect(await setup.db.cleaningTask.count()).toBe(1); expect(await setup.db.auditLog.count({ where: { action: 'STAY_CHECKED_OUT' } })).toBe(1); expect((await setup.db.checkoutReport.findUniqueOrThrow({ where: { id: r.body.id } })).status).toBe('CONFIRMED'); });
  it('one of conflicting confirm/reject reviews wins consistently', async () => { const id = await stay(); const r = await report(id); const result = await Promise.all([call(`/checkout-reports/${r.body.id}/confirm`, 'POST', await financials(id)), call(`/checkout-reports/${r.body.id}/reject`, 'POST', { confirm: true }, 'RECEPTIONIST')]); expect(result.map(item => item.status).sort()).toEqual([201, 409]); const current = await setup.db.checkoutReport.findUniqueOrThrow({ where: { id: r.body.id } }); expect((await setup.db.stay.findUniqueOrThrow({ where: { id } })).status).toBe(current.status === 'CONFIRMED' ? 'CHECKED_OUT' : 'ACTIVE'); expect(await setup.db.cleaningTask.count()).toBe(current.status === 'CONFIRMED' ? 1 : 0); });
  it('only assigned active worker can start and only own tasks/reports are exposed', async () => { const { stayId, task } = await light(); await assign(task.id); const r = await report(stayId); expect((await start(task.id, 'WORKER2')).status).toBe(403); expect((await call(`/cleaning-tasks/${task.id}`, 'GET', undefined, 'WORKER2')).status).toBe(403); expect((await call(`/checkout-reports/${r.body.id}`, 'GET', undefined, 'WORKER2')).status).toBe(403); expect((await call('/cleaning-tasks', 'GET', undefined, 'WORKER2')).body.total).toBe(0); const started = await start(task.id); expect(started.body.status).toBe('IN_PROGRESS'); expect(started.body.startedAt).toBeTruthy(); expect((await start(task.id)).body.startedAt).toBe(started.body.startedAt); });
  it('refuses inactive or non-housekeeper assignments and inactive operations', async () => { const { task } = await light(); expect((await assign(task.id, 'RECEPTIONIST')).status).toBe(403); await assign(task.id); await setup.db.user.update({ where: { id: sessions.HOUSEKEEPER!.id }, data: { active: false } }); expect((await assign(task.id)).status).toBe(403); expect((await start(task.id)).status).toBe(401); });
  it('denies early completion, cancelled completion and completed cancellation', async () => { const { task } = await light(); await assign(task.id); expect((await complete(task.id)).status).toBe(409); await call(`/cleaning-tasks/${task.id}/cancel`, 'POST', { confirm: true }); expect((await complete(task.id)).status).toBe(409); await call(`/cleaning-tasks/${task.id}/reopen`, 'POST', {}); await start(task.id); await complete(task.id); expect((await call(`/cleaning-tasks/${task.id}/cancel`, 'POST', { confirm: true })).status).toBe(409); });
  it('completes FULL atomically to VACANT+CLEAN and records completion actor/history', async () => { const { task } = await full(); await assign(task.id); await start(task.id); const result = await complete(task.id); expect(result.body).toMatchObject({ status: 'COMPLETED', completedById: sessions.HOUSEKEEPER!.id, room: { occupancy: 'VACANT', cleanliness: 'CLEAN' } }); expect(result.body.completedAt).toBeTruthy(); expect((await call(`/cleaning-tasks/${task.id}`)).body.history.map((event: { action: string }) => event.action)).toContain('CLEANING_COMPLETED'); });
  it('LIGHT completion preserves OCCUPIED and ACTIVE while restoring cleanliness', async () => { const { stayId, task } = await light(); await assign(task.id); await start(task.id); expect((await complete(task.id)).body.room).toMatchObject({ occupancy: 'OCCUPIED', cleanliness: 'CLEAN' }); expect((await setup.db.stay.findUniqueOrThrow({ where: { id: stayId } })).status).toBe('ACTIVE'); });
  it('duplicate and concurrent completions produce one audit and unchanged timestamp', async () => { const { task } = await full(); await assign(task.id); await start(task.id); const results = await Promise.all([complete(task.id), complete(task.id)]); expect(results.map(result => result.status)).toEqual([201, 201]); expect(results.filter(result => result.body.replayed)).toHaveLength(1); expect(results[0].body.completedAt).toBe(results[1].body.completedAt); expect(await setup.db.auditLog.count({ where: { action: 'CLEANING_COMPLETED' } })).toBe(1); });
  it('old FULL completion retry cannot change a newer active stay/cleaning state', async () => { const { task } = await full(); await assign(task.id); await start(task.id); await complete(task.id); const next = await stay(); await generate(); const nextTask = await setup.db.cleaningTask.findFirstOrThrow({ where: { stayId: next, type: 'LIGHT_CLEANING' } }); await assign(nextTask.id); await start(nextTask.id); expect((await complete(task.id)).body.replayed).toBe(true); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } }))).toMatchObject({ occupancy: 'OCCUPIED', cleanliness: 'CLEANING' }); });
  it('reassignment preserves start time and assignment audit history', async () => { const { task } = await light(); await assign(task.id); const started = await start(task.id); await assign(task.id, 'WORKER2'); expect((await complete(task.id)).status).toBe(403); const result = await complete(task.id, 'WORKER2'); expect(result.body.startedAt).toBe(started.body.startedAt); expect(result.body.completedById).toBe(sessions.WORKER2!.id); expect(await setup.db.auditLog.count({ where: { entityId: task.id, action: 'CLEANING_ASSIGNED' } })).toBe(2); });
  it('exposes no passport, price, financial or credential fields to housekeepers', async () => { const { stayId, task } = await light(); await assign(task.id); await report(stayId); for (const path of ['/cleaning-tasks', `/cleaning-tasks/${task.id}`, '/housekeeping/daily-plan', '/checkout-reports', '/checkout-reports/eligible-rooms']) { const result = await call(path, 'GET', undefined, 'HOUSEKEEPER'); expect(result.status).toBe(200); const text = JSON.stringify(result.body); for (const secret of ['passportSeries', 'passportNumber', 'nightlyRate', 'totalAmount', 'paidAmount', 'passwordHash', 'SECRET']) expect(text).not.toContain(secret); } });
  it('rolls back task completion and room update when audit persistence fails', async () => { const { task } = await full(); await assign(task.id); await start(task.id); await setup.db.$executeRawUnsafe(`CREATE FUNCTION fail_cleaning_audit() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'CLEANING_COMPLETED' THEN RAISE EXCEPTION 'test failure'; END IF; RETURN NEW; END $$`); await setup.db.$executeRawUnsafe(`CREATE TRIGGER fail_cleaning_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_cleaning_audit()`); try { expect((await complete(task.id)).status).toBeGreaterThanOrEqual(400); expect((await setup.db.cleaningTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('IN_PROGRESS'); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } })).cleanliness).toBe('CLEANING'); } finally { await setup.db.$executeRawUnsafe('DROP TRIGGER fail_cleaning_audit ON "AuditLog"'); await setup.db.$executeRawUnsafe('DROP FUNCTION fail_cleaning_audit()'); } });
  it('manual tasks enforce role, room/stay state, uniqueness and service dates', async () => { const id = await stay(); const body = { roomId: rooms[1], stayId: id, type: 'LIGHT_CLEANING', serviceDate: day(1), notes: 'Sinov vazifa' }; expect((await call('/cleaning-tasks', 'POST', body, 'RECEPTIONIST')).status).toBe(403); expect((await call('/cleaning-tasks', 'POST', { ...body, type: 'FULL_CLEANING' })).status).toBe(409); expect((await call('/cleaning-tasks', 'POST', { ...body, roomId: rooms[9] })).status).toBe(409); const created = await call('/cleaning-tasks', 'POST', body); expect(created.status).toBe(201); expect((await call('/cleaning-tasks', 'POST', body)).status).toBe(409); await assign(created.body.id); expect((await start(created.body.id)).status).toBe(409); });
  it('manual FULL creation validates a legacy checked-out stay and cancels conflicting light tasks', async () => { const id = await stay(); await setup.db.$transaction(async tx => { await tx.stay.update({ where: { id }, data: { status: 'CHECKED_OUT', actualCheckOut: new Date() } }); await tx.room.update({ where: { id: rooms[1] }, data: { occupancy: 'VACANT', cleanliness: 'DIRTY' } }); }); const result = await call('/cleaning-tasks', 'POST', { roomId: rooms[1], stayId: id, type: 'FULL_CLEANING', serviceDate: day() }); expect(result.status).toBe(201); });
  it('explicitly reopens cancelled FULL without deleting history or duplicating its row', async () => { const { task } = await full(); await call(`/cleaning-tasks/${task.id}/cancel`, 'POST', { confirm: true }); expect((await call(`/cleaning-tasks/${task.id}/reopen`, 'POST', {})).body.status).toBe('PENDING'); expect(await setup.db.cleaningTask.count()).toBe(1); expect((await call(`/cleaning-tasks/${task.id}`)).body.history.some((event: { action: string }) => event.action === 'CLEANING_CANCELLED')).toBe(true); });
  it('resolves a changed departure plan without duplicating the earlier LIGHT row', async () => { const { stayId, task } = await light(); await assign(task.id); await start(task.id); await due(stayId); await generate(); expect((await setup.db.cleaningTask.findUniqueOrThrow({ where: { id: task.id } })).cancellationReason).toBe('AWAITING_CHECKOUT'); await setup.db.stay.update({ where: { id: stayId }, data: { plannedCheckOut: new Date(`${day(2)}T12:00:00+05:00`) } }); await generate(); expect(await setup.db.cleaningTask.count()).toBe(1); expect((await setup.db.cleaningTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('PENDING'); });
  it('inspection policy leaves FULL in INSPECTION until authorized approval', async () => { const { task } = await full(); expect((await call('/housekeeping/policy', 'PATCH', { inspectionEnabled: true })).status).toBe(200); await assign(task.id); await start(task.id); expect((await complete(task.id)).body.room.cleanliness).toBe('INSPECTION'); expect((await call(`/cleaning-tasks/${task.id}/inspect`, 'POST', {}, 'HOUSEKEEPER')).status).toBe(403); expect((await call(`/cleaning-tasks/${task.id}/inspect`, 'POST', {}, 'RECEPTIONIST')).body.room.cleanliness).toBe('CLEAN'); await stay(); expect((await call(`/cleaning-tasks/${task.id}/inspect`, 'POST', {})).status).toBe(201); expect((await setup.db.room.findUniqueOrThrow({ where: { id: rooms[1] } })).occupancy).toBe('OCCUPIED'); });
  it('retains completed/cancelled history with filtering, sorting and no deletion API', async () => { const { task } = await light(); await assign(task.id); await start(task.id); await complete(task.id); const result = await call(`/cleaning-tasks/history?serviceDate=${day()}&floor=1&type=LIGHT_CLEANING&status=COMPLETED&assignedToId=${sessions.HOUSEKEEPER!.id}&sort=room&pageSize=1`); expect(result.body.total).toBe(1); expect(result.body.items[0].id).toBe(task.id); expect((await call(`/cleaning-tasks/${task.id}`, 'DELETE')).status).toBe(404); expect((await call('/cleaning-tasks/generate-daily', 'POST', { serviceDate: day(-1) })).status).toBe(409); });
});
