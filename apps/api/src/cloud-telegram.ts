import { Body, Controller, ForbiddenException, Inject, Injectable, Post, SetMetadata } from '@nestjs/common';
import { Bot, Context, InlineKeyboard } from 'grammy';
import type { Update } from 'grammy/types';
import { z } from 'zod';
import { Database } from './database';
import { TelegramService } from './telegram';
import { HousekeepingService } from './housekeeping';
import { CheckoutReportsService } from './checkout-reports';
import { BreakfastReportService } from './breakfast';
import { DashboardController } from './dashboard';
import { hotelDay } from './hotel-time';
import { cloudTelegramConfig } from './cloud-telegram-security';
import { CloudTelegramLedger } from './cloud-telegram-ledger';

type StaffRole = 'ADMIN' | 'RECEPTIONIST' | 'HOUSEKEEPER' | 'CHEF';
const roleNames = { ADMIN: 'Administrator', RECEPTIONIST: 'Qabulxona', HOUSEKEEPER: 'Tozalovchi', CHEF: 'Oshpaz' };
const onboarding = 'Botga kirish ruxsati yo‘q. Administrator Xodimlar bo‘limida Telegram ruxsatini yoqib, bir martalik ulanish kodini bersin. Kod 10 daqiqa amal qiladi. Vazifani faqat administrator belgilaydi.';
function menu(role: StaffRole) {
  const keyboard = new InlineKeyboard();
  if (role === 'ADMIN' || role === 'RECEPTIONIST') keyboard.text('📊 Kunlik holat', 'summary').row().text('🏨 Xonalar', 'rooms').text('🚪 Bugun ketuvchilar', 'departures').row().text('🧹 Vazifalar holati', 'taskstatus');
  else if (role === 'CHEF') keyboard.text('🍳 Nonushta hisobi', 'breakfast');
  else keyboard.text('🧹 Biriktirilgan vazifalar', 'tasks:1').row().text('🚪 Ketganini bildirish', 'departurerooms');
  return keyboard.row().text('🔄 Yangilash', 'menu');
}

@Injectable()
export class CloudTelegramService {
  private bot?: Bot;
  private initializing?: Promise<void>;
  constructor(@Inject(Database) private readonly db: Database,
    @Inject(TelegramService) private readonly links: TelegramService,
    @Inject(HousekeepingService) private readonly housekeeping: HousekeepingService,
    @Inject(CheckoutReportsService) private readonly reports: CheckoutReportsService,
    @Inject(BreakfastReportService) private readonly breakfast: BreakfastReportService,
    @Inject(CloudTelegramLedger) private readonly ledger: CloudTelegramLedger) {}

  private async getBot() {
    const config = cloudTelegramConfig();
    if (!this.bot) {
      const bot = new Bot(config.token, { client: { timeoutSeconds: 12 } });
      bot.use(async (ctx, next) => {
        if (!ctx.from || ctx.from.is_bot || ctx.chat?.type !== 'private' || ctx.chat.id !== ctx.from.id) return;
        try { await next(); }
        catch (error) {
          // All business exceptions are sanitized; Telegram errors may embed token URLs.
          const status = error && typeof error === 'object' && 'getStatus' in error && typeof error.getStatus === 'function' ? error.getStatus() : 0;
          if (status === 401 || status === 403) await ctx.reply(onboarding);
          else if (status === 409) await ctx.reply('Xona yoki vazifa holati o‘zgargan. Qabulxonadan tekshirishni so‘rang va ro‘yxatni yangilang.');
          else throw error;
        }
      });
      bot.on('message:text', ctx => this.text(ctx));
      bot.on('callback_query:data', async ctx => {
        await ctx.answerCallbackQuery();
        await this.action(ctx, ctx.callbackQuery.data);
      });
      this.bot = bot;
    }
    if (!this.initializing) this.initializing = this.bot.init().then(() => {
      if (String(this.bot!.botInfo.id) !== config.botId || !/demo/i.test(this.bot!.botInfo.username ?? '')) throw Error('Unexpected DEMO bot');
    }).catch(() => { this.initializing = undefined; throw Error('DEMO bot initialization unavailable'); });
    await this.initializing;
    return this.bot;
  }

  async update(body: unknown) {
    const value = z.object({ update_id: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }).passthrough().parse(body);
    const config = cloudTelegramConfig();
    // Initialize before claiming: cold-start/network failure remains retryable by Telegram.
    const bot = await this.getBot();
    const receipt = await this.ledger.claim(config.botId, value.update_id);
    if (!receipt) return { ok: true };
    try {
      await bot.handleUpdate(value as unknown as Update);
      await this.ledger.finish(receipt, 'DONE');
    } catch {
      // Business transactions may already have committed. Never blindly replay a mutation.
      await this.ledger.finish(receipt, 'UNCERTAIN');
      console.warn('Cloud DEMO Telegram update delivery uncertain; no payload or credential logged.');
    }
    return { ok: true };
  }

