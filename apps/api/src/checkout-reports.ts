import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { CheckoutReportStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { Database } from './database';
import { CheckoutService, lockRoomAndStay } from './operations';
import { housekeepingRoles, managerRoles, staff } from './staff-access';
import { pageSchema, parse } from './validation';

const reportInput = z.object({ roomId: z.uuid(), stayId: z.uuid(), notes: z.string().trim().max(2000).optional() }).strict();
const querySchema = pageSchema.extend({ status: z.enum(CheckoutReportStatus).optional(), roomId: z.uuid().optional(),
  sort: z.enum(['reportedAt', 'reviewedAt', 'room']).default('reportedAt') });
const employee = { id: true, username: true, employeeProfile: { select: { displayName: true } } } as const;
const reportInclude = { room: { select: { id: true, number: true, floor: true, occupancy: true, cleanliness: true } },
  stay: { select: { id: true, status: true, plannedCheckOut: true, actualCheckOut: true } }, reportedBy: { select: employee }, reviewedBy: { select: employee },
} satisfies Prisma.CheckoutReportInclude;

@Injectable()
export class CheckoutReportsService {
  constructor(@Inject(Database) private readonly db: Database, @Inject(CheckoutService) private readonly checkout: CheckoutService) {}
  async eligibleRooms(actorId: string) {
    await staff(this.db, actorId, ['HOUSEKEEPER']);
    return this.db.stay.findMany({ where: { status: 'ACTIVE', room: { occupancy: 'OCCUPIED', sellable: true, category: { not: 'STAFF_ONLY' } } },
      select: { id: true, roomId: true, plannedCheckOut: true, room: { select: { number: true, floor: true } }, _count: { select: { guests: true } } }, orderBy: { room: { number: 'asc' } } });
  }
  async list(query: unknown, actorId: string) {
    const actor = await staff(this.db, actorId, housekeepingRoles);
    const input = parse(querySchema, query);
    const where: Prisma.CheckoutReportWhereInput = { status: input.status, roomId: input.roomId,
      reportedByUserId: actor.role === 'HOUSEKEEPER' ? actorId : undefined,
      ...(input.search ? { room: { number: /^\d{1,8}$/.test(input.search) ? Number(input.search) : -1 } } : {}),
    };
    const orderBy: Prisma.CheckoutReportOrderByWithRelationInput = input.sort === 'room' ? { room: { number: input.direction } } : { [input.sort]: input.direction };
    return this.db.$transaction(async tx => {
      const items = await tx.checkoutReport.findMany({ where, include: reportInclude, orderBy: [orderBy, { id: 'asc' }], skip: (input.page - 1) * input.pageSize, take: input.pageSize });
      const enriched = [];
      for (const item of items) {
        const primaryGuest = actor.role === 'HOUSEKEEPER' ? undefined : await tx.stayGuest.findFirst({ where: { stayId: item.stayId, isPrimary: true }, select: { guest: { select: { firstName: true, lastName: true, middleName: true } } } });
        enriched.push({ ...item, ...(primaryGuest ? { primaryGuest: primaryGuest.guest } : {}) });
      }
      return { items: enriched, total: await tx.checkoutReport.count({ where }), page: input.page, pageSize: input.pageSize };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async detail(id: string, actorId: string) {
    const actor = await staff(this.db, actorId, housekeepingRoles);
    const report = await this.db.checkoutReport.findUniqueOrThrow({ where: { id }, include: reportInclude });
    if (actor.role === 'HOUSEKEEPER' && report.reportedByUserId !== actorId) throw new ForbiddenException('Faqat o‘z bildirishnomalaringizni ko‘rishingiz mumkin');
    return report;
  }
  async create(body: unknown, actorId: string, reuse = false) {
    const input = parse(reportInput, body);
    return this.db.$transaction(async tx => {
      const stay = await lockRoomAndStay(tx, input.stayId);
      await staff(tx, actorId, ['HOUSEKEEPER'], true);
      if (stay.roomId !== input.roomId || stay.status !== 'ACTIVE' || stay.room.occupancy !== 'OCCUPIED' || !stay.room.sellable || stay.room.category === 'STAFF_ONLY') throw new ConflictException('Xonada tegishli faol yashash mavjud emas');
      const pending = await tx.checkoutReport.findFirst({ where: { stayId: stay.id, status: 'PENDING' }, include: reportInclude });
      if (pending && reuse) return pending;
      if (pending) throw new ConflictException('Bu yashash bo‘yicha bildirishnoma allaqachon kutilmoqda');
      const report = await tx.checkoutReport.create({ data: { ...input, reportedByUserId: actorId }, include: reportInclude });
      await tx.auditLog.create({ data: { actorId, action: 'CHECKOUT_REPORT_CREATED', entityType: 'CheckoutReport', entityId: report.id } });
      return report;
    });
  }
  async reject(id: string, actorId: string) {
    return this.db.$transaction(async tx => {
      const reference = await tx.checkoutReport.findUniqueOrThrow({ where: { id }, select: { stayId: true } });
      const stay = await lockRoomAndStay(tx, reference.stayId);
      await tx.$queryRaw`SELECT id FROM "CheckoutReport" WHERE id = ${id}::uuid FOR UPDATE`;
      await staff(tx, actorId, managerRoles, true);
      const report = await tx.checkoutReport.findUniqueOrThrow({ where: { id } });
      if (report.status === 'REJECTED') return { ...await tx.checkoutReport.findUniqueOrThrow({ where: { id }, include: reportInclude }), replayed: true };
      if (report.status !== 'PENDING' || stay.status !== 'ACTIVE' || stay.room.occupancy !== 'OCCUPIED' || report.roomId !== stay.roomId) throw new ConflictException('Bildirishnoma yoki yashash holati allaqachon o‘zgargan');
      const updated = await tx.checkoutReport.update({ where: { id }, data: { status: 'REJECTED', reviewedAt: new Date(), reviewedByUserId: actorId }, include: reportInclude });
      await tx.auditLog.create({ data: { actorId, action: 'CHECKOUT_REPORT_REJECTED', entityType: 'CheckoutReport', entityId: id } });
      return { ...updated, replayed: false };
    });
  }
  async confirm(id: string, body: unknown, actorId: string) {
    return this.checkout.confirmReport(id, body, actorId);
  }
}
