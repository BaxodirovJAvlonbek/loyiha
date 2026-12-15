import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BreakfastReportService } from './breakfast';
import { HousekeepingService, serviceDay } from './housekeeping';
import { hotelDate } from './hotel-time';

const roomsSchema = z.array(z.object({ room: z.number(), guests: z.number(), floor: z.number().optional(), plannedCheckOut: z.string().optional() }));
export type StaffReport = Awaited<ReturnType<StaffReportsService['overview']>>;
@Injectable()
export class StaffReportsService {
  constructor(@Inject(BreakfastReportService) private readonly breakfast: BreakfastReportService, @Inject(HousekeepingService) private readonly housekeeping: HousekeepingService) {}
  async overview(actorId: string, frozen?: { snapshotAt: Date; guestCount: number; roomCounts: unknown; delayed: boolean }, now = new Date()) {
    // The shared frozen snapshot is never rewritten by a refresh. Tasks remain live and
    // assignment-scoped so an obsolete report can never authorize a stale mutation.
    const current = frozen ?? await this.breakfast.calculate(now, undefined, true);
    const rooms = roomsSchema.parse(current.roomCounts);
    const day = serviceDay(hotelDate(now));
    const tasks = await this.housekeeping.list({ scope: 'plan', pageSize: 100, sort: 'room' }, actorId);
    const unfinished = tasks.items.filter(task => ['PENDING', 'IN_PROGRESS'].includes(task.status));
    return { date: hotelDate(current.snapshotAt), snapshotAt: current.snapshotAt, delayed: frozen?.delayed ?? false,
      guestCount: current.guestCount, occupiedRooms: rooms.length, rooms,
      plannedFull: rooms.filter(room => room.plannedCheckOut && new Date(room.plannedCheckOut) < day.end),
      continuing: rooms.filter(room => room.plannedCheckOut && new Date(room.plannedCheckOut) >= day.end),
      fullCleaning: unfinished.filter(task => task.type === 'FULL_CLEANING' && !task.blocker && ['DIRTY', 'CLEANING'].includes(task.room.cleanliness)),
      lightCleaning: unfinished.filter(task => task.type === 'LIGHT_CLEANING' && !task.blocker),
      blocked: unfinished.filter(task => task.blocker),
      historicalDetailsAvailable: rooms.every(room => room.plannedCheckOut), tasksAsOf: now,
    };
  }
}