  private async actor(ctx: Context) { return this.links.actor(BigInt(ctx.from!.id)); }
  private async showMenu(ctx: Context) {
    const actor = await this.actor(ctx);
    const role = actor.role as StaffRole;
    await ctx.reply(`${roleNames[role]} menyusi · Cloud DEMO\n/today — yangilash\n/logout — faqat Telegram ulanishini bekor qilish\nAvtomatik 04:00/08:00 yuborish yoqilmagan.`, { reply_markup: menu(role) });
  }
  private async text(ctx: Context) {
    const text = ctx.message?.text?.trim() ?? '';
    if (text === '/start' || text === '/help') return this.showMenu(ctx);
    if (text === '/logout') {
      await this.actor(ctx);
      await this.links.logout(BigInt(ctx.from!.id));
      await ctx.reply('Telegram ulanishi bekor qilindi. Web login va parolingiz o‘zgarmadi.'); return;
    }
    if (/^[a-f0-9]{40}$/.test(text)) {
      await this.links.link(BigInt(ctx.from!.id), text);
      await ctx.reply('Telegram hisobi administrator bergan vazifaga ulandi.');
      return this.showMenu(ctx);
    }
    if (text === '/today' || text === '/breakfast') {
      const actor = await this.actor(ctx);
      return this.action(ctx, actor.role === 'CHEF' ? 'breakfast' : actor.role === 'HOUSEKEEPER' ? 'tasks:1' : 'summary');
    }
    try { await this.actor(ctx); return this.showMenu(ctx); }
    catch { await this.links.link(BigInt(ctx.from!.id), text.slice(0, 100)); }
  }
  private async action(ctx: Context, action: string) {
    const actor = await this.actor(ctx);
    const role = actor.role as StaffRole;
    if (action === 'menu' || action === 'cancel') return this.showMenu(ctx);
    if (role === 'CHEF' && action === 'breakfast') {
      const report = await this.breakfast.calculate();
      await ctx.reply(`🍳 Joriy ro‘yxat bo‘yicha mehmonlar: ${report.guestCount}\nNonushta ${report.guestCount} kishiga.\nBu xonalar soni emas, ro‘yxatdagi mehmonlar hisobi.\nHisoblangan: ${report.snapshotAt.toISOString()}\n04:00 avtomatik hisobot emas.`, { reply_markup: menu(role) }); return;
    }
    if (role === 'ADMIN' || role === 'RECEPTIONIST') return this.manager(ctx, actor.id, role, action);
    if (role !== 'HOUSEKEEPER') throw new ForbiddenException();
    if (/^tasks:[1-9]\d{0,2}$/.test(action)) {
      const page = Number(action.split(':')[1]);
      const result = await this.housekeeping.list({ scope: 'plan', page, pageSize: 5, sort: 'room' }, actor.id);
      if (!result.items.length) await ctx.reply('Biriktirilgan vazifa yo‘q. Qabulxonaga murojaat qiling.', { reply_markup: menu(role) });
      for (const task of result.items) {
        const keys = new InlineKeyboard();
        if (!task.blocker && task.status === 'PENDING') keys.text('▶️ Boshlash', `ask:start:${task.id}`);
        if (!task.blocker && task.status === 'IN_PROGRESS') keys.text('✅ Tugatish', `ask:complete:${task.id}`);
        await ctx.reply(`${task.room.number}-xona · ${task.type === 'FULL_CLEANING' ? 'To‘liq tozalash' : 'Kunlik yengil tozalash'}\nHolat: ${task.status}${task.blocker ? '\n⛔ ' + task.blocker : ''}`, { reply_markup: keys.row().text('🔄 Ro‘yxat', `tasks:${page}`) });
      }
      const keys = new InlineKeyboard();
      if (page > 1) keys.text('Oldingi', `tasks:${page - 1}`);
      if (page * 5 < result.total) keys.text('Keyingi', `tasks:${page + 1}`);
      await ctx.reply(`${result.total} vazifa · ${page}-sahifa`, { reply_markup: keys.row().text('Menyu', 'menu') }); return;
    }
    if (action === 'departurerooms') {
      const rooms = await this.reports.eligibleRooms(actor.id);
      const keys = new InlineKeyboard();
      for (const room of rooms.slice(0, 22)) keys.text(`${room.room.number}-xona`, `ask:report:${room.id}`).row();
      await ctx.reply('Ketish taxmini: faqat qabulxona yoki administrator tasdiqlaydi. Xona avtomatik bo‘shatilmaydi.', { reply_markup: keys.text('Menyu', 'menu') }); return;
    }
    const match = /^(ask|yes):(start|complete|report):([a-f0-9-]{36})$/.exec(action);
    if (!match || !z.uuid().safeParse(match[3]).success) throw new ForbiddenException();
    const operation = match[2] as 'start' | 'complete' | 'report'; const id = match[3]!;
    if (match[1] === 'ask') {
      // Validate ownership before displaying confirmation; validate again on execution.
      if (operation === 'report') {
        if (!(await this.reports.eligibleRooms(actor.id)).some(room => room.id === id)) throw new ForbiddenException();
      } else await this.housekeeping.detail(id, actor.id);
      await ctx.reply('Amalni tasdiqlaysizmi? Ketish xabari mehmonni avtomatik chiqarmaydi.', { reply_markup: new InlineKeyboard().text('Ha, tasdiqlash', `yes:${operation}:${id}`).text('Bekor qilish', 'cancel') }); return;
    }
    if (operation === 'report') {
      const room = (await this.reports.eligibleRooms(actor.id)).find(room => room.id === id);
      if (!room) throw new ForbiddenException();
      await this.reports.create({ roomId: room.roomId, stayId: room.id }, actor.id, true);
      await ctx.reply(`${room.room.number}-xona: xabar qabul qilindi. Qabulxona tasdiqlaguncha xona band qoladi.`, { reply_markup: menu(role) });
    } else {
      const result = await this.housekeeping.execute(id, operation, actor.id);
      await ctx.reply(`${result.room.number}-xona: ${operation === 'start' ? 'tozalash boshlandi' : 'tozalash tugallandi'}.`, { reply_markup: menu(role) });
    }
  }
  private async manager(ctx: Context, actorId: string, role: 'ADMIN' | 'RECEPTIONIST', action: string) {
    if (action === 'summary') {
      const summary = await new DashboardController(this.db).summary();
      await ctx.reply(`📊 ${summary.date} · Cloud DEMO\nBand xonalar: ${summary.occupiedRooms}\nBo‘sh: ${summary.vacantRooms}\nTayyor: ${summary.readyRooms}\nIflos: ${summary.dirtyRooms}\nRo‘yxatdagi mehmonlar: ${summary.currentGuests}\nBugun ketuvchilar: ${summary.expectedCheckouts}${role === 'ADMIN' ? '\nQarzdorlik: ' + summary.outstandingBalance + ' so‘m' : ''}`, { reply_markup: menu(role) }); return;
    }
    if (action === 'rooms') {
      const rooms = await this.db.room.findMany({ where: { sellable: true }, select: { number: true, occupancy: true, cleanliness: true }, orderBy: { number: 'asc' } });
      await ctx.reply(rooms.map(room => `${room.number}: ${room.occupancy} · ${room.cleanliness}`).join('\n'), { reply_markup: menu(role) }); return;
    }
    if (action === 'departures') {
      const day = hotelDay(new Date());
      const stays = await this.db.stay.findMany({ where: { status: 'ACTIVE', plannedCheckOut: { gte: day.start, lt: day.end }, room: { sellable: true } }, select: { room: { select: { number: true } }, _count: { select: { guests: true } } }, take: 100 });
      await ctx.reply(stays.length ? stays.map(stay => `${stay.room.number}-xona · ${stay._count.guests} mehmon`).join('\n') : 'Bugun rejalashtirilgan ketish yo‘q.', { reply_markup: menu(role) }); return;
    }
    if (action === 'taskstatus') {
      const tasks = await this.housekeeping.list({ scope: 'plan', pageSize: 100, sort: 'room' }, actorId);
      await ctx.reply(`🧹 Jami: ${tasks.total}\nKutilmoqda: ${tasks.counts.pending}\nBajarilmoqda: ${tasks.counts.inProgress}\nTugallangan: ${tasks.counts.completed}`, { reply_markup: menu(role) }); return;
    }
    throw new ForbiddenException();
  }
}

@SetMetadata('cloudTelegramWebhook', true)
@Controller('cloud-demo/telegram')
export class CloudTelegramController {
  constructor(@Inject(CloudTelegramService) private readonly service: CloudTelegramService) {}
  @Post('webhook') update(@Body() body: unknown) { return this.service.update(body); }
}
