import { Body, ConflictException, Controller, Get, Inject, Injectable, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaymentMethod, PaymentStatus, Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { Database } from './database';
import { AuthRequest, Roles } from './security';
import { pageSchema, parse, uuid } from './validation';
import { JsonBody, ProtectedApi, Queries } from './api-docs';
import { balance, balancesCte, billingForStay } from './accounting';
import { hotelDay } from './hotel-time';
import { managerRoles, staff } from './staff-access';
import { cancelRoomLights, cleaningAudit } from './cleaning-state';
import { cleaningNotification } from './outbox';

const moneyInput = z.string().regex(/^\d{1,19}$/).transform(BigInt).refine(value => value <= 9223372036854775807n, 'Summa juda katta');
const paymentInput = z.object({ stayId: z.uuid(), amount: moneyInput.refine(value => value > 0n, 'Summa musbat bo‘lsin'), method: z.enum(PaymentMethod), idempotencyKey: z.uuid() }).strict();
const checkoutInput = z.object({ confirm: z.literal(true), acknowledgeUnpaid: z.boolean().default(false), expectedTotalAmount: moneyInput, expectedPaidAmount: moneyInput }).strict();

// Lock order is Room -> Stay everywhere that can mutate both. Payments lock only Stay.
export async function lockRoomAndStay(tx: Prisma.TransactionClient, stayId: string) {
  const reference = await tx.stay.findUnique({ where: { id: stayId }, select: { roomId: true } });
  if (!reference) throw new NotFoundException('Yashash topilmadi');
  await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${reference.roomId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "Stay" WHERE id = ${stayId}::uuid FOR UPDATE`;
  return tx.stay.findUniqueOrThrow({ where: { id: stayId }, include: { room: true } });
}

@Injectable()
export class CheckoutService {
  constructor(@Inject(Database) private readonly db: Database) {}
  async confirm(stayId: string, body: unknown, actorId: string) {
    const input = parse(checkoutInput, body);
    return this.db.$transaction(tx => this.finish(tx, stayId, input, actorId), { timeout: 15000 });
  }
  async confirmReport(reportId: string, body: unknown, actorId: string) {
    const input = parse(checkoutInput, body);
    return this.db.$transaction(async tx => {
      const reference = await tx.checkoutReport.findUniqueOrThrow({ where: { id: reportId }, select: { stayId: true } });
      return this.finish(tx, reference.stayId, input, actorId, reportId);
    }, { timeout: 15000 });
  }
  private async finish(tx: Prisma.TransactionClient, stayId: string, input: z.output<typeof checkoutInput>, actorId: string, reportId?: string) {
      const stay = await lockRoomAndStay(tx, stayId);
      await staff(tx, actorId, managerRoles, true);
      if (reportId) {
        await tx.$queryRaw`SELECT id FROM "CheckoutReport" WHERE id = ${reportId}::uuid FOR UPDATE`;
        const report = await tx.checkoutReport.findUniqueOrThrow({ where: { id: reportId } });
        if (report.roomId !== stay.roomId || report.stayId !== stay.id || report.status === 'REJECTED'
          || (report.status === 'PENDING' && stay.status !== 'ACTIVE') || (report.status === 'CONFIRMED' && stay.status !== 'CHECKED_OUT')) {
          throw new ConflictException('Bildirishnoma allaqachon ko‘rib chiqilgan yoki yashash holati o‘zgargan');
        }
      }
      const financials = await billingForStay(tx, stay.id, stay.totalAmount);
      if (stay.status === 'CHECKED_OUT') {
        // In particular, never dirty/vacate a room again after another guest arrives.
        return { stay: { ...stay, ...financials }, cleaningTask: await tx.cleaningTask.findFirst({ where: { stayId, type: 'FULL_CLEANING' } }), replayed: true };
      }
      if (stay.status !== 'ACTIVE' || stay.room.occupancy !== 'OCCUPIED') throw new ConflictException('Faol, band xonadagi yashash talab qilinadi');
      if (input.expectedTotalAmount !== stay.totalAmount || input.expectedPaidAmount !== financials.paidAmount) throw new ConflictException('Hisob o‘zgardi. Maʼlumotlarni yangilab, qayta tasdiqlang');
      if (financials.remainingBalance > 0n && !input.acknowledgeUnpaid) throw new ConflictException('Qarzdorlik mavjud. To‘lanmagan qoldiq bilan ketishni alohida tasdiqlang');
      if (await tx.cleaningTask.findFirst({ where: { stayId, type: 'FULL_CLEANING' } })) throw new ConflictException('Bu yashash uchun to‘liq tozalash allaqachon mavjud. Holatni tekshiring');
      const actualCheckOut = new Date();
      const { serviceDate } = hotelDay(actualCheckOut);
      const updated = await tx.stay.update({ where: { id: stayId }, data: { status: 'CHECKED_OUT', actualCheckOut } });
      const room = await tx.room.update({ where: { id: stay.roomId }, data: { occupancy: 'VACANT', cleanliness: 'DIRTY', version: { increment: 1 } } });
      await cancelRoomLights(tx, room.id, serviceDate, 'FULL_CLEANING_PRIORITY', actorId);
      const cleaningTask = await tx.cleaningTask.create({ data: { roomId: room.id, stayId, serviceDate, type: 'FULL_CLEANING', createdById: actorId } });
      await cleaningNotification(tx, cleaningTask);
      await cleaningAudit(tx, actorId, 'CLEANING_CREATED', cleaningTask.id, { source: 'CONFIRMED_CHECKOUT' });
      const reports = await tx.checkoutReport.findMany({ where: { stayId, status: 'PENDING' }, select: { id: true } });
      await tx.checkoutReport.updateMany({ where: { stayId, status: 'PENDING' }, data: { status: 'CONFIRMED', reviewedByUserId: actorId, reviewedAt: actualCheckOut } });
      for (const report of reports) await tx.auditLog.create({ data: { actorId, action: 'CHECKOUT_REPORT_CONFIRMED', entityType: 'CheckoutReport', entityId: report.id } });
      await tx.auditLog.create({ data: { actorId, action: 'STAY_CHECKED_OUT', entityType: 'Stay', entityId: stayId,
        metadata: { cleaningTaskId: cleaningTask.id, acknowledgedUnpaid: financials.remainingBalance > 0n } } });
      return { stay: { ...updated, room, ...financials }, cleaningTask, replayed: false };
  }
}

@ApiTags('Stay finances and checkout')
@ProtectedApi()
@Roles(Role.ADMIN, Role.RECEPTIONIST)
@Controller('stays')
export class StayOperationsController {
  constructor(@Inject(Database) private readonly db: Database, @Inject(CheckoutService) private readonly checkout: CheckoutService) {}
  @Get(':id/payments')
  @Queries('page', 'pageSize')
  @ApiOperation({ summary: 'Yashash hisobi va to‘lovlar tarixi', description: 'COMPLETED to‘lovlar hisobga olinadi. Barcha summalar butun UZS o‘nlik satrlari.' })
  async payments(@Param('id') rawId: string, @Query() query: unknown) {
    const id = uuid(rawId);
    const { page, pageSize } = parse(pageSchema, query);
    return this.db.$transaction(async tx => {
      const stay = await tx.stay.findUniqueOrThrow({ where: { id }, include: { room: true, guests: { include: { guest: true } } } });
      const billing = await billingForStay(tx, id, stay.totalAmount);
      const items = await tx.payment.findMany({ where: { stayId: id }, orderBy: [{ transactionAt: 'desc' }, { id: 'asc' }], take: pageSize, skip: (page - 1) * pageSize });
      const total = await tx.payment.count({ where: { stayId: id } });
      return { stay, billing, items, total, page, pageSize };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  @Post(':id/check-out')
  @ApiOperation({ summary: 'Haqiqiy ketishni tasdiqlash', description: 'Takroriy tasdiq yangi vazifa yaratmaydi. Qarzdorlik bilan ketish acknowledgeUnpaid=true talab qiladi. Expected summalar eskirgan tasdiqni rad etadi.' })
  @JsonBody({ confirm: { type: 'boolean', enum: [true] }, acknowledgeUnpaid: { type: 'boolean', default: false }, expectedTotalAmount: { type: 'string', pattern: '^\\d+$' }, expectedPaidAmount: { type: 'string', pattern: '^\\d+$' } }, ['confirm', 'expectedTotalAmount', 'expectedPaidAmount'])
  confirm(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthRequest) { return this.checkout.confirm(uuid(id), body, request.actor.id); }
}

const paymentQuery = pageSchema.extend({ roomId: z.uuid().optional(), guestId: z.uuid().optional(), stayId: z.uuid().optional(),
  from: z.iso.date().optional(), to: z.iso.date().optional(), method: z.enum(PaymentMethod).optional(),
  status: z.enum(['UNPAID', 'PARTIAL', 'PAID']).optional(), transactionStatus: z.enum(PaymentStatus).optional(),
}).refine(value => !value.from || !value.to || value.from <= value.to, 'Sana oralig‘ini tekshiring');
type PaymentRow = { id: string; stayId: string; amount: bigint; method: PaymentMethod; status: PaymentStatus; transactionAt: Date; createdAt: Date; roomId: string; roomNumber: number; primaryGuest: string; totalAmount: bigint; paidAmount: bigint };

@ApiTags('Payments')
@ProtectedApi()
@Roles(Role.ADMIN, Role.RECEPTIONIST)
@Controller('payments')
export class PaymentsController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  @Queries('page', 'pageSize', 'search', 'direction', 'roomId', 'guestId', 'stayId', 'from', 'to', 'method', 'status', 'transactionStatus')
  @ApiOperation({ summary: 'To‘lovlar tarixi', description: 'status — yashashning joriy UNPAID/PARTIAL/PAID holati; transactionStatus — yozuvning PENDING/COMPLETED/VOIDED holati. Nol to‘lovli yashashlar dashboard qarzdorlik bo‘limida ko‘rinadi. Sanalar Asia/Tashkent bo‘yicha.' })
  async list(@Query() query: unknown) {
    const input = parse(paymentQuery, query);
    const from = input.from ? new Date(`${input.from}T00:00:00+05:00`) : null;
    const to = input.to ? new Date(new Date(`${input.to}T00:00:00+05:00`).getTime() + 86400000) : null;
    const filter = Prisma.sql`WHERE (${input.roomId ?? null}::uuid IS NULL OR s."roomId" = ${input.roomId ?? null}::uuid)
      AND (${input.stayId ?? null}::uuid IS NULL OR p."stayId" = ${input.stayId ?? null}::uuid)
      AND (${input.method ?? null}::text IS NULL OR p.method::text = ${input.method ?? null})
      AND (${input.transactionStatus ?? null}::text IS NULL OR p.status::text = ${input.transactionStatus ?? null})
      AND (${input.status ?? null}::text IS NULL OR s."paymentStatus" = ${input.status ?? null})
      AND (${from}::timestamptz IS NULL OR p."transactionAt" >= ${from}) AND (${to}::timestamptz IS NULL OR p."transactionAt" < ${to})
      AND (${input.guestId ?? null}::uuid IS NULL OR EXISTS(SELECT 1 FROM "StayGuest" sg WHERE sg."stayId" = s.id AND sg."guestId" = ${input.guestId ?? null}::uuid))
      AND (${input.search} = '' OR r.number::text ILIKE ${`%${input.search}%`} OR EXISTS(SELECT 1 FROM "StayGuest" sg JOIN "Guest" g ON g.id = sg."guestId" WHERE sg."stayId" = s.id AND CONCAT_WS(' ',g."lastName",g."firstName",g."middleName") ILIKE ${`%${input.search}%`}))`;
    const joins = Prisma.sql`FROM "Payment" p JOIN balances s ON s.id = p."stayId" JOIN "Room" r ON r.id = s."roomId" ${filter}`;
    const direction = input.direction === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    return this.db.$transaction(async tx => {
      const rows = await tx.$queryRaw<PaymentRow[]>(Prisma.sql`${balancesCte} SELECT p.id, p."stayId", p.amount, p.method, p.status, p."transactionAt", p."createdAt", s."roomId", r.number AS "roomNumber", s."totalAmount", s."paidAmount",
        (SELECT CONCAT_WS(' ',g."lastName",g."firstName",g."middleName") FROM "StayGuest" sg JOIN "Guest" g ON g.id = sg."guestId" WHERE sg."stayId" = s.id AND sg."isPrimary") AS "primaryGuest"
        ${joins} ORDER BY p."transactionAt" ${direction}, p.id ASC LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}`);
      const counts = await tx.$queryRaw<{ total: number }[]>(Prisma.sql`${balancesCte} SELECT COUNT(*)::int AS total ${joins}`);
      return { items: rows.map(row => ({ ...row, ...balance(row.totalAmount, row.paidAmount) })), total: counts[0]!.total, page: input.page, pageSize: input.pageSize };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  @Post()
  @ApiOperation({ summary: 'To‘lovni qayd etish', description: 'Bir foydalanuvchi amali uchun bitta UUID idempotencyKey. Shu kalit bilan takrorlash avvalgi yozuvni qaytaradi; o‘zgartirilgan summa/usul/yashash 409. Ortiqcha to‘lov rad etiladi. Tarixni o‘chirish/tahrirlash endpointi yo‘q.' })
  @JsonBody({ stayId: { type: 'string', format: 'uuid' }, amount: { type: 'string', pattern: '^\\d+$' }, method: { type: 'string', enum: ['CASH', 'CARD'] }, idempotencyKey: { type: 'string', format: 'uuid' } }, ['stayId', 'amount', 'method', 'idempotencyKey'])
  async create(@Body() body: unknown, @Req() request: AuthRequest) {
    const input = parse(paymentInput, body);
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey},0))::text`;
      const previous = await tx.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (previous) {
        if (previous.stayId !== input.stayId || previous.amount !== input.amount || previous.method !== input.method) throw new ConflictException('Takroriy to‘lov kaliti boshqa maʼlumotlarga tegishli');
        const stay = await tx.stay.findUniqueOrThrow({ where: { id: input.stayId } });
        return { payment: previous, billing: await billingForStay(tx, stay.id, stay.totalAmount), replayed: true };
      }
      await tx.$queryRaw`SELECT id FROM "Stay" WHERE id = ${input.stayId}::uuid FOR UPDATE`;
      const stay = await tx.stay.findUniqueOrThrow({ where: { id: input.stayId } });
      if (stay.status === 'CANCELLED') throw new ConflictException('Bekor qilingan yashash uchun to‘lov qabul qilinmaydi');
      const before = await billingForStay(tx, stay.id, stay.totalAmount);
      if (input.amount > before.remainingBalance) throw new ConflictException('Summa qolgan qarzdorlikdan oshmasin');
      const payment = await tx.payment.create({ data: { ...input, recordedById: request.actor.id, status: 'COMPLETED' } });
      await tx.auditLog.create({ data: { actorId: request.actor.id, action: 'PAYMENT_RECORDED', entityType: 'Payment', entityId: payment.id, metadata: { stayId: stay.id } } });
      return { payment, billing: await billingForStay(tx, stay.id, stay.totalAmount), replayed: false };
    }, { timeout: 15000 });
  }
}
