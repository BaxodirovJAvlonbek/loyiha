import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Database } from './database';
import { staff, managerRoles } from './staff-access';
import { pageSchema, parse } from './validation';
import { z } from 'zod';
import { HousekeepingService } from './housekeeping';
import { BreakfastReportService } from './breakfast';
import { hotelDate } from './hotel-time';
import { StaffReportsService } from './staff-reports';
import { housekeeperMessage } from '@hotel-os/shared';

const querySchema = pageSchema.extend({ status: z.enum(['PENDING', 'SENDING', 'SENT', 'FAILED']).optional(), channel: z.enum(['TELEGRAM', 'IN_APP']).optional() });
export const breakfastMessage = (report: { snapshotAt: Date; guestCount: number; roomCounts: unknown; delayed?: boolean }, official = false) => {
  const time = new Intl.DateTimeFormat('uz-Latn-UZ', { timeZone: 'Asia/Tashkent', dateStyle: 'medium', timeStyle: 'short' }).format(report.snapshotAt);
  return `🍳 Assalomu alaykum!\n📅 Sana: ${hotelDate(report.snapshotAt)}\n👥 Bugun mehmonxonada jami ${report.guestCount} nafar mehmon mavjud.\n🍽 Nonushta ${report.guestCount} kishiga tayyorlanishi kerak.\nHisoblangan: ${time}\n${official ? `Reja: 04:00 Asia/Tashkent${report.delayed ? ' · kechiktirilgan' : ''}\n` : ''}Ro‘yxat maʼlumotlari asosida; haqiqiy bino bandligi tekshiruvi emas.`;
};

