import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { BedType, Cleanliness, Occupancy, Prisma, Role, RoomCategory, StayStatus } from '@prisma/client';
import { z } from 'zod';
import { Database } from './database';
import { AuthRequest, Roles } from './security';
import { pageSchema, parse, positiveRateSchema, uuid } from './validation';
import { guestProperties, guestRequired, JsonBody, ProtectedApi, Queries } from './api-docs';
import { billingForStay, withBilling } from './accounting';
import { lockRoomAndStay } from './operations';
import { createHash } from 'node:crypto';

const guestSchema = z.object({
  firstName: z.string().trim().min(1).max(100), lastName: z.string().trim().min(1).max(100),
  middleName: z.string().trim().max(100).optional(), passportSeries: z.string().trim().toUpperCase().min(1).max(20),
  passportNumber: z.string().trim().toUpperCase().min(1).max(30), nationality: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(30).optional(),
}).strict();
const guestQuery = pageSchema.extend({ sort: z.enum(['firstName', 'lastName', 'middleName', 'phone', 'nationality', 'passportSeries', 'passportNumber', 'createdAt']).default('lastName'),
  firstName: z.string().max(100).optional(), lastName: z.string().max(100).optional(),
  passportSeries: z.string().max(20).optional(), passportNumber: z.string().max(30).optional(),
  nationality: z.string().max(100).optional(), phone: z.string().max(30).optional(), middleName: z.string().max(100).optional(),
  createdFrom: z.iso.date().optional(), createdTo: z.iso.date().optional(),
});

@ApiTags('Guests')
@ProtectedApi()
@Roles(Role.ADMIN, Role.RECEPTIONIST)
@Controller('guests')
export class GuestsController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  @Queries('page', 'pageSize', 'search', 'sort', 'direction', 'firstName', 'lastName', 'middleName', 'passportSeries', 'passportNumber', 'nationality', 'phone', 'createdFrom', 'createdTo')
  async list(@Query() query: unknown) {
    const input = parse(guestQuery, query);
    const contains = (value: string) => ({ contains: value, mode: 'insensitive' as const });
    const where: Prisma.GuestWhereInput = {
      ...(input.createdFrom || input.createdTo ? { createdAt: {
        gte: input.createdFrom ? new Date(`${input.createdFrom}T00:00:00+05:00`) : undefined,
        lt: input.createdTo ? new Date(new Date(`${input.createdTo}T00:00:00+05:00`).getTime() + 86400000) : undefined,
      } } : {}),
      ...(input.search ? { OR: ['firstName', 'lastName', 'middleName', 'passportSeries', 'passportNumber'].map(key => ({ [key]: contains(input.search) })) } : {}),
      ...Object.fromEntries(['firstName', 'lastName', 'middleName', 'passportSeries', 'passportNumber', 'nationality', 'phone'].flatMap(key => {
        const value = input[key as keyof typeof input];
        return typeof value === 'string' && value ? [[key, contains(value)]] : [];
      })),
    };
    const [items, total] = await this.db.$transaction([
      this.db.guest.findMany({ where, include: { stays: { where: { stay: { status: 'ACTIVE' } }, select: { stay: { select: { id: true, status: true, roomId: true, room: { select: { id: true, number: true } } } } } } }, orderBy: [{ [input.sort]: input.direction }, { id: 'asc' }], skip: (input.page - 1) * input.pageSize, take: input.pageSize }),
      this.db.guest.count({ where }),
    ]);
    return { items, total, page: input.page, pageSize: input.pageSize };
  }
  @Get(':id')
  detail(@Param('id') id: string) {
    return this.db.guest.findUniqueOrThrow({ where: { id: uuid(id) }, include: {
      stays: { include: { stay: { include: { room: true } } }, orderBy: { stay: { actualCheckIn: 'desc' } } },
    } });
  }
  @Post()
  @JsonBody(guestProperties, guestRequired)
  async create(@Body() body: unknown, @Req() request: AuthRequest) {
    const data = parse(guestSchema, body);
    return this.db.$transaction(async tx => {
      const guest = await tx.guest.create({ data });
      await tx.auditLog.create({ data: { actorId: request.actor.id, action: 'GUEST_CREATED', entityType: 'Guest', entityId: guest.id } });
      return guest;
    });
  }
  @Patch(':id')
  @JsonBody(guestProperties, guestRequired)
  async update(@Param('id') rawId: string, @Body() body: unknown, @Req() request: AuthRequest) {
    const id = uuid(rawId);
    const data = parse(guestSchema, body);
    return this.db.$transaction(async tx => {
      const guest = await tx.guest.update({ where: { id }, data });
      await tx.auditLog.create({ data: { actorId: request.actor.id, action: 'GUEST_UPDATED', entityType: 'Guest', entityId: id } });
      return guest;
    });
  }
}

