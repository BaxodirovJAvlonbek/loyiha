import { Bot, Context, InlineKeyboard, type BotConfig } from 'grammy';
import { z } from 'zod';
import { housekeeperMessage, telegramChunks, type StaffReport } from '@hotel-os/shared';
import { type InternalCall, ServiceError } from './client';

type Menu = { role: 'HOUSEKEEPER' | 'CHEF' };
type Task = { id: string; type: 'FULL_CLEANING' | 'LIGHT_CLEANING'; status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'; serviceDate: string; notes: string | null; blocker?: string | null; room: { number: number; floor: number } };
type Tasks = { role: 'HOUSEKEEPER'; items: Task[]; total: number; page: number; pageSize: number };
type Breakfast = { role: 'CHEF'; report: { snapshotAt: string; guestCount: number; roomCounts?: { room: number; guests: number }[] } };
const onboarding = 'HotelOS botiga xush kelibsiz!\nBotdan foydalanish uchun administrator bergan bir martalik ulanish kodini kiriting. Kod 10 daqiqa amal qiladi.';
const names = { PENDING: 'Kutilmoqda', IN_PROGRESS: 'Bajarilmoqda', COMPLETED: 'Tugallangan', CANCELLED: 'Bekor qilingan' };
const date = (at: string) => new Intl.DateTimeFormat('uz-Latn-UZ', { timeZone: 'Asia/Tashkent', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at));
function menu(role: Menu['role']) {
  return role === 'CHEF' ? new InlineKeyboard().text('🍳 Bugungi nonushta', 'breakfast').row().text('🔄 Mehmonlar sonini yangilash', 'today:1').row().text('ℹ️ Yordam', 'help') : new InlineKeyboard().text('📊 Bugungi hisobot', 'overview').row().text('🔴 To‘liq tozalash', 'full:1').text('🟡 Yengil tozalash', 'light:1').row().text('🟢 Tozalangan xonalar', 'done:1').row().text('🚪 Mehmon ketganini bildirish', 'rooms').row().text('🔄 Yangilash', 'overview').text('ℹ️ Yordam', 'help');
}
export function createBot(token: string, call: InternalCall, config?: BotConfig<Context>) {
  if (!/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(token)) throw new Error('Telegram token configuration is invalid');
  // Telegram holds an empty long poll for 30 seconds. The HTTP deadline must
  // leave time for that response and network latency; equal deadlines race.
  const bot = new Bot(token, { client: { timeoutSeconds: 65 }, ...config });
  const request = <T>(ctx: Context, action: string, extra: Record<string, unknown> = {}) => call<T>('telegram', { telegramUserId: String(ctx.from!.id), action, ...extra });
  bot.use(async (ctx, next) => {
    if (!ctx.from || ctx.from.is_bot || ctx.chat?.type !== 'private' || ctx.chat.id !== ctx.from.id) {
      if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: 'Faqat shaxsiy chatda foydalaning' }).catch(() => {});
      return;
    }
    try { await next(); }
    catch (error) {
      if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: 'Amal bajarilmadi. Yangilang' }).catch(() => {});
      await ctx.reply(error instanceof ServiceError ? error.message : 'Xizmat vaqtincha mavjud emas. Keyinroq yangilang').catch(() => {});
    }
  });
  const showMenu = async (ctx: Context) => {
    try {
      const user = await request<Menu>(ctx, 'menu');
      await ctx.reply(user.role === 'CHEF' ? 'Oshpaz menyusi\n/today yoki /breakfast — joriy hisob\n/logout — faqat Telegram ulanishini bekor qilish' : 'Tozalovchi menyusi\n/today — biriktirilgan vazifalar\n/logout — faqat Telegram ulanishini bekor qilish', { reply_markup: menu(user.role) });
    } catch (error) { if (error instanceof ServiceError && error.status === 401) await ctx.reply(onboarding); else throw error; }
  };
  const today = async (ctx: Context, page = 1, breakfast = false, filter = 'today') => {
    const result = await request<Tasks | Breakfast>(ctx, breakfast ? 'breakfast' : filter === 'today' ? 'today' : 'tasks', { page, ...(filter === 'full' ? { type: 'FULL_CLEANING' } : filter === 'light' ? { type: 'LIGHT_CLEANING' } : filter === 'done' ? { status: 'COMPLETED' } : {}) });
    if (result.role === 'CHEF') {
      await ctx.reply(`🍳 Assalomu alaykum!\n📅 Sana: ${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date(result.report.snapshotAt))}\n👥 Mehmonlar soni: ${result.report.guestCount}\n🍽 Nonushta ${result.report.guestCount} kishiga tayyorlanishi kerak.\nHisoblangan: ${date(result.report.snapshotAt)}\nRo‘yxat maʼlumotlari asosida; bu 04:00 dagi saqlangan hisobotni almashtirmaydi.`, { reply_markup: menu('CHEF') });
      return;
    }
    if (!result.items.length) await ctx.reply('Sizga bu kun uchun vazifa biriktirilmagan. Qabulxonaga murojaat qiling.', { reply_markup: menu('HOUSEKEEPER') });
    for (const task of result.items) {
      const keyboard = new InlineKeyboard();
      if (!task.blocker && task.status === 'PENDING') keyboard.text('▶️ Ishni boshlash', `start:${task.id}`);
      if (!task.blocker && task.status === 'IN_PROGRESS') keyboard.text('✅ Tozalash tugallandi', `complete:${task.id}`);
      keyboard.row().text('🔄 Yangilash', `${filter}:${page}`);
      await ctx.reply(`${task.room.number}-xona · ${task.room.floor}-qavat\n${task.type === 'FULL_CLEANING' ? 'To‘liq tozalash' : 'Yengil tozalash'} · ${names[task.status]}\nSana: ${new Intl.DateTimeFormat('uz-Latn-UZ', { timeZone: 'Asia/Tashkent', dateStyle: 'medium' }).format(new Date(task.serviceDate))}${task.blocker ? `\n⛔ ${task.blocker}` : ''}${task.status === 'COMPLETED' ? '\n✅ Tozalandi' : ''}`, { reply_markup: keyboard });
    }
    if (result.total > result.pageSize) {
      const keyboard = new InlineKeyboard();
      if (page > 1) keyboard.text('Oldingi', `${filter}:${page - 1}`);
      if (page * result.pageSize < result.total) keyboard.text('Keyingi', `${filter}:${page + 1}`);
      await ctx.reply(`${page} / ${Math.ceil(result.total / result.pageSize)} · ${result.total} vazifa`, { reply_markup: keyboard });
    }
  };
  bot.command(['start', 'help'], showMenu);
  bot.command('today', ctx => today(ctx));
  bot.command('breakfast', ctx => today(ctx, 1, true));
  bot.command('logout', async ctx => { await request(ctx, 'logout'); await ctx.reply('Telegram ulanishi bekor qilindi. Web login va parolingiz o‘zgarmadi. Qayta ulanish uchun yangi kod oling.'); });
  bot.on('callback_query:data', async ctx => {
    const data = ctx.callbackQuery.data;
    if (/^(today|full|light|done):[1-9]\d{0,2}$/.test(data)) { await ctx.answerCallbackQuery(); await today(ctx, Number(data.split(':')[1]), false, data.split(':')[0]); return; }
    if (data === 'help') { await ctx.answerCallbackQuery(); await showMenu(ctx); return; }
    if (data === 'overview') { const result = await request<{ report: StaffReport }>(ctx, 'overview'); await ctx.answerCallbackQuery(); for (const chunk of telegramChunks(housekeeperMessage(result.report))) await ctx.reply(chunk, { reply_markup: menu('HOUSEKEEPER') }); return; }
    if (data === 'breakfast') { await ctx.answerCallbackQuery(); await today(ctx, 1, true); return; }
    if (data === 'rooms') {
      const rooms = await request<{ id: string; blocker?: string | null; room: { number: number; floor: number } }[]>(ctx, 'rooms');
      const keyboard = new InlineKeyboard();
      for (const room of rooms) keyboard.text(`${room.room.number}-xona`, `report:${room.id}`).row();
      await ctx.answerCallbackQuery(); await ctx.reply('Mehmon ketgan deb taxmin qilgan xonani tanlang. Xona qabulxona tasdiqlamaguncha band qoladi.', { reply_markup: keyboard }); return;
    }
    const [action, id, extra] = data.split(':');
    if (!extra && ['start', 'complete', 'report'].includes(action ?? '') && z.uuid().safeParse(id).success) {
      const result = await request<{ room: number; status: string }>(ctx, action!, { id });
      await ctx.answerCallbackQuery();
      await ctx.reply(action === 'report' ? `Xabar qabul qilindi.\nXona: ${result.room}\nQabulxona tekshirishi va tasdiqlashi kerak. Hozircha xona band hisoblanadi.` : `${result.room}-xona · ${names[result.status as keyof typeof names] ?? 'Holat yangilandi'}`, { reply_markup: menu('HOUSEKEEPER') }); return;
    }
    await ctx.answerCallbackQuery({ text: 'Tugma yaroqsiz. /today orqali yangilang' });
  });
  bot.on('message:text', async ctx => {
    try { await request<Menu>(ctx, 'menu'); await showMenu(ctx); }
    catch (error) {
      if (!(error instanceof ServiceError) || error.status !== 401) throw error;
      const user = await request<Menu>(ctx, 'link', { code: ctx.message.text.trim() });
      await ctx.reply('Telegram hisobi ulandi.', { reply_markup: menu(user.role) });
    }
  });
  bot.catch(() => { console.error('Telegram update failed; no sensitive payload was logged.'); });
  return bot;
}
