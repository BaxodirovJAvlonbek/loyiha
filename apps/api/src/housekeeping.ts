import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CleaningStatus, CleaningType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { Database } from './database';
import { hotelDate, hotelDay } from './hotel-time';
import { pageSchema, parse } from './validation';
import { housekeepingRoles, managerRoles, staff } from './staff-access';
import { cancelRoomLights, cleaningAudit, unfinished } from './cleaning-state';
import { cleaningNotification } from './outbox';

const employeeSelect = { id: true, username: true, active: true, employeeProfile: { select: { displayName: true } } } as const;
export const taskInclude = { room: { select: { id: true, number: true, floor: true, category: true, occupancy: true, cleanliness: true } },
  stay: { select: { id: true, roomId: true, status: true, plannedCheckOut: true, actualCheckOut: true } },
  assignedTo: { select: employeeSelect }, createdBy: { select: employeeSelect }, completedBy: { select: employeeSelect }, inspectedBy: { select: employeeSelect },
} satisfies Prisma.CleaningTaskInclude;
const taskQuery = pageSchema.extend({ roomId: z.uuid().optional(), floor: z.coerce.number().int().min(1).max(2).optional(),
  type: z.enum(CleaningType).optional(), status: z.enum(CleaningStatus).optional(), assignedToId: z.union([z.uuid(), z.literal('unassigned')]).optional(),
  serviceDate: z.iso.date().optional(), scope: z.enum(['plan', 'history', 'all']).default('plan'),
  sort: z.enum(['serviceDate', 'room', 'status', 'createdAt', 'startedAt', 'completedAt']).default('serviceDate'),
});
export const serviceDay = (value?: string, now = new Date()) => hotelDay(new Date(`${parse(z.iso.date(), value ?? hotelDate(now))}T12:00:00+05:00`));
const manualInput = z.object({ roomId: z.uuid(), stayId: z.uuid(), type: z.enum(CleaningType), serviceDate: z.iso.date(), notes: z.string().trim().max(2000).optional(), assignedToId: z.uuid().optional() }).strict();