const roomQuery = z.object({ floor: z.coerce.number().int().min(1).max(2).optional(),
  category: z.enum(RoomCategory).optional(), occupancy: z.enum(Occupancy).optional(), cleanliness: z.enum(Cleanliness).optional() });
const roomPatch = z.object({ nightlyRate: positiveRateSchema.transform(BigInt).optional(), expectedVersion: z.number().int().min(0).optional(), bedType: z.enum(BedType).nullable().optional(),
  occupancy: z.enum(['VACANT', 'OUT_OF_SERVICE']).optional(), restrictionReason: z.string().trim().min(3).max(500).optional() }).strict().refine(value => Object.keys(value).length > 0);

@ApiTags('Rooms')
@ProtectedApi()
@Roles(Role.ADMIN, Role.RECEPTIONIST)
@Controller('rooms')
export class RoomsController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  @Queries('floor', 'category', 'occupancy', 'cleanliness')
  async list(@Query() query: unknown) {
    const rooms = await this.db.room.findMany({ where: parse(roomQuery, query), orderBy: { number: 'asc' }, include: {
      stays: { where: { status: 'ACTIVE' }, select: { id: true, status: true, plannedCheckOut: true, guests: { select: { isPrimary: true, guest: { select: { id: true, firstName: true, lastName: true } } } }, _count: { select: { guests: true } } } },
      cleaningTasks: { where: { status: { in: ['PENDING', 'IN_PROGRESS'] } }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, status: true, type: true, assignedTo: { select: { username: true, employeeProfile: { select: { displayName: true } } } } } },
    } });
    const changes = await this.db.auditLog.findMany({ where: { entityType: 'Room', entityId: { in: rooms.filter(room => room.occupancy === 'OUT_OF_SERVICE').map(room => room.id) }, action: 'ROOM_UPDATED' }, orderBy: { createdAt: 'desc' }, select: { entityId: true, metadata: true } });
    return rooms.map(room => ({ ...room, restrictionReason: (changes.find(event => event.entityId === room.id && event.metadata && typeof event.metadata === 'object' && 'occupancy' in event.metadata && 'previousOccupancy' in event.metadata && event.metadata.previousOccupancy !== event.metadata.occupancy)?.metadata as { restrictionReason?: string } | undefined)?.restrictionReason ?? null }));
  }
  @Get(':id')
  async detail(@Param('id') id: string) {
    const room = await this.db.room.findUniqueOrThrow({ where: { id: uuid(id) }, include: {
      stays: { orderBy: { actualCheckIn: 'desc' }, take: 10, include: { guests: { include: { guest: true } }, payments: true } },
      cleaningTasks: { orderBy: { createdAt: 'desc' }, take: 10 },
    } });
    return { ...room, stays: room.stays.map(withBilling) };
  }
  @Roles(Role.ADMIN)
  @Patch(':id')
  @JsonBody({ expectedVersion: { type: 'integer', minimum: 0 }, nightlyRate: { type: 'string', pattern: '^\\d+$', description: 'Butun UZS' }, bedType: { type: 'string', enum: Object.values(BedType), nullable: true }, occupancy: { type: 'string', enum: ['VACANT', 'OUT_OF_SERVICE'] }, restrictionReason: { type: 'string', minLength: 3, maxLength: 500 } })
  async update(@Param('id') rawId: string, @Body() body: unknown, @Req() request: AuthRequest) {
    const id = uuid(rawId);
    const { restrictionReason, expectedVersion, ...data } = parse(roomPatch, body);
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.room.findUniqueOrThrow({ where: { id } });
      if (data.nightlyRate !== undefined && (!current.sellable || current.number === 9)) throw new ConflictException('Xodimlar xonasi uchun tarif belgilanmaydi');
      if (expectedVersion !== undefined && current.version !== expectedVersion) throw new ConflictException('Xona maʼlumotlari o‘zgardi. Yangilab, qayta tasdiqlang');
      if ([19, 20, 22].includes(current.number) && data.bedType !== undefined && data.bedType !== 'DOUBLE') throw new ConflictException('Bu xonaning tasdiqlangan yotoq turi — DOUBLE');
      if (data.occupancy && await tx.stay.count({ where: { roomId: id, status: 'ACTIVE' } })) throw new ConflictException('Xonada faol yashash mavjud');
      const room = await tx.room.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
      await tx.auditLog.create({ data: { actorId: request.actor.id, action: 'ROOM_UPDATED', entityType: 'Room', entityId: id, metadata: { ...(data.nightlyRate !== undefined ? { operation: 'INDIVIDUAL', roomNumber: room.number } : {}), previousOccupancy: current.occupancy, occupancy: room.occupancy, previousNightlyRate: current.nightlyRate.toString(), nightlyRate: room.nightlyRate.toString(), restrictionReason: data.occupancy === current.occupancy || !data.occupancy ? null : restrictionReason ?? null } } });
      return room;
    });
  }
}

