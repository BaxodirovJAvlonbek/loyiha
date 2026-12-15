import { Inject, Injectable } from '@nestjs/common';
import { JobType } from '@prisma/client';
import { Database } from './database';
import { HousekeepingService, serviceDay } from './housekeeping';
import { BreakfastReportService } from './breakfast';
import { enqueue, managerAlert } from './outbox';
import { hotelDate } from './hotel-time';

export const schedules = { BREAKFAST: '0 0 4 * * *', HOUSEKEEPING: '0 0 4 * * *' } as const;
class RecordedJobFailure extends Error {}
export function dueJobs(now: Date) {
  const date = hotelDate(now);
  return (['BREAKFAST', 'HOUSEKEEPING'] as const).filter(() => now >= new Date(`${date}T04:00:00+05:00`));
}
@Injectable()
export class AutomationService {
  constructor(@Inject(Database) private readonly db: Database, @Inject(HousekeepingService) private readonly housekeeping: HousekeepingService, @Inject(BreakfastReportService) private readonly breakfast: BreakfastReportService) {}
  async run(type: JobType, now = new Date(), recovered = false) {
    if (!dueJobs(now).includes(type)) return { skipped: true };
    const date = hotelDate(now);
    const { serviceDate } = serviceDay(date);
    try {
      const result = await this.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`job:${type}:${date}`},0))::text`;
        const previous = await tx.scheduledJobRun.findUnique({ where: { type_serviceDate: { type, serviceDate } } });
        if (previous?.status === 'COMPLETED') return { replayed: true };
        if (previous && previous.attempts >= 5) return { exhausted: true };
        await tx.scheduledJobRun.upsert({ where: { type_serviceDate: { type, serviceDate } }, create: { type, serviceDate, status: 'RUNNING', startedAt: now, attempts: 1 }, update: { status: 'RUNNING', startedAt: now, attempts: { increment: 1 }, lastError: null } });
        // Keep the attempt/lock durable even when report/outbox work fails. Other replicas
        // see the failed attempt before acquiring this date's lock and cannot outrun its cap.
        await tx.$executeRawUnsafe('SAVEPOINT hotelos_job_work');
        try {
        if (type === 'BREAKFAST') {
          await this.breakfast.generate(date, now, tx, recovered);
          const chefs = await tx.user.findMany({ where: { active: true, role: 'CHEF' }, select: { id: true, telegramVersion: true } });
          for (const user of chefs) await enqueue(tx, user, 'BREAKFAST_DAILY', `breakfast:${date}:${user.id}`, { date }, serviceDate);
        } else {
          await this.breakfast.generate(date, now, tx, recovered);
          // The existing generator commits safely on its own; retries reconcile rather than duplicate.
          await this.housekeeping.generateDaily(date, undefined, now);
          const workers = await tx.user.findMany({ where: { active: true, role: 'HOUSEKEEPER' }, select: { id: true, telegramVersion: true } });
          for (const user of workers) await enqueue(tx, user, 'HOUSEKEEPING_DAILY', `housekeeping:${date}:${user.id}`, { date }, serviceDate);
          const unassigned = await tx.cleaningTask.findMany({ where: { assignedToId: null, status: { in: ['PENDING', 'IN_PROGRESS'] }, serviceDate: { lte: serviceDate } }, select: { id: true, serviceDate: true } });
          for (const task of unassigned) await managerAlert(tx, task.id, task.serviceDate);
        }
        await tx.scheduledJobRun.update({ where: { type_serviceDate: { type, serviceDate } }, data: { status: 'COMPLETED', completedAt: now } });
        return { replayed: false };
        } catch {
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT hotelos_job_work');
          await tx.scheduledJobRun.update({ where: { type_serviceDate: { type, serviceDate } }, data: { status: 'FAILED', lastError: 'JOB_PROCESSING_FAILED' } });
          return { failed: true };
        }
      }, { timeout: 30000 });
      if ('failed' in result) throw new RecordedJobFailure();
      return result;
    } catch (error) {
      if (error instanceof RecordedJobFailure) throw new Error('JOB_PROCESSING_FAILED', { cause: error });
      await this.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`job:${type}:${date}`},0))::text`;
        const current = await tx.scheduledJobRun.findUnique({ where: { type_serviceDate: { type, serviceDate } } });
        if (current?.status === 'COMPLETED') return;
        await tx.scheduledJobRun.upsert({ where: { type_serviceDate: { type, serviceDate } }, create: { type, serviceDate, status: 'FAILED', startedAt: now, attempts: 1, lastError: 'JOB_PROCESSING_FAILED' }, update: { status: 'FAILED', attempts: { increment: 1 }, lastError: 'JOB_PROCESSING_FAILED' } });
      });
      throw new Error('JOB_PROCESSING_FAILED', { cause: error });
    }
  }
  async recover(now = new Date()) { for (const type of dueJobs(now)) await this.run(type, now, true); return { recoveredDate: hotelDate(now) }; }
}
