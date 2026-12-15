import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { Database } from './database';
import { Roles } from './security';
import { ProtectedApi, Queries } from './api-docs';
import { pageSchema, parse } from './validation';
import { balancesCte, withBilling } from './accounting';
import { hotelDay, remainingNights } from './hotel-time';

const alertTypes = ['OVERDUE', 'UNPAID', 'DIRTY', 'UNAVAILABLE'] as const;
const alertInput = pageSchema.extend({ type: z.enum(alertTypes).optional() });

@ApiTags('Dashboard')
@ProtectedApi()
@Roles(Role.ADMIN, Role.RECEPTIONIST)
@Controller('dashboard')
export class DashboardController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get('summary')
  @ApiOperation({ summary: 'Mehmonxona ko‘rsatkichlari', description: 'Band/bo‘sh/tayyor/iflos ko‘rsatkichlar faqat sotiladigan xonalar. Qarzdorlik barcha bekor qilinmagan yashashlarni, jumladan ketgan mehmonlarni ham qamraydi. Mehmonlar soni — faol StayGuest yozuvlari. Sanalar Asia/Tashkent.' })
  async summary() {
    const asOf = new Date();
    const { start, end, date } = hotelDay(asOf);
    return this.db.$transaction(async tx => {
      const rooms = await tx.$queryRaw<{ totalRooms: number; sellableRooms: number; occupiedRooms: number; vacantRooms: number; readyRooms: number; dirtyRooms: number }[]>`
        SELECT COUNT(*)::int AS "totalRooms", COUNT(*) FILTER (WHERE sellable)::int AS "sellableRooms",
        COUNT(*) FILTER (WHERE sellable AND occupancy = 'OCCUPIED')::int AS "occupiedRooms",
        COUNT(*) FILTER (WHERE sellable AND occupancy = 'VACANT')::int AS "vacantRooms",
        COUNT(*) FILTER (WHERE sellable AND occupancy = 'VACANT' AND cleanliness = 'CLEAN')::int AS "readyRooms",
        COUNT(*) FILTER (WHERE sellable AND cleanliness = 'DIRTY')::int AS "dirtyRooms" FROM "Room"`;
      const people = await tx.$queryRaw<{ currentGuests: number; stayingGuests: number }[]>`
        SELECT COUNT(*)::int AS "currentGuests", COUNT(*) FILTER (WHERE s."plannedCheckOut" >= ${end})::int AS "stayingGuests"
        FROM "StayGuest" sg JOIN "Stay" s ON s.id = sg."stayId" JOIN "Room" r ON r.id = s."roomId"
        WHERE s.status = 'ACTIVE' AND r.sellable AND r.category <> 'STAFF_ONLY'`;
      const where = { status: 'ACTIVE' as const, room: { sellable: true, category: { not: 'STAFF_ONLY' as const } } };
      const expectedCheckouts = await tx.stay.count({ where: { ...where, plannedCheckOut: { gte: start, lt: end } } });
      const overdueDepartures = await tx.stay.count({ where: { ...where, plannedCheckOut: { lte: asOf } } });
      const unpaid = await tx.$queryRaw<{ outstandingBalance: string; unpaidStays: number }[]>(Prisma.sql`${balancesCte}
        SELECT COALESCE(SUM("remainingBalance"),0)::numeric::text AS "outstandingBalance", COUNT(*) FILTER (WHERE "remainingBalance" > 0)::int AS "unpaidStays" FROM balances WHERE status <> 'CANCELLED'`);
      return { ...rooms[0]!, ...people[0]!, expectedCheckouts, overdueDepartures,
        outstandingBalance: String(unpaid[0]!.outstandingBalance), unpaidStays: unpaid[0]!.unpaidStays, asOf, date, timezone: 'Asia/Tashkent' };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  private async stayList(query: unknown, departures: boolean) {
    const input = parse(pageSchema, query);
    const asOf = new Date();
    const { start, end } = hotelDay(asOf);
    const number = Number(input.search);
    const roomNumber = Number.isSafeInteger(number) && number > 0 && number <= 2147483647 ? number : -1;
    const where: Prisma.StayWhereInput = { status: 'ACTIVE', room: { sellable: true, category: { not: 'STAFF_ONLY' } },
      plannedCheckOut: departures ? { gte: start, lt: end } : { gte: end },
      ...(input.search ? { OR: [
        { room: { number: roomNumber } },
        { guests: { some: { guest: { OR: ['firstName', 'lastName', 'middleName'].map(key => ({ [key]: { contains: input.search, mode: 'insensitive' } })) } } } },
      ] } : {}),
    };
    return this.db.$transaction(async tx => {
      const stays = await tx.stay.findMany({ where, include: { room: true, payments: true,
        guests: { include: { guest: { select: { id: true, firstName: true, lastName: true, middleName: true, nationality: true } } }, orderBy: { isPrimary: 'desc' } },
      }, orderBy: [{ plannedCheckOut: 'asc' }, { id: 'asc' }], skip: (input.page - 1) * input.pageSize, take: input.pageSize });
      const total = await tx.stay.count({ where });
      return { items: stays.map(stay => ({ ...withBilling(stay), guestCount: stay.guests.length, remainingNights: remainingNights(stay.plannedCheckOut, asOf) })), total, page: input.page, pageSize: input.pageSize, asOf };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  @Get('departures')
  @Queries('page', 'pageSize', 'search')
  departures(@Query() query: unknown) { return this.stayList(query, true); }
  @Get('stayovers')
  @Queries('page', 'pageSize', 'search')
  stayovers(@Query() query: unknown) { return this.stayList(query, false); }

  @Get('alerts')
  @Queries('page', 'pageSize', 'search', 'type')
  @ApiOperation({ summary: 'Ketish, qarzdorlik va xona ogohlantirishlari', description: 'OVERDUE — tasdiqlanmagan muddati yetgan ketish; UNPAID — ketgan mehmonlar qarzini ham saqlaydi; UNAVAILABLE — sotilmaydigan/band/toza bo‘lmagan xona.' })
  async alerts(@Query() query: unknown) {
    const input = parse(alertInput, query);
    const asOf = new Date();
    const cte = Prisma.sql`${balancesCte}, alert_rows AS (
      SELECT 'OVERDUE:' || s.id::text AS id, 'OVERDUE' AS type, s."roomId", r.number AS "roomNumber", s.id AS "stayId", s."remainingBalance", s."plannedCheckOut" AS "occurredAt", 1 AS priority FROM balances s JOIN "Room" r ON r.id = s."roomId" WHERE s.status = 'ACTIVE' AND s."plannedCheckOut" <= ${asOf} AND r.sellable
      UNION ALL SELECT 'UNPAID:' || s.id::text, 'UNPAID', s."roomId", r.number, s.id, s."remainingBalance", s."plannedCheckOut", 2 FROM balances s JOIN "Room" r ON r.id = s."roomId" WHERE s.status <> 'CANCELLED' AND s."remainingBalance" > 0
      UNION ALL SELECT 'DIRTY:' || r.id::text, 'DIRTY', r.id, r.number, NULL::uuid, 0::bigint, r."updatedAt", 3 FROM "Room" r WHERE r.sellable AND r.cleanliness = 'DIRTY'
      UNION ALL SELECT 'UNAVAILABLE:' || r.id::text, 'UNAVAILABLE', r.id, r.number, NULL::uuid, 0::bigint, r."updatedAt", 4 FROM "Room" r WHERE NOT r.sellable OR r.occupancy <> 'VACANT' OR r.cleanliness <> 'CLEAN'
    )`;
    const filter = Prisma.sql`WHERE (${input.type ?? null}::text IS NULL OR a.type = ${input.type ?? null}) AND (${input.search} = '' OR a."roomNumber"::text ILIKE ${`%${input.search}%`} OR EXISTS (SELECT 1 FROM "StayGuest" sg JOIN "Guest" g ON g.id = sg."guestId" WHERE sg."stayId" = a."stayId" AND CONCAT_WS(' ',g."lastName",g."firstName",g."middleName") ILIKE ${`%${input.search}%`}))`;
    return this.db.$transaction(async tx => {
      const items = await tx.$queryRaw<(Record<string, unknown> & { remainingBalance: bigint })[]>(Prisma.sql`${cte} SELECT a.*,
        (SELECT CONCAT_WS(' ',g."lastName",g."firstName",g."middleName") FROM "StayGuest" sg JOIN "Guest" g ON g.id = sg."guestId" WHERE sg."stayId" = a."stayId" AND sg."isPrimary") AS "primaryGuest"
        FROM alert_rows a ${filter} ORDER BY a.priority, a."occurredAt", a.id LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}`);
      const totals = await tx.$queryRaw<{ total: number }[]>(Prisma.sql`${cte} SELECT COUNT(*)::int AS total FROM alert_rows a ${filter}`);
      return { items, total: totals[0]!.total, page: input.page, pageSize: input.pageSize, asOf };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
