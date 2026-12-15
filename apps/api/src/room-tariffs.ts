import { Body, ConflictException, Controller, Get, Inject, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma, Role, type Room } from '@prisma/client';
import { z } from 'zod';
import { Database } from './database';
import { type AuthRequest, Roles } from './security';
import { JsonBody, ProtectedApi } from './api-docs';
import { parse, positiveRateSchema } from './validation';

export const tariffGroups = [
  { id: 'standard-double', title: 'Standart, 2 kishilik', category: 'STANDARD_DOUBLE', capacity: 2, numbers: [1, 2, 3, 4, 5, 6, 7] },
  { id: 'standard-single', title: 'Standart, 1 kishilik', category: 'STANDARD_SINGLE', capacity: 1, numbers: [8, 10, 11, 12, 13, 14] },
  { id: 'lux-triple', title: 'Lyuks, 3 kishilik', category: 'LUX_TRIPLE', capacity: 3, numbers: [15, 16, 17, 18, 21] },
  { id: 'lux-double', title: 'Lyuks, ikki kishilik karavot', category: 'LUX_DOUBLE', capacity: 2, numbers: [19, 20, 22] },
];
const inputSchema = z.object({ operation: z.enum(['BULK', 'INDIVIDUAL']), groupIds: z.array(z.string()).max(4).default([]), changes: z.array(z.object({ roomId: z.uuid(), expectedVersion: z.number().int().min(0).max(2147483647), nightlyRate: positiveRateSchema }).strict()).min(1).max(21), confirm: z.literal(true).optional() }).strict();
type Input = z.output<typeof inputSchema>;
const bodyProperties = { operation: { type: 'string', enum: ['BULK', 'INDIVIDUAL'] }, groupIds: { type: 'array', items: { type: 'string' } }, confirm: { type: 'boolean', enum: [true] }, changes: { type: 'array', minItems: 1, maxItems: 21, items: { type: 'object', additionalProperties: false, required: ['roomId', 'expectedVersion', 'nightlyRate'], properties: { roomId: { type: 'string', format: 'uuid' }, expectedVersion: { type: 'integer', minimum: 0 }, nightlyRate: { type: 'string', pattern: '^\\d{1,16}$', description: 'Musbat butun UZS, eng ko‘pi 1000000000000000' } } } } };
function verifiedInventory(rooms: Room[]) {
  const staff = rooms.find(room => room.number === 9);
  if (rooms.length !== 22 || !staff || staff.sellable || staff.category !== 'STAFF_ONLY' || staff.capacity !== 0 || staff.floor !== 1) throw new ConflictException('Xonalar tarkibi tasdiqlangan ro‘yxatga mos emas. Administrator tekshiruvi kerak');
  for (const group of tariffGroups) for (const number of group.numbers) {
    const room = rooms.find(item => item.number === number);
    if (!room || !room.sellable || room.category !== group.category || room.capacity !== group.capacity || room.floor !== (number <= 14 ? 1 : 2) || (group.id === 'lux-double' && room.bedType !== 'DOUBLE')) throw new ConflictException('Tarif guruhi xona maʼlumotlariga mos emas. Xonalar tarkibini tekshiring');
  }
}
function preview(rooms: Room[], input: Input) {
  verifiedInventory(rooms);
  if (new Set(input.changes.map(change => change.roomId)).size !== input.changes.length || new Set(input.groupIds).size !== input.groupIds.length) throw new ConflictException('Takrorlangan xona yoki guruh yuborilgan');
  if (input.operation === 'INDIVIDUAL' && (input.changes.length !== 1 || input.groupIds.length)) throw new ConflictException('Individual tarif uchun bitta xona tanlang');
  if (input.operation === 'BULK') {
    const groups = tariffGroups.filter(group => input.groupIds.includes(group.id));
    const targets = groups.flatMap(group => group.numbers);
    if (groups.length !== input.groupIds.length || !targets.length || targets.length !== input.changes.length || input.changes.some(change => !targets.includes(rooms.find(room => room.id === change.roomId)?.number ?? -1))) throw new ConflictException('Guruhning barcha xonalari to‘liq yuborilishi kerak');
    for (const group of groups) {
      const rates = input.changes.filter(change => group.numbers.includes(rooms.find(room => room.id === change.roomId)?.number ?? -1)).map(change => BigInt(change.nightlyRate).toString());
      if (new Set(rates).size !== 1) throw new ConflictException('Guruh uchun bitta yangi tarif kiriting');
    }
  }
  return input.changes.map(change => {
    const room = rooms.find(item => item.id === change.roomId);
    if (!room || !room.sellable || room.number === 9) throw new ConflictException('Xodimlar xonasi uchun tarif belgilanmaydi');
    if (room.version !== change.expectedVersion) throw new ConflictException('Xona maʼlumotlari o‘zgardi. Yangilab, tariflarni qayta tasdiqlang');
    return { roomId: room.id, number: room.number, previousRate: room.nightlyRate.toString(), nightlyRate: BigInt(change.nightlyRate).toString(), expectedVersion: room.version };
  }).sort((a, b) => a.number - b.number);
}
@ApiTags('Room tariffs')
@ProtectedApi()
@Roles(Role.ADMIN)
@Controller('room-tariffs')
export class RoomTariffsController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  async list() {
    const rooms = await this.db.room.findMany({ orderBy: { number: 'asc' } });
    verifiedInventory(rooms);
    const sellable = rooms.filter(room => room.sellable);
    return { rooms: sellable, groups: tariffGroups.map(group => {
      const members = sellable.filter(room => group.numbers.includes(room.number));
      const rates = new Set(members.map(room => room.nightlyRate.toString()));
      return { id: group.id, title: group.title, roomIds: members.map(room => room.id), numbers: members.map(room => room.number), currentRate: rates.size === 1 ? members[0]!.nightlyRate.toString() : null, configured: members.filter(room => room.nightlyRate > 0n).length };
    }), summary: { physical: rooms.length, sellable: sellable.length, configured: sellable.filter(room => room.nightlyRate > 0n).length, unconfigured: sellable.filter(room => room.nightlyRate === 0n).length, groups: tariffGroups.length, theoreticalRevenue: sellable.reduce((sum, room) => sum + room.nightlyRate, 0n).toString() } };
  }
  @Post('preview')
  @JsonBody(bodyProperties, ['operation', 'changes'])
  async inspect(@Body() body: unknown) {
    const input = parse(inputSchema, body);
    return this.db.$transaction(async tx => ({ changes: preview(await tx.room.findMany(), input) }), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  @Post('apply')
  @JsonBody(bodyProperties, ['operation', 'changes', 'confirm'])
  async apply(@Body() body: unknown, @Req() request: AuthRequest) {
    const input = parse(inputSchema.required({ confirm: true }), body);
    return this.db.$transaction(async tx => {
      // Shared room locks, acquired in stable order, serialize tariff/check-in writers.
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "Room" ORDER BY id FOR UPDATE`);
      const changes = preview(await tx.room.findMany(), input);
      const changed = changes.filter(change => change.previousRate !== change.nightlyRate);
      for (const change of changed) {
        await tx.room.update({ where: { id: change.roomId }, data: { nightlyRate: BigInt(change.nightlyRate), version: { increment: 1 } } });
        await tx.auditLog.create({ data: { actorId: request.actor.id, action: 'ROOM_TARIFF_UPDATED', entityType: 'Room', entityId: change.roomId, metadata: { operation: input.operation, roomNumber: change.number, previousNightlyRate: change.previousRate, nightlyRate: change.nightlyRate } } });
      }
      return { changed: changed.length, changes };
    });
  }
}
