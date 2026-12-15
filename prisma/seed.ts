import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { roomInventory } from './room-inventory';

export async function seedHotel(prisma: PrismaClient) {
  await prisma.$transaction(async tx => {
    const extraRooms = await tx.room.count({ where: { number: { notIn: roomInventory.map(r => r.number) } } });
    if (extraRooms) throw new Error('Unexpected room inventory; reconcile manually before seeding.');
    for (const room of roomInventory) {
      // Existing operational state, rates and edited attributes must not be reset.
      await tx.room.upsert({ where: { number: room.number }, create: room, update: {} });
    }
    const rooms = await tx.room.findMany();
    const capacity = rooms.filter(r => r.sellable).reduce((sum, r) => sum + r.capacity, 0);
    if (rooms.length !== 22 || rooms.filter(r => r.sellable).length !== 21 || capacity !== 41) {
      throw new Error('Inventory must contain 22 rooms, 21 sellable rooms and 41 guest beds.');
    }
    for (const expected of roomInventory) {
      const actual = rooms.find(room => room.number === expected.number)!;
      if (actual.floor !== expected.floor || actual.category !== expected.category || actual.capacity !== expected.capacity
        || actual.sellable !== expected.sellable || (expected.bedType !== null && actual.bedType !== expected.bedType)) {
        throw new Error(`Room ${expected.number} differs from the confirmed inventory; reconcile manually.`);
      }
    }
    for (const [key, value] of Object.entries({
      hotelTimezone: 'Asia/Tashkent', currency: 'UZS', checkoutHour: 12, inspectionEnabled: false,
    })) {
      await tx.setting.upsert({ where: { key }, create: { key, value }, update: {} });
    }
  });
  console.info('HotelOS: 22 rooms, 21 sellable rooms, capacity 41. No user passwords seeded.');
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/prisma/seed.ts')) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for seeding.');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  seedHotel(prisma).catch(() => {
    console.error('Seed failed. Check database access and inventory constraints.');
    process.exitCode = 1;
  }).finally(() => prisma.$disconnect());
}
