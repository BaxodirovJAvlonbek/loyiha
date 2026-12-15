import { randomBytes } from 'node:crypto';
import type { Database } from '../apps/api/src/database';
import { hotelDate, hotelDay } from '../apps/api/src/hotel-time';
import { hashPassword } from '../apps/api/src/auth';

// Disposable browser-test data only. Never imported by application entry points or seed.
export async function phase3Fixture(db: Database) {
  return db.$transaction(async tx => {
    const now = new Date();
    const today = hotelDay(now);
    const room = await tx.room.findUniqueOrThrow({ where: { number: 18 } });
    const continuingRoom = await tx.room.findUniqueOrThrow({ where: { number: 19 } });
    const createGuest = (lastName: string) => tx.guest.create({ data: { firstName: 'Sinov', lastName, nationality: 'UZ', passportSeries: 'TEST', passportNumber: randomBytes(8).toString('hex') } });
    const primary = await createGuest('Phase3Checkout');
    const companion = await createGuest('Phase3Companion');
    const continuingGuest = await createGuest('Phase3Continuing');
    const arrival = new Date(today.start.getTime() - 86400000 + 10 * 3600000);
    const stay = await tx.stay.create({ data: { roomId: room.id, actualCheckIn: arrival, plannedCheckIn: arrival,
      plannedCheckOut: new Date(`${today.date}T12:00:00+05:00`), nightlyRate: 200000n, totalAmount: 200000n,
      guests: { create: [{ guestId: primary.id, isPrimary: true }, { guestId: companion.id }] },
    } });
    const later = hotelDate(new Date(today.end.getTime() + 86400000));
    await tx.stay.create({ data: { roomId: continuingRoom.id, actualCheckIn: now, plannedCheckIn: now,
      plannedCheckOut: new Date(`${later}T12:00:00+05:00`), nightlyRate: 100000n, totalAmount: 200000n,
      guests: { create: [{ guestId: continuingGuest.id, isPrimary: true }] },
    } });
    await tx.room.updateMany({ where: { id: { in: [room.id, continuingRoom.id] } }, data: { occupancy: 'OCCUPIED', cleanliness: 'CLEAN' } });
    return { stayId: stay.id, roomId: room.id, guestId: primary.id };
  });
}

export async function phase4Fixture(db: Database, password: string) {
  const passwordHash = await hashPassword(password);
  return db.$transaction(async tx => {
    const worker = await tx.user.create({ data: { username: 'browser_housekeeper', role: 'HOUSEKEEPER', passwordHash, employeeProfile: { create: { displayName: 'Tozalovchi Sinov' } } } });
    await tx.user.create({ data: { username: 'browser_receptionist', role: 'RECEPTIONIST', passwordHash, employeeProfile: { create: { displayName: 'Qabulxona Sinov' } } } });
    const today = hotelDay();
    const arrival = new Date(today.start.getTime() - 86400000);
    const later = hotelDate(new Date(today.end.getTime() + 86400000));
    const ids: Record<string, string> = {};
    for (const number of [5, 6]) {
      const room = await tx.room.findUniqueOrThrow({ where: { number } });
      const guest = await tx.guest.create({ data: { firstName: 'Sinov', lastName: `Phase4Room${number}`, nationality: 'UZ', passportSeries: 'TEST', passportNumber: randomBytes(8).toString('hex') } });
      const stay = await tx.stay.create({ data: { roomId: room.id, actualCheckIn: arrival, plannedCheckIn: arrival, plannedCheckOut: new Date(`${number === 5 ? today.date : later}T12:00:00+05:00`), nightlyRate: 100000n, totalAmount: 100000n, guests: { create: { guestId: guest.id, isPrimary: true } } } });
      await tx.room.update({ where: { id: room.id }, data: { occupancy: 'OCCUPIED', cleanliness: 'CLEAN' } });
      ids[`room${number}`] = room.id; ids[`stay${number}`] = stay.id; ids[`guest${number}`] = guest.id;
    }
    return { ...ids, workerId: worker.id };
  });
}

