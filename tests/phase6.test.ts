import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { createApp } from '../apps/api/src/app';
import { hashPassword } from '../apps/api/src/auth';
import { csrfToken, hashToken, newToken } from '../apps/api/src/security';
import { PdfRendererService, type DocumentSnapshot } from '../apps/api/src/document-templates';
import { DocumentService } from '../apps/api/src/documents';
import { seedHotel } from '../prisma/seed';
import { testDatabase } from './support/database';
import { hotelDay } from '../apps/api/src/hotel-time';

describe('Phase 6 native PostgreSQL document, settings and audit acceptance', () => {
  let setup: Awaited<ReturnType<typeof testDatabase>>;
  let app: INestApplication;
  let url: string;
  let roomId: string;
  const sessions: Record<string, { id: string; cookie: string; csrf: string }> = {};
  const profile = { name: 'Sinov mehmonxonasi', legalName: 'Sinov tashkiloti', address: 'Toshkent shahri, Sinov ko‘chasi 10', phone: '+998 00 000 00 00', email: 'test@example.test', receiptFooter: 'Tashrifingiz uchun rahmat. O‘g‘iloy, G‘ayrat, Ўзбекистон.', receiptWidthMm: 80 };
  async function call(path: string, method = 'GET', body?: unknown, role = 'ADMIN', overrides: Record<string, string> = {}) {
    const session = sessions[role]!;
    const response = await fetch(`${url}${path}`, { method, headers: { origin: 'http://localhost:3000', 'content-type': 'application/json', cookie: session.cookie, 'x-csrf-token': session.csrf, ...overrides }, body: body === undefined ? undefined : JSON.stringify(body) });
    // Runtime endpoint contracts are asserted per scenario.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: response.status, body: await response.json() as any };
  }
  async function stay() {
    return setup.db.$transaction(async tx => {
      const guest = await tx.guest.create({ data: { firstName: 'O‘g‘iloy', lastName: 'G‘ayratova', middleName: 'Ўзбекистон', nationality: 'UZ', passportSeries: 'SECRET', passportNumber: randomBytes(8).toString('hex') } });
      const date = hotelDay();
      const result = await tx.stay.create({ data: { roomId, actualCheckIn: new Date(date.start.getTime() - 86400000), plannedCheckIn: new Date(date.start.getTime() - 86400000), plannedCheckOut: new Date(date.end.getTime() + 86400000), nightlyRate: 100000n, totalAmount: 300000n, guests: { create: { guestId: guest.id, isPrimary: true } } } });
      await tx.room.update({ where: { id: roomId }, data: { occupancy: 'OCCUPIED', cleanliness: 'CLEAN' } });
      return result;
    });
  }
  async function pay(stayId: string, amount = '50000', method = 'CASH') { const result = await call('/payments', 'POST', { stayId, amount, method, idempotencyKey: randomUUID() }, 'RECEPTIONIST'); expect(result.status).toBe(201); return result.body.payment.id as string; }
  async function checkout(stayId: string) { const account = await call(`/stays/${stayId}/payments`); expect((await call(`/stays/${stayId}/check-out`, 'POST', { confirm: true, acknowledgeUnpaid: true, expectedTotalAmount: account.body.billing.totalAmount, expectedPaidAmount: account.body.billing.paidAmount })).status).toBe(201); }
  const issue = (stayId: string, extra: Record<string, unknown> = {}, role = 'RECEPTIONIST') => call('/documents', 'POST', { stayId, type: 'PAYMENT_SUMMARY', requestKey: randomUUID(), ...extra }, role);
  async function bytes(id: string, role = 'ADMIN') { const result = await fetch(`${url}/documents/${id}/pdf`, { headers: { cookie: sessions[role]!.cookie } }); return { status: result.status, headers: result.headers, bytes: Buffer.from(await result.arrayBuffer()) }; }
  beforeAll(async () => {
    setup = await testDatabase(); await seedHotel(setup.db); roomId = (await setup.db.room.findUniqueOrThrow({ where: { number: 15 } })).id;
    const passwordHash = await hashPassword(randomBytes(24).toString('hex'));
    for (const role of ['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPER', 'CHEF'] as const) {
      const user = await setup.db.user.create({ data: { username: role.toLowerCase(), role, passwordHash } });
      const token = newToken(); await setup.db.authSession.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600000) } });
      sessions[role] = { id: user.id, cookie: `hotelos_session=${token}`, csrf: csrfToken(token) };
    }
    app = await createApp(setup.db); await app.listen(0, '127.0.0.1'); url = await app.getUrl();
  }, 60000);
  beforeEach(async () => {
    await setup.db.$executeRawUnsafe('TRUNCATE "Document", "DocumentCounter", "Notification", "AuditLog", "CheckoutReport", "CleaningTask", "Payment", "StayGuest", "Stay", "Guest" CASCADE');
    await setup.db.room.updateMany({ data: { occupancy: 'VACANT', cleanliness: 'CLEAN' } });
    await setup.db.setting.deleteMany({ where: { key: 'hotelProfile' } });
    expect((await call('/settings/hotel', 'PATCH', profile)).status).toBe(200);
  });
  afterAll(async () => { await app?.close(); await setup?.close(); });

  it('issues a real departure PDF using actual checkout and immutable metadata', async () => {
    const s = await stay(); await checkout(s.id); const result = await issue(s.id, { type: 'DEPARTURE' }); expect(result.status).toBe(201);
    const detail = await call(`/documents/${result.body.id}`); expect(detail.body.snapshot.actualCheckOut).toBeTruthy(); expect(detail.body.snapshot.actualCheckOut).not.toBe(s.plannedCheckOut.toISOString());
    const file = await bytes(result.body.id); expect(file.status).toBe(200); expect(file.bytes.subarray(0, 5).toString()).toBe('%PDF-'); expect(file.headers.get('cache-control')).toBe('no-store'); expect(createHash('sha256').update(file.bytes).digest('hex')).toBe(result.body.checksum);
    const pdf = await PDFDocument.load(file.bytes); expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.28, 1); expect(pdf.getPage(0).getHeight()).toBeCloseTo(841.89, 1);
    expect(JSON.stringify(detail.body.snapshot)).not.toContain('SECRET');
    await mkdir('.impeccable/review/pdf', { recursive: true }); await writeFile('.impeccable/review/pdf/departure.pdf', file.bytes);
  });
  it('tariffs preserve checked-out stay debt, recorded payment and immutable receipt bytes', async () => {
    const s = await stay(); const paymentId = await pay(s.id); await checkout(s.id);
    const receipt = await issue(s.id, { type: 'PAYMENT_RECEIPT', paymentId }); expect(receipt.status).toBe(201);
    const original = await bytes(receipt.body.id); const originalDocument = await setup.db.document.findUniqueOrThrow({ where: { id: receipt.body.id } }); const originalStay = await setup.db.stay.findUniqueOrThrow({ where: { id: s.id } }); const originalPayment = await setup.db.payment.findUniqueOrThrow({ where: { id: paymentId } }); const originalAccount = (await call(`/stays/${s.id}/payments`)).body.billing;
    const room = await setup.db.room.findUniqueOrThrow({ where: { id: roomId } });
    expect((await call('/room-tariffs/apply', 'POST', { operation: 'INDIVIDUAL', changes: [{ roomId, expectedVersion: room.version, nightlyRate: '250000' }], confirm: true })).status).toBe(201);
    expect(await setup.db.stay.findUniqueOrThrow({ where: { id: s.id } })).toEqual(originalStay); expect(await setup.db.payment.findUniqueOrThrow({ where: { id: paymentId } })).toEqual(originalPayment); expect(await setup.db.document.findUniqueOrThrow({ where: { id: receipt.body.id } })).toEqual(originalDocument); expect((await call(`/stays/${s.id}/payments`)).body.billing).toEqual(originalAccount); expect((await bytes(receipt.body.id)).bytes.equals(original.bytes)).toBe(true);
  });
  it('refuses completed-departure documents before actual checkout', async () => { const s = await stay(); expect((await issue(s.id, { type: 'DEPARTURE' })).status).toBe(409); expect(await setup.db.document.count()).toBe(0); });
  it('transaction receipt identifies one completed payment and honest cumulative balances', async () => {
    const s = await stay(); const first = await pay(s.id, '50000', 'CASH'); const second = await pay(s.id, '75000', 'CARD');
    const result = await issue(s.id, { type: 'PAYMENT_RECEIPT', paymentId: first }); expect(result.status).toBe(201);
    const data = (await call(`/documents/${result.body.id}`)).body.snapshot;
    expect(data.payment).toMatchObject({ id: first, amount: '50000', method: 'CASH' }); expect(data).toMatchObject({ paidAmount: '125000', remainingBalance: '175000', totalAmount: '300000' });
    const other = await issue(s.id, { type: 'PAYMENT_RECEIPT', paymentId: second }); expect(other.body.number).not.toBe(result.body.number);
    const print = await fetch(`${url}/documents/${result.body.id}/print`, { headers: { cookie: sessions.ADMIN!.cookie } }); const html = await print.text(); expect(html).toContain('Ushbu tranzaksiya'); expect(html).toContain('fiskal');
    expect(html).not.toContain('SECRET'); expect(html).not.toContain('<script');
  });
  it('summary preserves multiple distinct transactions and exact integer totals', async () => {
    const s = await stay(); await pay(s.id); await pay(s.id, '60000', 'CARD');
    const doc = await issue(s.id); const data = (await call(`/documents/${doc.body.id}`)).body.snapshot;
    expect(data.payments).toHaveLength(2); expect(data.paidAmount).toBe('110000'); expect(data.remainingBalance).toBe('190000');
    expect(data.payment).toBeNull();
  });
  it('rejects missing, nonexistent, pending or mismatched payment references', async () => {
    const s = await stay(); expect((await issue(s.id, { type: 'PAYMENT_RECEIPT' })).status).toBe(400);
    expect((await issue(s.id, { type: 'PAYMENT_RECEIPT', paymentId: randomUUID() })).status).toBe(409);
    const id = await pay(s.id); await setup.db.payment.update({ where: { id }, data: { status: 'PENDING' } });
    expect((await issue(s.id, { type: 'PAYMENT_RECEIPT', paymentId: id })).status).toBe(409);
  });
  it('serializes concurrent numbers and payload-bound retry keys', async () => {
    const s = await stay(); const requestKey = randomUUID();
    const results = await Promise.all([issue(s.id, { requestKey }), issue(s.id, { requestKey })]);
    expect(results.map(result => result.status)).toEqual([201, 201]); expect(results[0]!.body.id).toBe(results[1]!.body.id); expect(await setup.db.document.count()).toBe(1);
    const unique = await Promise.all([issue(s.id), issue(s.id)]); expect(new Set(unique.map(result => result.body.number)).size).toBe(2);
    expect((await issue(s.id, { requestKey, format: 'NARROW' })).status).toBe(409);
  });
  it('retains exact original bytes after hotel/guest/payment changes', async () => {
    const s = await stay(); await pay(s.id); const original = await issue(s.id); const first = await bytes(original.body.id);
    await call('/settings/hotel', 'PATCH', { ...profile, name: 'Yangi mehmonxona', address: 'Yangi manzil, Samarqand 20' });
    await pay(s.id); await setup.db.guest.updateMany({ data: { firstName: 'O‘zgargan' } });
    expect((await bytes(original.body.id)).bytes.equals(first.bytes)).toBe(true);
    const next = await issue(s.id); const newer = (await call(`/documents/${next.body.id}`)).body.snapshot;
    expect(newer.hotel.name).toBe('Yangi mehmonxona'); expect(newer.paidAmount).toBe('100000');
  });
  it('requires explicit replacement reason, preserves old content and audits new version', async () => {
    const s = await stay(); const first = await issue(s.id); const old = await bytes(first.body.id);
    expect((await issue(s.id, { replacesId: first.body.id })).status).toBe(400);
    const newer = await issue(s.id, { replacesId: first.body.id, reason: 'Rekvizitlar aniqlashtirildi' }); expect(newer.status).toBe(201);
    expect((await call(`/documents/${first.body.id}`)).body.status).toBe('SUPERSEDED'); expect((await bytes(first.body.id)).bytes.equals(old.bytes)).toBe(true);
    expect((await issue(s.id, { replacesId: first.body.id, reason: 'Yana almashtirish' })).status).toBe(409);
    expect(await setup.db.auditLog.count({ where: { action: 'DOCUMENT_REISSUED' } })).toBe(1);
  });
  it('database rejects edits and deletion of issued snapshots/PDFs', async () => {
    const s = await stay(); const result = await issue(s.id);
    await expect(setup.db.document.update({ where: { id: result.body.id }, data: { snapshot: {} } })).rejects.toThrow();
    await expect(setup.db.document.delete({ where: { id: result.body.id } })).rejects.toThrow();
  });
  it('missing hotel profile fails explicitly without fictional branding', async () => {
    const s = await stay(); await setup.db.setting.delete({ where: { key: 'hotelProfile' } }); const result = await issue(s.id);
    expect(result.status).toBe(409); expect(result.body.message).toContain('Sozlamalarda'); expect(await setup.db.document.count()).toBe(0);
  });
  it('render failure rolls back number, document and audit; retry remains safe', async () => {
    const s = await stay(); const requestKey = randomUUID(); const renderer = app.get(PdfRendererService); const spy = vi.spyOn(renderer, 'render').mockRejectedValueOnce(new Error('Private renderer failure'));
    try { expect((await issue(s.id, { requestKey })).status).toBe(500); expect(await setup.db.document.count()).toBe(0); expect(await setup.db.documentCounter.count()).toBe(0); }
    finally { spy.mockRestore(); }
    expect((await issue(s.id, { requestKey })).body.number).toMatch(/000001$/);
  });
  it('nonexistent stay/guest and unsupported format fail without corrupting records', async () => {
    expect((await issue(randomUUID())).status).toBe(404); const s = await stay(); expect((await issue(s.id, { guestId: randomUUID() })).status).toBe(409);
    await checkout(s.id); expect((await issue(s.id, { type: 'DEPARTURE', format: 'NARROW' })).status).toBe(400);
  });
  it('produces 80mm narrow pages and embedded Unicode fonts', async () => {
    const s = await stay(); const paymentId = await pay(s.id); const result = await issue(s.id, { type: 'PAYMENT_RECEIPT', paymentId, format: 'NARROW' }); const file = await bytes(result.body.id);
    const pdf = await PDFDocument.load(file.bytes); expect(pdf.getPage(0).getWidth()).toBeCloseTo(80 * 72 / 25.4, 1);
    expect(file.bytes.toString('latin1')).toContain('/FontFile2');
    await writeFile('.impeccable/review/pdf/receipt-80mm.pdf', file.bytes);
  });
  it('long names and multiple payments paginate without losing references', async () => {
    const s = await stay(); await setup.db.guest.updateMany({ data: { firstName: 'O‘g‘iloy '.repeat(12).slice(0, 100).trim(), lastName: 'G‘ayratova '.repeat(9).slice(0, 100).trim() } });
    for (let i = 0; i < 24; i++) await pay(s.id, '1000', i % 2 ? 'CARD' : 'CASH');
    const issued = await issue(s.id); const file = await bytes(issued.body.id); const pdf = await PDFDocument.load(file.bytes); expect(pdf.getPageCount()).toBeGreaterThan(1);
    expect((await call(`/documents/${issued.body.id}`)).body.snapshot.payments).toHaveLength(24);
    await writeFile('.impeccable/review/pdf/payment-summary-multipage.pdf', file.bytes);
  });
  it.each(['HOUSEKEEPER', 'CHEF'])('denies %s document and audit/settings access', async role => {
    const s = await stay(); const doc = await issue(s.id);
    for (const path of ['/documents', `/documents/${doc.body.id}`, `/documents/${doc.body.id}/print`, '/settings/hotel', '/audit']) expect((await call(path, 'GET', undefined, role)).status).toBe(403);
    expect((await bytes(doc.body.id, role)).status).toBe(403); expect((await issue(s.id, {}, role)).status).toBe(403);
  });
  it('requires authentication and preserves CSRF/trusted Origin on new mutations', async () => {
    expect((await fetch(`${url}/documents`)).status).toBe(401);
    expect((await call('/settings/hotel', 'PATCH', profile, 'ADMIN', { 'x-csrf-token': '' })).status).toBe(403);
    expect((await call('/settings/hotel', 'PATCH', profile, 'ADMIN', { origin: 'https://untrusted.test' })).status).toBe(403);
  });
  it('receptionist can read profile/documents but cannot modify protected settings/logo or view audit', async () => {
    expect((await call('/settings/hotel', 'GET', undefined, 'RECEPTIONIST')).status).toBe(200);
    expect((await call('/settings/hotel', 'PATCH', profile, 'RECEPTIONIST')).status).toBe(403);
    expect((await call('/settings/hotel/logo', 'POST', { dataUrl: null }, 'RECEPTIONIST')).status).toBe(403);
    expect((await call('/audit', 'GET', undefined, 'RECEPTIONIST')).status).toBe(403);
  });
  it('rejects secret/settings schedule injection and audits safe profile changes', async () => {
    expect((await call('/settings/hotel', 'PATCH', { ...profile, telegramToken: 'SECRET' })).status).toBe(400);
    expect((await call('/settings/hotel', 'PATCH', { ...profile, timezone: 'UTC' })).status).toBe(400);
    expect((await call('/settings/hotel', 'GET')).body.defaults).toMatchObject({ timezone: 'Asia/Tashkent', checkout: '12:00', breakfast: '04:00', housekeeping: '04:00' });
    expect(await setup.db.auditLog.count({ where: { action: 'HOTEL_SETTINGS_UPDATED' } })).toBe(1);
  });
  it('safely decodes/re-encodes a logo, preserves historical branding and rejects unsafe uploads', async () => {
    const image = await sharp({ create: { width: 120, height: 60, channels: 4, background: '#224466' } }).png().toBuffer();
    expect((await call('/settings/hotel/logo', 'POST', { dataUrl: `data:image/png;base64,${image.toString('base64')}` })).status).toBe(201);
    const s = await stay(); const doc = await issue(s.id); const original = await bytes(doc.body.id);
    expect((await call(`/documents/${doc.body.id}`)).body.snapshot.hotel.logoDataUrl).toMatch(/^data:image\/png;base64,/);
    await call('/settings/hotel/logo', 'POST', { dataUrl: null }); expect((await bytes(doc.body.id)).bytes.equals(original.bytes)).toBe(true);
    for (const dataUrl of ['data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4=', 'data:image/png;base64,ZXhlY3V0YWJsZQ==', '../secret.png']) expect((await call('/settings/hotel/logo', 'POST', { dataUrl })).status).toBe(400);
  });
  it('rejects oversized/decompression-bomb logos and escapes printed profile text', async () => {
    const big = await sharp({ create: { width: 3000, height: 3000, channels: 3, background: '#fff' } }).png().toBuffer();
    expect((await call('/settings/hotel/logo', 'POST', { dataUrl: `data:image/png;base64,${big.toString('base64')}` })).status).toBe(400);
    await call('/settings/hotel', 'PATCH', { ...profile, name: '<script>alert(1)</script>' }); const s = await stay(); const doc = await issue(s.id);
    const html = await (await fetch(`${url}/documents/${doc.body.id}/print`, { headers: { cookie: sessions.ADMIN!.cookie } })).text(); expect(html).toContain('&lt;script&gt;'); expect(html).not.toContain('<script>');
  });
  it('filters/sorts/paginates documents and administrative audit without exposing arbitrary metadata', async () => {
    const s = await stay(); const doc = await issue(s.id); await issue(s.id);
    expect((await call(`/documents?room=15&type=PAYMENT_SUMMARY&number=${doc.body.number}&pageSize=1`)).body.total).toBe(1);
    expect((await call(`/documents?search=${encodeURIComponent('g‘ayratova')}&pageSize=1`)).body.total).toBe(2);
    await setup.db.auditLog.create({ data: { actorId: sessions.ADMIN!.id, action: 'HOTEL_SETTINGS_UPDATED', entityType: 'Setting', entityId: 'hotelProfile', metadata: { password: 'BAD_PASSWORD', token: 'SESSION_SECRET', passportNumber: 'PASSPORT_SECRET', nested: { code: 'LINK_CODE' }, paidAmount: 'FINANCIAL_SECRET', hasLogo: true } } });
    const result = await call('/audit?action=HOTEL_SETTINGS_UPDATED&role=ADMIN&entityType=Setting&pageSize=1&direction=desc');
    expect(result.body.total).toBe(2); expect(result.body.items).toHaveLength(1); expect(result.body.items[0].actorRole).toBe('ADMIN');
    for (const secret of ['BAD_PASSWORD', 'SESSION_SECRET', 'PASSPORT_SECRET', 'LINK_CODE', 'FINANCIAL_SECRET']) expect(JSON.stringify(result.body)).not.toContain(secret);
    expect((await call('/audit?page=2&pageSize=1')).body.items).toHaveLength(1); expect((await call('/audit/facets')).body.actions.DOCUMENT_ISSUED).toBeTruthy();
    expect((await call('/audit', 'DELETE')).status).toBe(404);
  });
  it('retains captured historical actor role after role change and has no PDF mutation endpoint', async () => {
    const s = await stay(); const doc = await issue(s.id);
    await setup.db.user.update({ where: { id: sessions.RECEPTIONIST!.id }, data: { role: 'CHEF' } });
    expect((await call('/audit?action=DOCUMENT_ISSUED&role=RECEPTIONIST')).body.total).toBe(1);
    await setup.db.user.update({ where: { id: sessions.RECEPTIONIST!.id }, data: { role: 'RECEPTIONIST' } });
    expect((await call(`/documents/${doc.body.id}`, 'PATCH', {})).status).toBe(404);
  });
  it('documents new contracts without exposing private worker routes', async () => {
    const docs = (await call('/docs-json')).body; expect(docs.paths['/documents'].post.requestBody).toBeDefined(); expect(docs.paths['/settings/hotel'].patch.requestBody).toBeDefined(); expect(docs.paths['/internal/telegram']).toBeUndefined();
  });
  it('template uses selected 58–100mm width and stores a frozen printable HTML copy', async () => {
    const s = await stay(); await call('/settings/hotel', 'PATCH', { ...profile, receiptWidthMm: 58 }); const doc = await issue(s.id, { format: 'NARROW' });
    const stored = await setup.db.document.findUniqueOrThrow({ where: { id: doc.body.id } }); expect(stored.printHtml).toContain('58mm 297mm');
    expect((await PDFDocument.load((await bytes(doc.body.id)).bytes)).getPage(0).getWidth()).toBeCloseTo(58 * 72 / 25.4, 1);
    expect((stored.snapshot as unknown as DocumentSnapshot).hotel.receiptWidthMm).toBe(58);
    expect(app.get(DocumentService)).toBeDefined();
  });
});
