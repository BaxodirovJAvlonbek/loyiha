import { randomBytes } from 'node:crypto';
import { resolve, relative, isAbsolute } from 'node:path';
import { rm, readFile, writeFile } from 'node:fs/promises';
import { Client } from 'pg';
import { expect, it } from 'vitest';
import { createApp } from '../apps/api/src/app';
import { Database } from '../apps/api/src/database';
import { DocumentService } from '../apps/api/src/documents';
import { HotelSettingsService } from '../apps/api/src/hotel-settings';
import { provisionRuntimeRole } from '../scripts/runtime-role.mjs';
import { backupDatabase, verifyRestore } from '../scripts/database-backup.mjs';
import { testDatabase } from './support/database';
import { seedHotel } from '../prisma/seed';

async function removeFixture(dir: string) {
  const path = relative(resolve('.test-db'), dir);
  if (!path || path.startsWith('..') || isAbsolute(path)) throw new Error('Unsafe backup fixture cleanup');
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

it('least-privilege runtime can issue documents; real pg_dump/restore preserves rows, constraints and PDF bytes', async () => {
  const setup = await testDatabase();
  if (!new URL(setup.url).pathname.startsWith('/hotelos_test_')) throw new Error('Disposable database required');
  const username = `hotelos_app_test_${randomBytes(6).toString('hex')}`;
  const password = randomBytes(24).toString('hex');
  const dir = resolve('.test-db', `backup-${randomBytes(8).toString('hex')}`);
  let runtime: Database | undefined;
  let app: Awaited<ReturnType<typeof createApp>> | undefined;
  const admin = new Client({ connectionString: setup.url }); await admin.connect();
  try {
    await seedHotel(setup.db);
    const user = await setup.db.user.create({ data: { username: 'backup_admin', role: 'ADMIN', passwordHash: 'not-a-login-account' } });
    const room = await setup.db.room.findUniqueOrThrow({ where: { number: 1 } });
    const guest = await setup.db.guest.create({ data: { firstName: 'O‘g‘iloy', lastName: 'Zaxira', nationality: 'UZ', passportSeries: 'TEST', passportNumber: 'BACKUP' } });
    const now = new Date(); const arrival = new Date(now.getTime() - 86400000);
    const stay = await setup.db.stay.create({ data: { roomId: room.id, status: 'CHECKED_OUT', plannedCheckIn: arrival, actualCheckIn: arrival, plannedCheckOut: now, actualCheckOut: now, nightlyRate: 100000n, totalAmount: 100000n, guests: { create: { guestId: guest.id, isPrimary: true } } } });
    await provisionRuntimeRole(setup.url, username, password);
    const url = new URL(setup.url); url.username = username; url.password = password;
    process.env.DATABASE_URL = url.toString(); runtime = new Database(); app = await createApp(runtime);
    await app.get(HotelSettingsService).update({ name: 'Zaxira tekshiruv mehmonxonasi', address: 'Toshkent, sinov manzili', phone: '+998000000000' }, user.id);
    const doc = await app.get(DocumentService).issue({ stayId: stay.id, type: 'DEPARTURE', requestKey: crypto.randomUUID() }, user.id);
    expect(await runtime.document.count()).toBe(1);
    await expect(runtime.$executeRawUnsafe('DELETE FROM "AuditLog"')).rejects.toThrow();
    await expect(runtime.$executeRawUnsafe('CREATE TABLE should_not_exist(id int)')).rejects.toThrow();
    await expect(runtime.document.update({ where: { id: doc.id }, data: { snapshot: {} } })).rejects.toThrow();
    const result = await backupDatabase(setup.url, dir, { retainDays: 30 });
    expect(result.manifest.counts.Document).toBe(1);
    expect(await verifyRestore(setup.url, result.archive, result.manifestPath)).toEqual({ verified: true, documents: 1, tables: 12 });
    const raw = await readFile(result.archive); await writeFile(result.archive, Buffer.concat([raw, Buffer.from('corrupt')]));
    await expect(verifyRestore(setup.url, result.archive, result.manifestPath)).rejects.toThrow('checksum mismatch');
  } finally {
    await app?.close(); await runtime?.$disconnect();
    await admin.query(`DROP OWNED BY "${username}"`).catch(() => {});
    await admin.query(`DROP ROLE IF EXISTS "${username}"`); await admin.end();
    await setup.close();
    await removeFixture(dir);
  }
});