export async function phase5Fixture(db: Database, password: string) {
  const passwordHash = await hashPassword(password);
  return db.$transaction(async tx => {
    const worker = await tx.user.create({ data: { username: 'phase5_worker', role: 'HOUSEKEEPER', passwordHash, employeeProfile: { create: { displayName: 'Phase5 Tozalovchi' } } } });
    const chef = await tx.user.create({ data: { username: 'phase5_chef', role: 'CHEF', passwordHash, employeeProfile: { create: { displayName: 'Phase5 Oshpaz' } } } });
    const today = hotelDay();
    const room = await tx.room.findUniqueOrThrow({ where: { number: 7 } });
    const guest = await tx.guest.create({ data: { firstName: 'Sinov', lastName: 'Phase5Guest', nationality: 'UZ', passportSeries: 'TEST', passportNumber: randomBytes(8).toString('hex') } });
    const stay = await tx.stay.create({ data: { roomId: room.id, actualCheckIn: today.start, plannedCheckIn: today.start, plannedCheckOut: new Date(today.end.getTime() + 86400000 + 12 * 3600000), nightlyRate: 100000n, totalAmount: 100000n, guests: { create: { guestId: guest.id, isPrimary: true } } } });
    await tx.room.update({ where: { id: room.id }, data: { occupancy: 'OCCUPIED', cleanliness: 'CLEAN' } });
    return { workerId: worker.id, chefId: chef.id, roomId: room.id, stayId: stay.id };
  });
}

export async function phase6Fixture(db: Database, password: string) {
  const passwordHash = await hashPassword(password);
  return db.$transaction(async tx => {
    await tx.user.create({ data: { username: 'phase6_receptionist', passwordHash, role: 'RECEPTIONIST' } });
    await tx.user.create({ data: { username: 'phase6_chef', passwordHash, role: 'CHEF' } });
    const today = hotelDay();
    const room = await tx.room.findUniqueOrThrow({ where: { number: 10 } });
    const guest = await tx.guest.create({ data: { firstName: 'O‘g‘iloy', lastName: 'Phase6Guest', nationality: 'UZ', passportSeries: 'TEST', passportNumber: randomBytes(8).toString('hex') } });
    const arrival = new Date(today.start.getTime() - 86400000);
    const stay = await tx.stay.create({ data: { roomId: room.id, actualCheckIn: arrival, plannedCheckIn: arrival, plannedCheckOut: new Date(today.end.getTime() + 86400000), nightlyRate: 100000n, totalAmount: 300000n, guests: { create: { guestId: guest.id, isPrimary: true } } } });
    await tx.room.update({ where: { id: room.id }, data: { occupancy: 'OCCUPIED', cleanliness: 'CLEAN' } });
    const pairRoom = await tx.room.findUniqueOrThrow({ where: { number: 2 } });
    const pair = [];
    for (let i = 0; i < 2; i++) pair.push(await tx.guest.create({ data: { firstName: 'Sinov', lastName: `Phase6Breakfast${i}`, nationality: 'UZ', passportSeries: 'TEST', passportNumber: randomBytes(8).toString('hex') } }));
    await tx.stay.create({ data: { roomId: pairRoom.id, actualCheckIn: arrival, plannedCheckIn: arrival, plannedCheckOut: new Date(today.end.getTime() + 86400000), nightlyRate: 100000n, totalAmount: 300000n, guests: { create: pair.map((person, index) => ({ guestId: person.id, isPrimary: index === 0 })) } } });
    await tx.room.update({ where: { id: pairRoom.id }, data: { occupancy: 'OCCUPIED', cleanliness: 'CLEAN' } });
    return { stayId: stay.id, roomId: room.id, guestId: guest.id };
  });
}