@Injectable()
export class NotificationsService {
  constructor(@Inject(Database) private readonly db: Database, @Inject(HousekeepingService) private readonly housekeeping: HousekeepingService, @Inject(BreakfastReportService) private readonly breakfast: BreakfastReportService, @Inject(StaffReportsService) private readonly staffReports: StaffReportsService) {}
  async list(query: unknown, actorId: string) {
    await staff(this.db, actorId, managerRoles);
    const input = parse(querySchema, query);
    const where = { status: input.status, channel: input.channel };
    return this.db.$transaction(async tx => ({ items: await tx.notification.findMany({ where, select: {
      id: true, userId: true, type: true, channel: true, status: true, attempts: true, lastError: true, createdAt: true, sentAt: true, resolvedAt: true,
      user: { select: { username: true } },
    }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: input.pageSize, skip: (input.page - 1) * input.pageSize }), total: await tx.notification.count({ where }), page: input.page, pageSize: input.pageSize }), { isolationLevel: 'RepeatableRead' });
  }
  async summary(actorId: string) {
    await staff(this.db, actorId, managerRoles);
    return this.db.$transaction(async tx => ({
      pendingTelegram: await tx.notification.count({ where: { channel: 'TELEGRAM', status: { in: ['PENDING', 'SENDING'] } } }),
      failedTelegram: await tx.notification.count({ where: { channel: 'TELEGRAM', status: 'FAILED' } }),
      unassignedCleaning: await tx.cleaningTask.count({ where: { status: { in: ['PENDING', 'IN_PROGRESS'] }, assignedToId: null } }),
      lastSuccessfulNotification: await tx.notification.findFirst({ where: { channel: 'TELEGRAM', status: 'SENT' }, orderBy: { sentAt: 'desc' }, select: { sentAt: true, type: true } }),
      lastBreakfast: await tx.breakfastReportSnapshot.findFirst({ orderBy: { serviceDate: 'desc' }, select: { serviceDate: true, snapshotAt: true, delayed: true, guestCount: true } }),
      jobs: await tx.scheduledJobRun.findMany({ orderBy: { serviceDate: 'desc' }, take: 10 }),
      schedule: { breakfast: '04:00', housekeeping: '04:00', timezone: 'Asia/Tashkent' },
    }), { isolationLevel: 'RepeatableRead' });
  }
  async claim(now = new Date()) {
    return this.db.$transaction(async tx => {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Notification" WHERE channel = 'TELEGRAM' AND attempts < 5 AND
        ((status = 'PENDING' AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= ${now})) OR (status = 'SENDING' AND "claimedAt" < ${new Date(now.getTime() - 120000)}))
        ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED`;
      const result = [];
      for (const row of rows) {
        const claimToken = randomUUID();
        await tx.notification.update({ where: { id: row.id }, data: { status: 'SENDING', claimedAt: now, claimToken, attempts: { increment: 1 } } });
        result.push({ id: row.id, claimToken });
      }
      // A worker dying on its final attempt must not leave a record SENDING forever.
      await tx.notification.updateMany({ where: { channel: 'TELEGRAM', status: 'SENDING', attempts: { gte: 5 }, claimedAt: { lt: new Date(now.getTime() - 120000) } }, data: { status: 'FAILED', lastError: 'DELIVERY_UNCERTAIN' } });
      return result;
    });
  }
  async prepare(id: string, token: string) {
    const notification = await this.db.notification.findFirst({ where: { id, claimToken: token, status: 'SENDING' }, include: { user: true } });
    if (!notification) return null;
    const user = notification.user;
    const allowedRole = notification.type === 'BREAKFAST_DAILY' ? user.role === 'CHEF' : user.role === 'HOUSEKEEPER';
    if (!user.active || !user.telegramEnabled || !user.telegramUserId || user.telegramVersion !== notification.recipientVersion || !allowedRole) {
      await this.finish(id, token, { error: 'LINK_OR_ROLE_REVOKED', permanent: true }); return null;
    }
    const payload = parse(z.object({ taskId: z.uuid().optional(), date: z.iso.date().optional() }), notification.payload);
    if (['BREAKFAST_DAILY', 'HOUSEKEEPING_DAILY'].includes(notification.type) && payload.date !== hotelDate()) {
      await this.finish(id, token, { error: 'STALE_DAILY_PLAN', permanent: true }); return null;
    }
    let text: string;
    let reply_markup: { inline_keyboard: { text: string; callback_data: string }[][] } | undefined;
    if (notification.type === 'BREAKFAST_DAILY' && payload.date) {
      const report = await this.breakfast.daily(payload.date);
      if (!report) { await this.finish(id, token, { error: 'REPORT_NOT_FOUND', permanent: true }); return null; }
      text = breakfastMessage(report, true);
    } else if (notification.type === 'HOUSEKEEPING_DAILY' && payload.date) {
      if (payload.date !== hotelDate()) { await this.finish(id, token, { error: 'STALE_DAILY_PLAN', permanent: true }); return null; }
      const report = await this.breakfast.daily(payload.date);
      if (!report) { await this.finish(id, token, { error: 'REPORT_NOT_FOUND', permanent: true }); return null; }
      text = housekeeperMessage(await this.staffReports.overview(user.id, report), true);
    } else if (payload.taskId) {
      const task = await this.db.cleaningTask.findFirst({ where: { id: payload.taskId, assignedToId: user.id, status: { in: ['PENDING', 'IN_PROGRESS'] } }, select: { id: true, status: true, room: { select: { number: true } }, type: true } });
      if (!task) { await this.finish(id, token, { error: 'TASK_NO_LONGER_ASSIGNED', permanent: true }); return null; }
      text = `🔔 Yangi tozalash vazifasi!\n🏨 Xona: ${task.room.number}\n🧹 ${task.type === 'FULL_CLEANING' ? 'To‘liq tozalash\nMehmonning ketishi tasdiqlandi. Xonani yangi mehmon uchun tayyorlang.' : 'Yengil tozalash'}\n/today — ko‘rish va bajarish`;
      reply_markup = { inline_keyboard: [[{ text: task.status === 'PENDING' ? '▶️ Ishni boshlash' : '✅ Tozalash tugallandi', callback_data: `${task.status === 'PENDING' ? 'start' : 'complete'}:${task.id}` }]] };
    } else { await this.finish(id, token, { error: 'UNSUPPORTED_NOTIFICATION', permanent: true }); return null; }
    return { telegramUserId: user.telegramUserId.toString(), text, ...(reply_markup ? { reply_markup } : {}) };
  }
  async finish(id: string, token: string, result: { messageId?: string; error?: string; permanent?: boolean; retryAfter?: number }, now = new Date()) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Notification" WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.notification.findFirst({ where: { id, claimToken: token, status: 'SENDING' } });
      if (!row) return { accepted: false };
      const success = Boolean(result.messageId);
      const failed = result.permanent || row.attempts >= 5;
      const delay = Math.max(Math.min(result.retryAfter ?? 0, 86400) * 1000, 1000 * 2 ** row.attempts);
      await tx.notification.update({ where: { id }, data: {
        status: success ? 'SENT' : failed ? 'FAILED' : 'PENDING', sentAt: success ? now : null,
        externalMessageId: result.messageId, lastError: success ? null : result.error ?? 'DELIVERY_UNCERTAIN',
        nextAttemptAt: success || failed ? null : new Date(now.getTime() + delay), claimToken: null,
      } });
      return { accepted: true };
    });
  }
}
