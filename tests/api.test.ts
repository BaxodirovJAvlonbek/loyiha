import { randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../apps/api/src/app';
import { bootstrapAdmin } from '../apps/api/src/bootstrap-admin';
import { seedHotel } from '../prisma/seed';
import { testDatabase } from './support/database';
import { csrfToken, hashToken, newToken } from '../apps/api/src/security';

describe('Phase 2 API through HTTP and real Prisma database adapter', () => {
  let setup: Awaited<ReturnType<typeof testDatabase>>;
  let app: INestApplication;
  let origin: string;
  const webOrigin = 'http://localhost:3000';
  const password = randomBytes(24).toString('hex');
  let admin: { cookie: string; csrf: string };
  let receptionist: typeof admin;
  let chef: typeof admin;
  let housekeeper: typeof admin;
  let guestId: string;
  let roomId: string;
  let stayId: string;
  const suffix = randomBytes(4).toString('hex');
  const departure = '2030-12-01';
  const guest = { firstName: 'Sinov', lastName: 'Mehmon', passportSeries: 'TEST', passportNumber: suffix, nationality: 'UZ' };

  async function call(path: string, method = 'GET', body?: unknown, session = admin, extra: Record<string, string> = {}) {
    const response = await fetch(`${origin}${path}`, { method,
      headers: { origin: webOrigin, 'content-type': 'application/json', ...(session ? { cookie: session.cookie, 'x-csrf-token': session.csrf } : {}), ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // HTTP response shapes differ per endpoint; assertions below validate each contract.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const payload: any = await response.json();
    return { status: response.status, headers: response.headers, body: payload };
  }
  async function login(username: string) {
    const result = await call('/auth/login', 'POST', { username, password });
    expect(result.status).toBe(201);
    return { cookie: result.headers.get('set-cookie')!.split(';')[0]!, csrf: result.body.csrfToken as string };
  }
  beforeAll(async () => {
    process.env.WEB_ORIGINS = `${webOrigin},https://javlonbee.tail410de4.ts.net`;
    setup = await testDatabase();
    await promisify(execFile)(process.execPath, ['--import', 'tsx', resolve('prisma/seed.ts')], { env: { ...process.env, DATABASE_URL: setup.url } });
    await setup.db.room.updateMany({ where: { sellable: true }, data: { nightlyRate: 100000n } });
    app = await createApp(setup.db);
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
    // Isolated database only: do not reuse production or user-managed databases for this suite.
    const existing = await setup.db.user.findFirst({ where: { role: 'ADMIN' } });
    if (existing) throw new Error('API tests require a disposable database without existing users');
    await promisify(execFile)(process.execPath, ['--import', 'tsx', resolve('apps/api/src/bootstrap-admin.ts')], {
      env: { ...process.env, DATABASE_URL: setup.url, BOOTSTRAP_ADMIN_USERNAME: `admin_${suffix}`, BOOTSTRAP_ADMIN_PASSWORD: password },
    });
    admin = await login(`admin_${suffix}`);
  }, 60000);
  afterAll(async () => { if (app) await app.close(); if (setup) await setup.close(); });

  it('seeds idempotently and refuses altered inventory even when totals match', async () => {
    await seedHotel(setup.db);
    expect(await setup.db.room.count()).toBe(22);
    await setup.db.room.update({ where: { number: 1 }, data: { floor: 2 } });
    await expect(seedHotel(setup.db)).rejects.toThrow(/differs/);
    await setup.db.room.update({ where: { number: 1 }, data: { floor: 1 } });
  });
  it('refuses a second bootstrap administrator', async () => {
    await expect(bootstrapAdmin(setup.db, `other_${suffix}`, password)).rejects.toThrow(/already exists/);
  });
  it('documents the implemented API body and query contracts', async () => {
    const result = await call('/docs-json');
    expect(result.status).toBe(200);
    expect(result.body.paths['/stays/check-in'].post.requestBody).toBeDefined();
    expect(result.body.paths['/guests'].get.parameters.some((item: { name: string }) => item.name === 'passportNumber')).toBe(true);
  });
  it('uses HttpOnly SameSite cookies and stores only a hash', async () => {
    const result = await call('/auth/login', 'POST', { username: `admin_${suffix}`, password });
    expect(result.headers.get('set-cookie')).toContain('HttpOnly');
    expect(result.headers.get('set-cookie')).toContain('SameSite=Strict');
    const raw = admin.cookie.split('=')[1];
    expect(await setup.db.authSession.findFirst({ where: { tokenHash: raw } })).toBeNull();
    expect((await call('/auth/me')).body.user.role).toBe('ADMIN');
  });
  it('supports host-only HTTPS Secure cookies and local HTTP cookies, and rejects expired sessions', async () => {
    const previous = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      const local = await call('/auth/login', 'POST', { username: `admin_${suffix}`, password }, admin, { 'x-forwarded-proto': 'https' });
      expect(local.headers.get('set-cookie')).not.toContain('Secure');
      const result = await call('/auth/login', 'POST', { username: `admin_${suffix}`, password }, admin, { origin: 'https://javlonbee.tail410de4.ts.net', 'x-forwarded-proto': 'http' });
      expect(result.status).toBe(201);
      expect(result.headers.get('set-cookie')).toContain('Secure');
      expect(result.headers.get('set-cookie')).not.toContain('Domain=');
      const remote = { cookie: result.headers.get('set-cookie')!.split(';')[0]!, csrf: result.body.csrfToken as string };
      expect((await call('/rooms', 'GET', undefined, remote)).status).toBe(200);
      expect((await call('/auth/logout', 'POST', {}, remote, { origin: 'https://javlonbee.tail410de4.ts.net', 'x-csrf-token': '0'.repeat(64) })).status).toBe(403);
      const logout = await call('/auth/logout', 'POST', {}, remote, { origin: 'https://javlonbee.tail410de4.ts.net' });
      expect(logout.status).toBe(201); expect(logout.headers.get('set-cookie')).toContain('Secure');
      expect((await call('/auth/me', 'GET', undefined, remote)).status).toBe(401);
    } finally { process.env.NODE_ENV = previous; }
    const token = newToken();
    const me = (await call('/auth/me')).body.user;
    await setup.db.authSession.create({ data: { userId: me.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() - 1000) } });
    expect((await call('/auth/me', 'GET', undefined, { cookie: `hotelos_session=${token}`, csrf: csrfToken(token) })).status).toBe(401);
  });
  it('denies anonymous access, wrong passwords and cross-site login', async () => {
    expect((await call('/guests', 'GET', undefined, { cookie: '', csrf: '' })).status).toBe(401);
    expect((await call('/auth/login', 'POST', { username: `admin_${suffix}`, password: 'wrong' })).status).toBe(401);
    expect((await call('/auth/login', 'POST', { username: `admin_${suffix}`, password }, admin, { origin: 'https://attacker.example' })).status).toBe(403);
  });
  it('creates staff with hashes, enforces admin-only account management and protects the last admin', async () => {
    for (const role of ['RECEPTIONIST', 'CHEF', 'HOUSEKEEPER']) {
      const result = await call('/users', 'POST', { username: `${role.toLowerCase()}_${suffix}`, password, role, displayName: role });
      expect(result.status).toBe(201);
      expect(result.body).not.toHaveProperty('passwordHash');
    }
    receptionist = await login(`receptionist_${suffix}`);
    chef = await login(`chef_${suffix}`);
    housekeeper = await login(`housekeeper_${suffix}`);
    expect((await call('/users', 'GET', undefined, receptionist)).status).toBe(403);
    const me = (await call('/auth/me')).body.user;
    expect((await call(`/users/${me.id}`, 'PATCH', { active: false })).status).toBe(409);
    expect((await setup.db.user.findUniqueOrThrow({ where: { id: me.id } })).passwordHash).toMatch(/^\$argon2id\$/);
  });
  it('rejects missing and malformed CSRF tokens', async () => {
    expect((await call('/guests', 'POST', guest, admin, { 'x-csrf-token': '' })).status).toBe(403);
    expect((await call('/guests', 'POST', guest, admin, { 'x-csrf-token': 'é'.repeat(64) })).status).toBe(403);
  });
  it('allows receptionist guest creation, validation, search, filters, edits and pagination', async () => {
    expect((await call('/guests', 'POST', { ...guest, firstName: '' }, receptionist)).status).toBe(400);
    const result = await call('/guests', 'POST', guest, receptionist);
    expect(result.status).toBe(201);
    guestId = result.body.id;
    expect((await call('/guests', 'POST', guest, receptionist)).status).toBe(409);
    expect((await call(`/guests?search=${suffix}&pageSize=1&nationality=UZ&sort=passportNumber`)).body.total).toBe(1);
    expect((await call(`/guests/${guestId}`, 'PATCH', { ...guest, firstName: 'Tahrir' }, receptionist)).status).toBe(200);
    expect((await call('/guests?pageSize=101')).status).toBe(400);
    expect((await call(`/guests/${randomUUID()}`)).status).toBe(404);
  });
  it('prevents chef and housekeeper reading passports, financial records or managing hotel records', async () => {
    for (const session of [chef, housekeeper]) {
      for (const path of ['/guests', `/guests/${guestId}`, '/stays', '/rooms', '/users']) {
        const result = await call(path, 'GET', undefined, session);
        expect(result.status).toBe(403);
        expect(JSON.stringify(result.body)).not.toContain(guest.passportNumber);
      }
      expect((await call('/stays/check-in', 'POST', {}, session)).status).toBe(403);
    }
  });
  it('returns exact room inventory, serializes money, and limits prices to admin', async () => {
    const result = await call('/rooms');
    expect(result.body).toHaveLength(22);
    roomId = result.body.find((room: { number: number }) => room.number === 1).id;
    expect(typeof result.body[0].nightlyRate).toBe('string');
    expect((await call(`/rooms/${roomId}`, 'PATCH', { nightlyRate: '200000' }, receptionist)).status).toBe(403);
    expect((await call(`/rooms/${roomId}`, 'PATCH', { nightlyRate: '200000' })).status).toBe(200);
    expect((await call(`/rooms/${roomId}`, 'PATCH', { capacity: 100 })).status).toBe(400);
  });
  it('rejects staff room, capacity overflow and dirty rooms', async () => {
    const rooms = (await call('/rooms')).body;
    const checkIn = (id: string, ids: string[]) => call('/stays/check-in', 'POST', { roomId: id, guestIds: ids, primaryGuestId: ids[0], departureDate: departure }, receptionist);
    expect((await checkIn(rooms.find((room: { number: number }) => room.number === 9).id, [guestId])).status).toBe(409);
    const additional = await setup.db.guest.create({ data: { ...guest, passportNumber: `${suffix}b` } });
    expect((await checkIn(rooms.find((room: { number: number }) => room.number === 8).id, [guestId, additional.id])).status).toBe(409);
    await setup.db.room.update({ where: { id: roomId }, data: { cleanliness: 'DIRTY' } });
    expect((await checkIn(roomId, [guestId])).status).toBe(409);
    await setup.db.room.update({ where: { id: roomId }, data: { cleanliness: 'CLEAN' } });
  });
  it('checks in atomically with default noon checkout, prevents duplicate active stays and retains guest history', async () => {
    const body = { roomId, guestIds: [guestId], primaryGuestId: guestId, departureDate: departure };
    const result = await call('/stays/check-in', 'POST', body, receptionist);
    expect(result.status).toBe(201);
    stayId = result.body.id;
    await setup.db.stay.findUniqueOrThrow({ where: { id: stayId }, include: { guests: { include: { guest: true } }, payments: true } });
    expect(result.body.plannedCheckOut).toBe(`${departure}T07:00:00.000Z`);
    expect((await call(`/rooms/${roomId}`)).body.occupancy).toBe('OCCUPIED');
    expect((await call('/stays/check-in', 'POST', body, receptionist)).status).toBe(409);
    expect((await call(`/guests/${guestId}`)).body.stays[0].stay.id).toBe(stayId);
    expect((await call(`/rooms/${roomId}`, 'PATCH', { occupancy: 'VACANT' })).status).toBe(409);
  });
  it('edits planned departure without performing checkout and records non-PII audit events', async () => {
    expect((await call(`/stays/${stayId}`, 'PATCH', { departureDate: '2030-12-02', notes: 'Test' }, receptionist)).status).toBe(200);
    expect((await call(`/stays/${stayId}`)).body.status).toBe('ACTIVE');
    const logs = await setup.db.auditLog.findMany();
    expect(logs.some(log => log.action === 'STAY_CHECKED_IN')).toBe(true);
    expect(JSON.stringify(logs)).not.toContain(guest.passportNumber);
  });
  it('allows exactly one of two simultaneous receptionists to check into a room', async () => {
    const room = await setup.db.room.findUniqueOrThrow({ where: { number: 2 } });
    const people = await Promise.all(['a', 'b'].map(letter => setup.db.guest.create({ data: { ...guest, passportNumber: `${suffix}race${letter}` } })));
    const results = await Promise.all(people.map(person => call('/stays/check-in', 'POST', { roomId: room.id, guestIds: [person.id], primaryGuestId: person.id, departureDate: departure }, receptionist)));
    expect(results.map(result => result.status).sort()).toEqual([201, 409]);
    expect(await setup.db.stay.count({ where: { roomId: room.id, status: 'ACTIVE' } })).toBe(1);
  });
  it('prevents concurrent registration of one guest into two rooms', async () => {
    const person = await setup.db.guest.create({ data: { ...guest, passportNumber: `${suffix}racesame` } });
    const rooms = await setup.db.room.findMany({ where: { number: { in: [3, 4] } } });
    const results = await Promise.all(rooms.map(room => call('/stays/check-in', 'POST', { roomId: room.id, guestIds: [person.id], primaryGuestId: person.id, departureDate: departure }, receptionist)));
    expect(results.map(result => result.status).sort()).toEqual([201, 409]);
  });
  it('revokes sessions immediately when an account is disabled and makes logout effective', async () => {
    const me = (await call('/auth/me', 'GET', undefined, chef)).body.user;
    expect((await call(`/users/${me.id}`, 'PATCH', { active: false })).status).toBe(200);
    expect((await call('/auth/me', 'GET', undefined, chef)).status).toBe(401);
    expect((await call('/auth/logout', 'POST', {}, housekeeper)).status).toBe(201);
    expect((await call('/auth/me', 'GET', undefined, housekeeper)).status).toBe(401);
    const reception = (await call('/auth/me', 'GET', undefined, receptionist)).body.user;
    expect((await call(`/users/${reception.id}`, 'PATCH', { password: randomBytes(24).toString('hex') })).status).toBe(200);
    expect((await call('/auth/me', 'GET', undefined, receptionist)).status).toBe(401);
  });
  it('rate-limits login attempts', async () => {
    let status = 0;
    for (let i = 0; i < 11; i++) status = (await call('/auth/login', 'POST', { username: `admin_${suffix}`, password: 'wrong' })).status;
    expect(status).toBe(429);
  });
});
