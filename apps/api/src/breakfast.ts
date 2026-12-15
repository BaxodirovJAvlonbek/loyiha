import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Database } from './database';
import { hotelDate } from './hotel-time';
import { serviceDay } from './housekeeping';

export type Breakfast = { snapshotAt: Date; guestCount: number; roomCounts: { room: number; guests: number; floor?: number; plannedCheckOut?: string }[] };
@Injectable()
export class BreakfastReportService {
  constructor(@Inject(Database) private readonly db: Database) {}
  async calculate(at = new Date(), tx?: Prisma.TransactionClient, detailed = false): Promise<Breakfast> {
    const calculate = async (connection: Prisma.TransactionClient) => {
      // Historical calculation uses actual instants. Planned departures never remove guests.
      const rows = await connection.stay.findMany({ where: { status: { not: 'CANCELLED' }, actualCheckIn: { lte: at },
        OR: [{ actualCheckOut: null }, { actualCheckOut: { gt: at } }], room: { number: { not: 9 }, sellable: true, category: { not: 'STAFF_ONLY' } } },
        select: { plannedCheckOut: true, room: { select: { number: true, floor: true } }, _count: { select: { guests: true } } }, orderBy: { room: { number: 'asc' } } });
      const counts = new Map<number, number>();
      for (const row of rows) counts.set(row.room.number, (counts.get(row.room.number) ?? 0) + row._count.guests);
      const roomCounts = [...counts].map(([room, guests]) => { const row = rows.find(row => row.room.number === room)!; return { room, guests, ...(detailed ? { floor: row.room.floor, plannedCheckOut: row.plannedCheckOut.toISOString() } : {}) }; });
      return { snapshotAt: at, guestCount: roomCounts.reduce((sum, room) => sum + room.guests, 0), roomCounts };
    };
    return tx ? calculate(tx) : this.db.$transaction(calculate, { isolationLevel: 'RepeatableRead' });
  }
  daily(date = hotelDate()) { return this.db.breakfastReportSnapshot.findUnique({ where: { serviceDate: serviceDay(date).serviceDate } }); }
  async generate(date = hotelDate(), now = new Date(), tx?: Prisma.TransactionClient, recovered = false) {
    const create = async (connection: Prisma.TransactionClient) => {
      if (date !== hotelDate(now)) throw new ConflictException('Faqat bugungi haqiqiy holat uchun hisobot yaratiladi');
      const { serviceDate } = serviceDay(date);
      const scheduledFor = new Date(`${date}T04:00:00+05:00`);
      if (now < scheduledFor) throw new ConflictException('Kunlik hisobot 04:00 dan oldin yaratilmaydi');
      await connection.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`breakfast:${date}`},0))::text`;
      const existing = await connection.breakfastReportSnapshot.findUnique({ where: { serviceDate } });
      if (existing) return existing;
      const result = await this.calculate(now, connection, true);
      return connection.breakfastReportSnapshot.create({ data: { ...result, roomCounts: result.roomCounts, serviceDate, scheduledFor, delayed: recovered || now.getTime() - scheduledFor.getTime() > 300000 } });
    };
    return tx ? create(tx) : this.db.$transaction(create, { isolationLevel: 'ReadCommitted' });
  }
}
