import { Body, Controller, ForbiddenException, Get, Inject, Post, Query, Req } from '@nestjs/common';
import { ApiExcludeController, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthRequest, Internal, Roles } from './security';
import { JsonBody, ProtectedApi, Queries } from './api-docs';
import { parse, uuid } from './validation';
import { TelegramService, telegramId } from './telegram';
import { BreakfastReportService } from './breakfast';
import { NotificationsService } from './notifications';
import { HousekeepingService } from './housekeeping';
import { CheckoutReportsService } from './checkout-reports';
import { AutomationService } from './automation';
import { StaffReportsService } from './staff-reports';

@ApiTags('Telegram staff linking')
@ProtectedApi()
@Roles('ADMIN')
@Controller('telegram')
export class TelegramController {
  constructor(@Inject(TelegramService) private readonly telegram: TelegramService) {}
  @Get('link-status')
  @Queries('userId')
  status(@Query('userId') id: string, @Req() req: AuthRequest) { return this.telegram.status(uuid(id), req.actor.id); }
  @Post('link-code')
  @JsonBody({ userId: { type: 'string', format: 'uuid' } }, ['userId'])
  code(@Body() body: unknown, @Req() req: AuthRequest) { const data = parse(z.object({ userId: z.uuid() }).strict(), body); return this.telegram.generate(data.userId, req.actor.id); }
  @Post('revoke')
  @JsonBody({ userId: { type: 'string', format: 'uuid' }, enabled: { type: 'boolean' }, confirm: { type: 'boolean', enum: [true] } }, ['userId', 'confirm'])
  revoke(@Body() body: unknown, @Req() req: AuthRequest) { const data = parse(z.object({ userId: z.uuid(), enabled: z.boolean().optional(), confirm: z.literal(true) }).strict(), body); return this.telegram.revoke(data.userId, req.actor.id, data.enabled); }
}
@ApiTags('Breakfast reports')
@ProtectedApi()
@Roles('ADMIN', 'RECEPTIONIST', 'CHEF')
@Controller('breakfast')
export class BreakfastController {
  constructor(@Inject(BreakfastReportService) private readonly breakfast: BreakfastReportService) {}
  @Get('current')
  async current(@Req() req: AuthRequest) { const report = await this.breakfast.calculate(); return req.actor.role === 'CHEF' ? { snapshotAt: report.snapshotAt, guestCount: report.guestCount } : report; }
  @Get('daily')
  @Queries('serviceDate')
  async daily(@Query('serviceDate') date: string | undefined, @Req() req: AuthRequest) { const report = await this.breakfast.daily(date); return report && req.actor.role === 'CHEF' ? { snapshotAt: report.snapshotAt, guestCount: report.guestCount, delayed: report.delayed, scheduledFor: report.scheduledFor } : report; }
  @Roles('ADMIN', 'RECEPTIONIST')
  @Post('generate-daily')
  @JsonBody({ serviceDate: { type: 'string', format: 'date' } })
  generate(@Body() body: unknown) { const data = parse(z.object({ serviceDate: z.iso.date().optional() }).strict(), body); return this.breakfast.generate(data.serviceDate); }
}
@ApiTags('Notification operations')
@ProtectedApi()
@Roles('ADMIN', 'RECEPTIONIST')
@Controller('notifications')
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}
  @Get()
  @Queries('page', 'pageSize', 'status', 'channel')
  list(@Query() query: unknown, @Req() req: AuthRequest) { return this.notifications.list(query, req.actor.id); }
  @Get('status')
  summary(@Req() req: AuthRequest) { return this.notifications.summary(req.actor.id); }
}