const agreedRateSchema = positiveRateSchema;
const checkInSchema = z.object({ nightlyRate: agreedRateSchema.optional(), roomId: z.uuid(), guestIds: z.array(z.uuid()).min(1).max(3), primaryGuestId: z.uuid(),
  departureDate: z.iso.date(), notes: z.string().trim().max(2000).optional(),
}).strict().refine(value => new Set(value.guestIds).size === value.guestIds.length && value.guestIds.includes(value.primaryGuestId), 'Mehmonlar va asosiy mehmonni tekshiring');
const stayQuery = pageSchema.extend({ status: z.enum(StayStatus).optional(), roomId: z.uuid().optional() });
const stayEdit = z.object({ departureDate: z.iso.date(), notes: z.string().trim().max(2000).optional() }).strict();
export function dateInHotel(now: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function plannedDeparture(date: string, arrival: Date) {
  const departure = new Date(`${date}T12:00:00+05:00`);
  if (departure <= arrival) throw new ConflictException('Ketish sanasi kelish vaqtidan keyin bo‘lsin');
  const nights = Math.max(1, Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${dateInHotel(arrival)}T00:00:00Z`)) / 86400000));
  return { departure, nights };
}
function totalForNights(rate: bigint, nights: number) {
  const total = rate * BigInt(nights);
  if (total > 9223372036854775807n) throw new ConflictException('Umumiy summa juda katta');
  return total;
}

@ApiTags('Stays')
@ProtectedApi()
@Roles(Role.ADMIN, Role.RECEPTIONIST)
@Controller('stays')
export class StaysController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  @Queries('page', 'pageSize', 'status', 'roomId', 'search')
  async list(@Query() query: unknown) {
    const { page, pageSize, status, roomId, search } = parse(stayQuery, query);
    const number = Number(search);
    const where: Prisma.StayWhereInput = { status, roomId, ...(search ? { OR: [
      { room: { number: Number.isSafeInteger(number) && number > 0 && number <= 2147483647 ? number : -1 } },
      { guests: { some: { guest: { OR: ['lastName', 'firstName', 'middleName'].map(key => ({ [key]: { contains: search, mode: 'insensitive' } })) } } } },
    ] } : {}) };
    const [items, total] = await this.db.$transaction([
      this.db.stay.findMany({ where, include: { room: true, payments: true, guests: { include: { guest: true } } },
        orderBy: [{ actualCheckIn: 'desc' }, { id: 'asc' }], take: pageSize, skip: (page - 1) * pageSize }),
      this.db.stay.count({ where }),
    ]);
    return { items: items.map(withBilling), total, page, pageSize };
  }
  @Get(':id')
  async detail(@Param('id') id: string) {
    return withBilling(await this.db.stay.findUniqueOrThrow({ where: { id: uuid(id) }, include: { room: true, guests: { include: { guest: true } }, payments: true } }));
  }
  @Post('check-in')
  @JsonBody({ roomId: { type: 'string', format: 'uuid' }, guestIds: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', format: 'uuid' } }, primaryGuestId: { type: 'string', format: 'uuid' }, departureDate: { type: 'string', format: 'date', description: 'Asia/Tashkent 12:00' }, notes: { type: 'string', maxLength: 2000 }, nightlyRate: { type: 'string', pattern: '^\\d+$', description: 'Kelishilgan musbat butun UZS; standart xona narxini o‘zgartirmaydi' } }, ['roomId', 'guestIds', 'primaryGuestId', 'departureDate'])
  async checkIn(@Body() body: unknown, @Req() request: AuthRequest) {
    const input = parse(checkInSchema, body);
    const now = new Date();
    return this.db.$transaction(tx => this.place(tx, input, now, request.actor.id), { timeout: 15000 });
  }
  @Post('register-and-check-in')
  @JsonBody({ roomId: { type: 'string', format: 'uuid' }, guest: { type: 'object', properties: guestProperties, required: guestRequired }, additionalGuestIds: { type: 'array', items: { type: 'string', format: 'uuid' } }, departureDate: { type: 'string', format: 'date' }, notes: { type: 'string' }, requestKey: { type: 'string', format: 'uuid' }, nightlyRate: { type: 'string', pattern: '^\\d+$', description: 'Kelishilgan musbat butun UZS' } }, ['roomId', 'guest', 'departureDate', 'requestKey'])
  async registerAndCheckIn(@Body() body: unknown, @Req() request: AuthRequest) {
    const input = parse(z.object({ roomId: z.uuid(), guest: guestSchema, additionalGuestIds: z.array(z.uuid()).max(2).default([]), departureDate: z.iso.date(), notes: z.string().trim().max(2000).optional(), nightlyRate: agreedRateSchema.optional(), requestKey: z.uuid() }).strict(), body);
    const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`registration:${input.requestKey}`},0))::text`;
      const prior = await tx.auditLog.findFirst({ where: { action: 'STAY_CHECKED_IN', metadata: { path: ['requestKey'], equals: input.requestKey } } });
      if (prior) {
        if (prior.actorId !== request.actor.id || (prior.metadata as Prisma.JsonObject).requestHash !== hash) throw new ConflictException('So‘rov kaliti boshqa maʼlumotlarga tegishli');
        return tx.stay.findUniqueOrThrow({ where: { id: prior.entityId }, include: { guests: true } });
      }
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`passport:${input.guest.passportSeries}:${input.guest.passportNumber}`},0))::text`;
      const matches = await tx.guest.findMany({ where: { passportSeries: { equals: input.guest.passportSeries, mode: 'insensitive' }, passportNumber: { equals: input.guest.passportNumber, mode: 'insensitive' } }, take: 2 });
      if (matches.length > 1) throw new ConflictException('Pasportga mos bir nechta eski profil bor. Administrator yozuvlarni tekshirishi kerak');
      let guest = matches[0];
      if (guest && Object.entries(input.guest).some(([key, value]) => { const saved = guest![key as keyof typeof guest] ?? ''; return (key.startsWith('passport') ? String(saved).toUpperCase() : saved) !== value; })) throw new ConflictException('Bu pasport bilan profil mavjud. Mavjud mehmonni tanlang yoki uning maʼlumotlarini tekshiring');
      if (!guest) {
        guest = await tx.guest.create({ data: input.guest });
        await tx.auditLog.create({ data: { actorId: request.actor.id, action: 'GUEST_CREATED', entityType: 'Guest', entityId: guest.id } });
      }
      const selection = parse(checkInSchema, { roomId: input.roomId, guestIds: [guest.id, ...input.additionalGuestIds], primaryGuestId: guest.id, departureDate: input.departureDate, notes: input.notes, nightlyRate: input.nightlyRate });
      return this.place(tx, selection, new Date(), request.actor.id, { requestKey: input.requestKey, requestHash: hash });
    }, { timeout: 15000 });
  }
  private async place(tx: Prisma.TransactionClient, input: z.infer<typeof checkInSchema>, now: Date, actorId: string, metadata?: Prisma.InputJsonObject) {
    const { departure, nights } = plannedDeparture(input.departureDate, now);
      await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${input.roomId}::uuid FOR UPDATE`;
      const room = await tx.room.findUnique({ where: { id: input.roomId } });
      if (!room) throw new NotFoundException('Xona topilmadi');
      if (!room.sellable || room.category === 'STAFF_ONLY') throw new ConflictException('Xodimlar xonasi mehmonlar uchun ajratilmaydi');
      if (room.occupancy !== 'VACANT') throw new ConflictException(`${room.number}-xona band yoki xizmatdan tashqari. Boshqa bo‘sh xonani tanlang`);
      if (room.cleanliness !== 'CLEAN') throw new ConflictException(`${room.number}-xona hali tozalanmagan. To‘liq tozalash yakunlanishini kuting`);
      const nightlyRate = input.nightlyRate !== undefined ? BigInt(input.nightlyRate) : room.nightlyRate;
      if (nightlyRate <= 0n) throw new ConflictException('Standart narx sozlanmagan. Kelishilgan musbat bir kechalik narxni kiriting');
      if (input.guestIds.length > room.capacity) throw new ConflictException('Xona sig‘imi yetarli emas');
      if (await tx.stay.count({ where: { roomId: room.id, status: 'ACTIVE' } })) throw new ConflictException('Xona band');
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "Guest" WHERE id IN (${Prisma.join(input.guestIds.map(id => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`);
      if (await tx.guest.count({ where: { id: { in: input.guestIds } } }) !== input.guestIds.length) throw new NotFoundException('Mehmon topilmadi');
      if (await tx.stayGuest.count({ where: { guestId: { in: input.guestIds }, stay: { status: 'ACTIVE' } } })) throw new ConflictException('Mehmon allaqachon joylashtirilgan');
      const stay = await tx.stay.create({ data: { roomId: room.id, plannedCheckIn: now, actualCheckIn: now,
        plannedCheckOut: departure, nightlyRate, totalAmount: totalForNights(nightlyRate, nights), notes: input.notes,
        guests: { create: input.guestIds.map(guestId => ({ guestId, isPrimary: guestId === input.primaryGuestId })) },
      }, include: { guests: true } });
      await tx.room.update({ where: { id: room.id }, data: { occupancy: 'OCCUPIED', version: { increment: 1 } } });
      await tx.auditLog.create({ data: { actorId, action: 'STAY_CHECKED_IN', entityType: 'Stay', entityId: stay.id, metadata: { ...metadata, nightlyRate: nightlyRate.toString(), defaultNightlyRate: room.nightlyRate.toString(), nights } } });
      return stay;
  }
  @Patch(':id')
  @JsonBody({ departureDate: { type: 'string', format: 'date' }, notes: { type: 'string', maxLength: 2000 } }, ['departureDate'])
  async edit(@Param('id') rawId: string, @Body() body: unknown, @Req() request: AuthRequest) {
    const id = uuid(rawId);
    const input = parse(stayEdit, body);
    return this.db.$transaction(async tx => {
      const current = await lockRoomAndStay(tx, id);
      if (current.status !== 'ACTIVE') throw new ConflictException('Faqat faol yashashni o‘zgartirish mumkin');
      const { departure, nights } = plannedDeparture(input.departureDate, current.actualCheckIn);
      const totalAmount = totalForNights(current.nightlyRate, nights);
      if (totalAmount < (await billingForStay(tx, id, current.totalAmount)).paidAmount) throw new ConflictException('Yangi jami to‘langan summadan kam bo‘lmasin. Avval hisobni tekshiring');
      const stay = await tx.stay.update({ where: { id }, data: { plannedCheckOut: departure, totalAmount, notes: input.notes } });
      await tx.auditLog.create({ data: { actorId: request.actor.id, action: 'STAY_UPDATED', entityType: 'Stay', entityId: id } });
      return stay;
    });
  }
}
