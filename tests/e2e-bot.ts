import { createBot } from '../apps/bot/src/bot';
import { internalClient } from '../apps/bot/src/client';

// Only loaded by the disposable browser harness. Production uses real grammY transport.
export function browserTestBot(secret: string) {
  const bot = createBot('99999:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijk', internalClient('http://127.0.0.1:3201', secret), { botInfo: {
    id: 99999, is_bot: true, first_name: 'HotelOS Test', username: 'hotelos_test_bot', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false,
    can_connect_to_business: false, has_main_web_app: false, has_topics_enabled: false, allows_users_to_create_topics: false, can_manage_bots: false, supports_join_request_queries: false,
  } });
  let sent: { text?: string; reply_markup?: unknown }[] = [];
  // Telegram's external transport is mocked; bot middleware and HotelOS HTTP services run unchanged.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  bot.api.config.use(async (_previous, method, payload) => { if (method === 'sendMessage') sent.push(payload as typeof sent[number]); return { ok: true, result: method === 'sendMessage' ? { message_id: sent.length, date: 1, chat: { id: 501, type: 'private' }, text: '' } : true } as any; });
  let pending = false;
  return async (update: Parameters<typeof bot.handleUpdate>[0]) => {
    if (pending) throw new Error('Only one browser fixture update at a time');
    pending = true; sent = [];
    try { await bot.handleUpdate(update); return sent; } finally { pending = false; }
  };
}
