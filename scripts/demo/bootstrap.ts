import { randomUUID } from 'node:crypto';
import { Database } from '../../apps/api/src/database';
import { seedHotel } from '../../prisma/seed';
import { bootstrapAdmin } from '../../apps/api/src/bootstrap-admin';
import { hashPassword } from '../../apps/api/src/auth';
import { hotelProfileSchema } from '../../apps/api/src/hotel-settings';
import { createApp } from '../../apps/api/src/app';
import { DocumentService } from '../../apps/api/src/documents';
import { assertDemoDatabaseURL } from './safety.mjs';

async function main() {
  if (process.env.HOTELOS_DEMO !== '1') throw new Error('Synthetic bootstrap requires explicit demo mode.');
  assertDemoDatabaseURL(process.env.DATABASE_URL ?? '');
  const installId = process.env.DEMO_INSTALL_ID;
  const adminPassword = process.env.DEMO_ADMIN_PASSWORD; const loginPassword = process.env.DEMO_LOGIN_PASSWORD;
  if (!installId || !adminPassword || !loginPassword) throw new Error('Private demo configuration is missing.');
  const db = new Database();
  try {
    const marker = await db.setting.findUnique({ where: { key: 'syntheticDemo' } });
    if (marker) {
      const value = marker.value as { installId?: string };
      if (value.installId !== installId) throw new Error('Demo installation ownership mismatch; no data overwritten.');
      console.info('Existing synthetic demo preserved; no reseed or password change.'); return;
    }
    if (await db.user.count() || await db.guest.count() || await db.stay.count()) throw new Error('Unmarked non-empty database; refusing synthetic bootstrap.');
    await seedHotel(db);
    const admin = await bootstrapAdmin(db, 'demo_admin', adminPassword);
    await db.user.create({ data: { username: 'demo_reception', passwordHash: await hashPassword(loginPassword), role: 'RECEPTIONIST', telegramEnabled: false, employeeProfile: { create: { displayName: 'DEMO qabulxona' } } } });
    await db.room.updateMany({ where: { sellable: true }, data: { nightlyRate: 100000n } });
    const profile = hotelProfileSchema.parse({ name: 'HotelOS DEMO — faqat sun’iy ma’lumotlar', address: 'DEMO: mavjud bo‘lmagan sinov manzili', phone: 'DEMO-ONLY', email: 'demo@example.invalid' });
    await db.setting.create({ data: { key: 'hotelProfile', value: profile } });
    const guests = [];
    for (let index = 1; index <= 5; index++) guests.push(await db.guest.create({ data: { firstName: 'Sun’iy', lastName: `Mehmon-${index}`, nationality: 'UZ', passportSeries: 'DEMO', passportNumber: `SYNTHETIC000${index}` } }));
    const arrival = new Date(); let firstStay = '';
    for (const number of [1, 2]) {
      const room = await db.room.findUniqueOrThrow({ where: { number } });
      const selected = number === 1 ? guests.slice(0, 1) : guests.slice(1, 3);
      const stay = await db.stay.create({ data: { roomId: room.id, actualCheckIn: arrival, plannedCheckIn: arrival, plannedCheckOut: new Date(arrival.getTime() + 2 * 86400000), nightlyRate: 100000n, totalAmount: 200000n, guests: { create: selected.map((guest, index) => ({ guestId: guest.id, isPrimary: index === 0 })) } } });
      await db.room.update({ where: { id: room.id }, data: { occupancy: 'OCCUPIED' } });
      if (number === 1) firstStay = stay.id;
    }
    await db.payment.create({ data: { stayId: firstStay, amount: 50000n, method: 'CASH', recordedById: admin.id, idempotencyKey: 'synthetic-demo-payment-v1' } });
    const app = await createApp(db);
    try { await app.get(DocumentService).issue({ stayId: firstStay, type: 'PAYMENT_SUMMARY', requestKey: randomUUID() }, admin.id); }
    finally { await app.close(); }
    // Marker is written only after the complete fixture and PDF exist.
    await db.setting.create({ data: { key: 'syntheticDemo', value: { installId, synthetic: true, version: 1 } } });
    console.info('Synthetic demo initialized: independent inventory, five fictional guests, stays, payment and PDF.');
  } finally { await db.$disconnect(); }
}
void main().catch(() => { console.error('Synthetic bootstrap failed. No production connection was permitted; no automatic reset attempted.'); process.exitCode = 1; });