@Injectable()
export class HousekeepingService {
  constructor(@Inject(Database) private readonly db: Database) {}
  async assignees(actorId: string, includeInactive = false) {
    await staff(this.db, actorId, managerRoles);
    return this.db.user.findMany({ where: { role: 'HOUSEKEEPER', ...(includeInactive ? {} : { active: true }) }, select: employeeSelect, orderBy: { username: 'asc' } });
  }
  async list(query: unknown, actorId: string, history = false) {
    const user = await staff(this.db, actorId, housekeepingRoles);
    const input = parse(taskQuery, query);
    if (user.role === 'HOUSEKEEPER' && input.assignedToId && input.assignedToId !== actorId) throw new ForbiddenException('Faqat o‘zingizga biriktirilgan vazifalar');
    const { start, end, serviceDate } = serviceDay(input.serviceDate);
    const scope = history ? 'history' : input.scope;
    const dateScope: Prisma.CleaningTaskWhereInput = scope === 'plan' ? {
      serviceDate: { lte: serviceDate }, OR: [{ serviceDate }, { type: 'FULL_CLEANING', status: { in: [...unfinished] } }, { completedAt: { gte: start, lt: end } }],
    } : { ...(input.serviceDate ? { serviceDate } : {}), ...(scope === 'history' ? { status: { in: ['COMPLETED', 'CANCELLED'] } } : {}) };
    const number = /^\d{1,8}$/.test(input.search) ? Number(input.search) : -1;
    const where: Prisma.CleaningTaskWhereInput = { AND: [dateScope, {
      roomId: input.roomId, room: { floor: input.floor }, type: input.type, status: input.status,
      assignedToId: user.role === 'HOUSEKEEPER' ? actorId : input.assignedToId === 'unassigned' ? null : input.assignedToId,
      ...(input.search ? { OR: [{ room: { number } }, { assignedTo: { username: { contains: input.search, mode: 'insensitive' } } }, { assignedTo: { employeeProfile: { displayName: { contains: input.search, mode: 'insensitive' } } } }] } : {}),
    }] };
    const orderBy: Prisma.CleaningTaskOrderByWithRelationInput = input.sort === 'room' ? { room: { number: input.direction } } : { [input.sort]: input.direction };
    return this.db.$transaction(async tx => {
      const items = await tx.cleaningTask.findMany({ where, include: taskInclude, orderBy: [orderBy, { id: 'asc' }], take: input.pageSize, skip: (input.page - 1) * input.pageSize });
      const groups = await tx.cleaningTask.groupBy({ by: ['status'], where, _count: true });
      const count = (status: string) => groups.find(group => group.status === status)?._count ?? 0;
      const visible = [];
      for (const item of items) visible.push({ ...item, blocker: await this.taskBlocker(tx, item.id) });
      return { items: visible, total: await tx.cleaningTask.count({ where }), counts: { pending: count('PENDING'), inProgress: count('IN_PROGRESS'), completed: count('COMPLETED') }, page: input.page, pageSize: input.pageSize };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async detail(id: string, actorId: string) {
    const user = await staff(this.db, actorId, housekeepingRoles);
    const task = await this.db.cleaningTask.findUniqueOrThrow({ where: { id }, include: taskInclude });
    if (user.role === 'HOUSEKEEPER' && task.assignedToId !== actorId) throw new ForbiddenException('Vazifa sizga biriktirilmagan');
    const history = await this.db.auditLog.findMany({ where: { entityType: 'CleaningTask', entityId: id },
      select: { id: true, action: true, createdAt: true, metadata: true, actor: { select: employeeSelect } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return { ...task, history, blocker: await this.taskBlocker(this.db, id) };
  }
  private async taskBlocker(tx: Prisma.TransactionClient, id: string) {
    const task = await tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: { room: true, stay: true } });
    if (!unfinished.includes(task.status as 'PENDING' | 'IN_PROGRESS')) return null;
    if (task.serviceDate > serviceDay().serviceDate) return 'Kelajak sanasidagi vazifa. Xizmat sanasini kuting.';
    try { await this.validContext(tx, task); return null; }
    catch (error) { if (error instanceof ConflictException) return error.message; throw error; }
  }
  private async lockedTask(tx: Prisma.TransactionClient, id: string) {
    const reference = await tx.cleaningTask.findUnique({ where: { id }, select: { roomId: true, stayId: true } });
    if (!reference) throw new NotFoundException('Vazifa topilmadi');
    await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${reference.roomId}::uuid FOR UPDATE`;
    if (reference.stayId) await tx.$queryRaw`SELECT id FROM "Stay" WHERE id = ${reference.stayId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "CleaningTask" WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: { room: true, stay: true } });
  }
  private async validContext(tx: Prisma.TransactionClient, task: Awaited<ReturnType<HousekeepingService['lockedTask']>>, now = new Date()) {
    if (!task.room.sellable || task.room.category === 'STAFF_ONLY' || !task.stay || task.stay.roomId !== task.roomId) throw new ConflictException('Sotiladigan xona va unga tegishli yashash talab qilinadi');
    if (task.room.occupancy === 'OUT_OF_SERVICE') throw new ConflictException('Maʼmuriy cheklov: xona xizmatdan tashqari. Administrator cheklov sababini tekshirishi kerak; tozalovchi uni olib tashlay olmaydi.');
    if (task.type === 'FULL_CLEANING') {
      const latest = await tx.stay.findFirst({ where: { roomId: task.roomId, status: { not: 'CANCELLED' } }, orderBy: [{ actualCheckIn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] });
      if (task.stay.status !== 'CHECKED_OUT' || !task.stay.actualCheckOut) throw new ConflictException('Yashashning haqiqiy ketishi tasdiqlanmagan. Qabulxona ketishni tekshirishi kerak.');
      if (task.room.occupancy !== 'VACANT' || await tx.stay.count({ where: { roomId: task.roomId, status: 'ACTIVE' } })) throw new ConflictException('Xona band yoki faol yashash mavjud. Qabulxonaga murojaat qiling; tozalovchi xonani bo‘shata olmaydi.');
      if (latest?.id !== task.stayId) throw new ConflictException('Vazifa oldingi yashashga tegishli. Administrator eng oxirgi yashash vazifasini tekshirsin; eski vazifa bajarilmaydi.');
    } else {
      const cutoff = serviceDay(hotelDate(now)).end;
      if (task.stay.status !== 'ACTIVE' || task.stay.actualCheckIn > now || task.room.occupancy !== 'OCCUPIED' || task.stay.plannedCheckOut < cutoff) throw new ConflictException('Avval ketish holatini aniqlang: yengil tozalash faqat qoladigan mehmonlar uchun');
      if (await tx.cleaningTask.count({ where: { roomId: task.roomId, type: 'FULL_CLEANING', status: { in: [...unfinished] }, serviceDate: { lte: task.serviceDate } } })) throw new ConflictException('To‘liq tozalash ustuvor');
    }
  }
  async assign(id: string, assignedToId: string | null, actorId: string) {
    return this.db.$transaction(async tx => {
      const task = await this.lockedTask(tx, id);
      await staff(tx, actorId, managerRoles, true);
      if (!unfinished.includes(task.status as 'PENDING' | 'IN_PROGRESS')) throw new ConflictException('Faqat tugallanmagan vazifani biriktirish mumkin');
      if (assignedToId) await staff(tx, assignedToId, ['HOUSEKEEPER'], true);
      if (task.assignedToId === assignedToId) return tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: taskInclude });
      await tx.cleaningTask.update({ where: { id }, data: { assignedToId } });
      await cleaningNotification(tx, { ...task, assignedToId });
      await cleaningAudit(tx, actorId, 'CLEANING_ASSIGNED', id, { previousAssignedToId: task.assignedToId, assignedToId });
      return tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: taskInclude });
    });
  }
  async execute(id: string, action: 'start' | 'complete', actorId: string) {
    return this.db.$transaction(async tx => {
      const task = await this.lockedTask(tx, id);
      await staff(tx, actorId, ['HOUSEKEEPER'], true);
      if (task.assignedToId !== actorId) throw new ForbiddenException('Vazifa sizga biriktirilmagan');
      if ((action === 'start' && task.status === 'IN_PROGRESS') || (action === 'complete' && task.status === 'COMPLETED')) {
        return { ...await tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: taskInclude }), replayed: true };
      }
      if ((action === 'start' && task.status !== 'PENDING') || (action === 'complete' && task.status !== 'IN_PROGRESS')) throw new ConflictException('Vazifa holati bu amalga mos emas. Avval ishni boshlang; bekor qilingan vazifani yakunlab bo‘lmaydi');
      const now = new Date();
      if (task.serviceDate > serviceDay(undefined, now).serviceDate) throw new ConflictException('Kelajak sanasidagi vazifani hozir bajarib bo‘lmaydi');
      await this.validContext(tx, task, now);
      if (action === 'start') {
        if (await tx.cleaningTask.count({ where: { roomId: task.roomId, status: 'IN_PROGRESS', id: { not: id } } })) throw new ConflictException('Xonada boshqa tozalash davom etmoqda');
        await tx.cleaningTask.update({ where: { id }, data: { status: 'IN_PROGRESS', startedAt: now, previousCleanliness: task.room.cleanliness } });
        await tx.room.update({ where: { id: task.roomId }, data: { cleanliness: 'CLEANING', version: { increment: 1 } } });
      } else {
        const inspection = task.type === 'FULL_CLEANING' && (await tx.setting.findUnique({ where: { key: 'inspectionEnabled' } }))?.value === true;
        await tx.cleaningTask.update({ where: { id }, data: { status: 'COMPLETED', completedAt: now, completedById: actorId } });
        await tx.notification.updateMany({ where: { type: 'UNASSIGNED_CLEANING_ALERT', resolvedAt: null, payload: { path: ['taskId'], equals: id } }, data: { resolvedAt: now } });
        await tx.room.update({ where: { id: task.roomId }, data: { cleanliness: inspection ? 'INSPECTION' : 'CLEAN', version: { increment: 1 } } });
      }
      await cleaningAudit(tx, actorId, action === 'start' ? 'CLEANING_STARTED' : 'CLEANING_COMPLETED', id);
      return { ...await tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: taskInclude }), replayed: false };
    }, { timeout: 15000 });
  }
  async cancel(id: string, actorId: string) {
    return this.db.$transaction(async tx => {
      const task = await this.lockedTask(tx, id);
      await staff(tx, actorId, managerRoles, true);
      if (task.status === 'COMPLETED') throw new ConflictException('Tugallangan vazifani bekor qilib bo‘lmaydi');
      if (task.status === 'CANCELLED') return tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: taskInclude });
      await tx.cleaningTask.update({ where: { id }, data: { status: 'CANCELLED', cancellationReason: 'MANUAL' } });
      await tx.notification.updateMany({ where: { type: 'UNASSIGNED_CLEANING_ALERT', resolvedAt: null, payload: { path: ['taskId'], equals: id } }, data: { resolvedAt: new Date() } });
      const latest = await tx.stay.findFirst({ where: { roomId: task.roomId, status: { not: 'CANCELLED' } }, orderBy: [{ actualCheckIn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] });
      if (task.status === 'IN_PROGRESS' && task.room.cleanliness === 'CLEANING' && latest?.id === task.stayId
        && !await tx.cleaningTask.count({ where: { roomId: task.roomId, id: { not: id }, status: 'IN_PROGRESS' } })) {
        await tx.room.update({ where: { id: task.roomId }, data: { cleanliness: task.type === 'FULL_CLEANING' ? 'DIRTY' : task.previousCleanliness ?? 'DIRTY', version: { increment: 1 } } });
      }
      await cleaningAudit(tx, actorId, 'CLEANING_CANCELLED', id, { previousStatus: task.status, reason: 'MANUAL' });
      return tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: taskInclude });
    });
  }
  async reopen(id: string, actorId: string) {
    return this.db.$transaction(async tx => {
      const task = await this.lockedTask(tx, id);
      await staff(tx, actorId, managerRoles, true);
      if (task.status !== 'CANCELLED') throw new ConflictException('Faqat bekor qilingan vazifani qayta ochish mumkin');
      await this.validContext(tx, task);
      await tx.cleaningTask.update({ where: { id }, data: { status: 'PENDING', startedAt: null, cancellationReason: null, previousCleanliness: null } });
      if (task.type === 'FULL_CLEANING') await tx.room.update({ where: { id: task.roomId }, data: { cleanliness: 'DIRTY', version: { increment: 1 } } });
      await cleaningAudit(tx, actorId, 'CLEANING_REOPENED', id, { previousStartedAt: task.startedAt?.toISOString() ?? null });
      return tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: taskInclude });
    });
  }
  async inspect(id: string, actorId: string) {
    return this.db.$transaction(async tx => {
      const task = await this.lockedTask(tx, id);
      await staff(tx, actorId, managerRoles, true);
      if (task.type !== 'FULL_CLEANING' || task.status !== 'COMPLETED') throw new ConflictException('Tugallangan to‘liq tozalash talab qilinadi');
      if (task.inspectedAt) return tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: taskInclude });
      await this.validContext(tx, task);
      if (task.room.cleanliness !== 'INSPECTION') throw new ConflictException('Xona tekshiruv holatida emas');
      await tx.cleaningTask.update({ where: { id }, data: { inspectedAt: new Date(), inspectedById: actorId } });
      await tx.room.update({ where: { id: task.roomId }, data: { cleanliness: 'CLEAN', version: { increment: 1 } } });
      await cleaningAudit(tx, actorId, 'CLEANING_INSPECTED', id);
      return tx.cleaningTask.findUniqueOrThrow({ where: { id }, include: taskInclude });
    });
  }
  async reconcileRoom(roomId: string, actorId: string) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Room" WHERE id=${roomId}::uuid FOR UPDATE`;
      await staff(tx, actorId, ['ADMIN'], true);
      const reference = await tx.cleaningTask.findFirst({ where: { roomId, type: 'FULL_CLEANING' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      if (!reference) throw new ConflictException('Bu xona uchun to‘liq tozalash vazifasi topilmadi');
      const task = await this.lockedTask(tx, reference.id);
      await this.validContext(tx, task);
      if (task.status !== 'COMPLETED' || !task.startedAt || !task.completedAt || !task.completedById || task.completedAt < task.startedAt || task.completedAt < task.stay!.actualCheckOut!) throw new ConflictException('Oxirgi to‘liq tozalash haqiqatan yakunlangani tasdiqlanmagan');
      if (!await tx.auditLog.count({ where: { entityType: 'CleaningTask', entityId: task.id, action: 'CLEANING_COMPLETED', actorId: task.completedById } })) throw new ConflictException('Tozalash yakuni uchun asl audit hodisasi topilmadi');
      if (await tx.cleaningTask.count({ where: { roomId, status: { in: [...unfinished] } } })) throw new ConflictException('Xonada tugallanmagan tozalash vazifasi mavjud');
      if (task.room.cleanliness === 'CLEAN') return { room: task.room, taskId: task.id, replayed: true };
      if (task.room.cleanliness !== 'INSPECTION') throw new ConflictException('Faqat tekshiruvda qolgan xona bu amal orqali tuzatiladi');
      const room = await tx.room.update({ where: { id: roomId }, data: { cleanliness: 'CLEAN', version: { increment: 1 } } });
      await tx.cleaningTask.update({ where: { id: task.id }, data: { inspectedAt: new Date(), inspectedById: actorId } });
      await cleaningAudit(tx, actorId, 'CLEANING_INSPECTED', task.id, { reason: 'COMPLETED_CLEANING_RECONCILIATION' });
      return { room, taskId: task.id, replayed: false };
    });
  }
  async create(body: unknown, actorId: string) {
    const input = parse(manualInput, body);
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${input.roomId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Stay" WHERE id = ${input.stayId}::uuid FOR UPDATE`;
      await staff(tx, actorId, ['ADMIN'], true);
      const stay = await tx.stay.findUniqueOrThrow({ where: { id: input.stayId } });
      const room = await tx.room.findUniqueOrThrow({ where: { id: input.roomId } });
      const { serviceDate, end } = serviceDay(input.serviceDate);
      if (serviceDate < serviceDay().serviceDate) throw new ConflictException('O‘tgan sanaga yangi vazifa yaratilmaydi');
      if (stay.roomId !== room.id || !room.sellable || room.category === 'STAFF_ONLY') throw new ConflictException('Xona va yashashni tekshiring');
      if (input.assignedToId) await staff(tx, input.assignedToId, ['HOUSEKEEPER'], true);
      if (input.type === 'FULL_CLEANING') {
        if (stay.status !== 'CHECKED_OUT' || room.occupancy !== 'VACANT') throw new ConflictException('To‘liq tozalash faqat tasdiqlangan ketishdan keyin');
        const latest = await tx.stay.findFirst({ where: { roomId: room.id, status: { not: 'CANCELLED' } }, orderBy: [{ actualCheckIn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] });
        if (latest?.id !== stay.id || await tx.stay.count({ where: { roomId: room.id, status: 'ACTIVE' } })) throw new ConflictException('Yashash xonaning eng oxirgi yashashi emas');
        if (await tx.cleaningTask.count({ where: { stayId: stay.id, type: 'FULL_CLEANING' } })) throw new ConflictException('To‘liq tozalash allaqachon mavjud. Bekor qilingan bo‘lsa, o‘sha vazifani qayta oching');
        await cancelRoomLights(tx, room.id, serviceDate, 'FULL_CLEANING_PRIORITY', actorId);
        await tx.room.update({ where: { id: room.id }, data: { cleanliness: 'DIRTY', version: { increment: 1 } } });
      } else {
        if (stay.status !== 'ACTIVE' || room.occupancy !== 'OCCUPIED' || stay.plannedCheckOut < end) throw new ConflictException('Yengil tozalash faqat shu sanadan keyin qoladigan mehmonlar uchun');
        if (await tx.cleaningTask.count({ where: { roomId: room.id, type: 'FULL_CLEANING', status: { in: [...unfinished] }, serviceDate: { lte: serviceDate } } })) throw new ConflictException('To‘liq tozalash ustuvor');
      }
      const task = await tx.cleaningTask.create({ data: { ...input, serviceDate, createdById: actorId }, include: taskInclude });
      await cleaningAudit(tx, actorId, 'CLEANING_CREATED', task.id);
      return task;
    });
  }
  async generateDaily(date = hotelDate(), actorId?: string, now = new Date()) {
    const day = serviceDay(date, now);
    if (day.date !== hotelDate(now)) throw new ConflictException('Avtomatik reja faqat bugungi mehmonlar holati uchun yaratiladi');
    return this.db.$transaction(async tx => {
      if (actorId) await staff(tx, actorId, managerRoles, true);
      await tx.$queryRaw`SELECT id FROM "Room" WHERE sellable AND category <> 'STAFF_ONLY' ORDER BY id FOR UPDATE`;
      const rooms = await tx.room.findMany({ where: { sellable: true, category: { not: 'STAFF_ONLY' }, occupancy: 'OCCUPIED' }, include: { stays: { where: { status: 'ACTIVE', actualCheckIn: { lte: now } } } } });
      let created = 0;
      for (const room of rooms) {
        const stay = room.stays[0];
        if (!stay) continue;
        if (stay.plannedCheckOut < day.end) { await cancelRoomLights(tx, room.id, day.serviceDate, 'AWAITING_CHECKOUT', actorId ?? null, true); continue; }
        if (await tx.cleaningTask.count({ where: { roomId: room.id, type: 'FULL_CLEANING', status: { in: [...unfinished] }, serviceDate: { lte: day.serviceDate } } })) {
          await cancelRoomLights(tx, room.id, day.serviceDate, 'FULL_CLEANING_PRIORITY', actorId ?? null); continue;
        }
        const existing = await tx.cleaningTask.findUnique({ where: { stayId_type_serviceDate: { stayId: stay.id, type: 'LIGHT_CLEANING', serviceDate: day.serviceDate } } });
        if (!existing) {
          const task = await tx.cleaningTask.create({ data: { roomId: room.id, stayId: stay.id, serviceDate: day.serviceDate, type: 'LIGHT_CLEANING', createdById: actorId } });
          await cleaningAudit(tx, actorId ?? null, 'CLEANING_CREATED', task.id, { source: 'DAILY_PLAN' }); created++;
          await cleaningNotification(tx, task);
        } else if (existing.status === 'CANCELLED' && existing.cancellationReason === 'AWAITING_CHECKOUT') {
          await tx.cleaningTask.update({ where: { id: existing.id }, data: { status: 'PENDING', startedAt: null, cancellationReason: null, previousCleanliness: null } });
          await cleaningAudit(tx, actorId ?? null, 'CLEANING_REOPENED', existing.id, { source: 'STAY_CONTINUES', previousStartedAt: existing.startedAt?.toISOString() ?? null });
        }
      }
      return { date: day.date, created };
    }, { timeout: 15000 });
  }
  async dailyPlan(date: string | undefined, actorId: string) {
    const user = await staff(this.db, actorId, housekeepingRoles);
    const day = serviceDay(date);
    return this.db.$transaction(async tx => {
      const tasks = await tx.cleaningTask.findMany({ where: { assignedToId: user.role === 'HOUSEKEEPER' ? actorId : undefined, serviceDate: { lte: day.serviceDate },
        OR: [{ serviceDate: day.serviceDate }, { type: 'FULL_CLEANING', status: { in: [...unfinished] } }, { completedAt: { gte: day.start, lt: day.end } }],
      }, include: taskInclude, orderBy: [{ serviceDate: 'asc' }, { room: { number: 'asc' } }] });
      const awaitingCheckout = await tx.stay.findMany({ where: { status: 'ACTIVE', actualCheckIn: { lt: day.end }, plannedCheckOut: { lt: day.end }, room: { occupancy: 'OCCUPIED', sellable: true, category: { not: 'STAFF_ONLY' } } },
        select: { id: true, roomId: true, plannedCheckOut: true, room: { select: { number: true, floor: true, occupancy: true } }, _count: { select: { guests: true } } }, orderBy: { room: { number: 'asc' } } });
      const fullCleaning = tasks.filter(task => task.type === 'FULL_CLEANING' && unfinished.includes(task.status as 'PENDING' | 'IN_PROGRESS'));
      const lightCleaning = tasks.filter(task => task.type === 'LIGHT_CLEANING' && task.serviceDate.getTime() === day.serviceDate.getTime() && task.status !== 'CANCELLED');
      return { date: day.date, asOf: new Date(), historicalOccupancySnapshot: false, fullCleaning, lightCleaning, awaitingCheckout,
        counts: { full: fullCleaning.length, light: lightCleaning.length, awaitingCheckout: awaitingCheckout.length, pending: tasks.filter(task => task.status === 'PENDING').length, inProgress: tasks.filter(task => task.status === 'IN_PROGRESS').length, completed: tasks.filter(task => task.status === 'COMPLETED').length } };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async policy(actorId: string) { await staff(this.db, actorId, housekeepingRoles); return { inspectionEnabled: (await this.db.setting.findUnique({ where: { key: 'inspectionEnabled' } }))?.value === true }; }
  async setPolicy(value: boolean, actorId: string) {
    return this.db.$transaction(async tx => {
      await staff(tx, actorId, ['ADMIN'], true);
      await tx.setting.upsert({ where: { key: 'inspectionEnabled' }, create: { key: 'inspectionEnabled', value }, update: { value } });
      await tx.auditLog.create({ data: { actorId, action: 'INSPECTION_POLICY_UPDATED', entityType: 'Setting', entityId: 'inspectionEnabled', metadata: { inspectionEnabled: value } } });
      return { inspectionEnabled: value };
    });
  }
}