// Credential is a separately configured server-to-server secret. No actor/role headers are accepted.
// This controller is excluded from public Swagger and must remain on a private API network.
@Internal()
@ApiExcludeController()
@Controller('internal')
export class WorkerController {
  constructor(@Inject(TelegramService) private readonly telegram: TelegramService,
    @Inject(HousekeepingService) private readonly housekeeping: HousekeepingService,
    @Inject(CheckoutReportsService) private readonly reports: CheckoutReportsService,
    @Inject(BreakfastReportService) private readonly breakfast: BreakfastReportService,
    @Inject(AutomationService) private readonly automation: AutomationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(StaffReportsService) private readonly staffReports: StaffReportsService) {}
  @Post('health')
  health() { return { status: 'ok', service: 'hotel-os-worker-api' }; }
  @Post('telegram')
  async bot(@Body() body: unknown) {
    const data = parse(z.object({ telegramUserId: z.string(), action: z.enum(['menu', 'link', 'logout', 'today', 'overview', 'tasks', 'breakfast', 'start', 'complete', 'rooms', 'report']), type: z.enum(['FULL_CLEANING', 'LIGHT_CLEANING']).optional(), status: z.enum(['COMPLETED']).optional(), code: z.string().max(100).optional(), id: z.uuid().optional(), page: z.number().int().min(1).max(100).default(1) }).strict(), body);
    const id = telegramId(data.telegramUserId);
    if (data.action === 'link') return this.telegram.link(id, data.code ?? '');
    const user = await this.telegram.actor(id);
    if (data.action === 'menu') return { role: user.role };
    if (data.action === 'logout') return this.telegram.logout(id);
    if (data.action === 'breakfast' || (data.action === 'today' && user.role === 'CHEF')) {
      if (user.role !== 'CHEF') throw new ForbiddenException('Nonushta hisoboti faqat oshpaz uchun');
      const report = await this.breakfast.calculate();
      return { role: 'CHEF', report: { snapshotAt: report.snapshotAt, guestCount: report.guestCount } };
    }
    if (user.role !== 'HOUSEKEEPER') throw new ForbiddenException('Tozalash faqat tozalovchi uchun');
    if (data.action === 'overview') { await this.housekeeping.generateDaily(); return { role: 'HOUSEKEEPER', report: await this.staffReports.overview(user.id) }; }
    if (data.action === 'today' || data.action === 'tasks') return { role: 'HOUSEKEEPER', ...await this.housekeeping.list({ page: data.page, pageSize: 5, scope: 'plan', sort: 'room', type: data.type, status: data.status }, user.id) };
    if (data.action === 'start' || data.action === 'complete') {
      const result = await this.housekeeping.execute(uuid(data.id ?? ''), data.action, user.id);
      return { room: result.room.number, status: result.status, replayed: result.replayed };
    }
    const rooms = await this.reports.eligibleRooms(user.id);
    if (data.action === 'rooms') return rooms;
    const stay = rooms.find(room => room.id === data.id);
    if (!stay) throw new ForbiddenException('Bu yashash endi band xonaga tegishli emas');
    await this.reports.create({ roomId: stay.roomId, stayId: stay.id }, user.id, true);
    return { room: stay.room.number, status: 'PENDING' };
  }
  @Post('automation')
  async job(@Body() body: unknown) {
    const data = parse(z.object({ type: z.enum(['BREAKFAST', 'HOUSEKEEPING', 'RECOVER']) }).strict(), body);
    return data.type === 'RECOVER' ? this.automation.recover() : this.automation.run(data.type);
  }
  @Post('outbox/claim')
  claim() { return this.notifications.claim(); }
  @Post('outbox/prepare')
  prepare(@Body() body: unknown) { const data = parse(z.object({ id: z.uuid(), claimToken: z.uuid() }).strict(), body); return this.notifications.prepare(data.id, data.claimToken); }
  @Post('outbox/finish')
  finish(@Body() body: unknown) {
    const data = parse(z.object({ id: z.uuid(), claimToken: z.uuid(), messageId: z.string().regex(/^\d+$/).optional(), error: z.enum(['TELEGRAM_BLOCKED', 'TELEGRAM_RATE_LIMIT', 'TELEGRAM_REJECTED', 'DELIVERY_UNCERTAIN']).optional(), permanent: z.boolean().optional(), retryAfter: z.number().int().min(0).max(86400).optional() }).strict(), body);
    return this.notifications.finish(data.id, data.claimToken, data);
  }
}
