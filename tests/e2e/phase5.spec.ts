import { mkdir, readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('admin linking UI and real bot handlers share housekeeping/report/breakfast state', async ({ page }) => {
  test.setTimeout(120000);
  const credentials = JSON.parse(await readFile('.test-db/e2e-auth.json', 'utf8')) as { username: string; password: string; shutdownKey: string };
  const fixtureResponse = await fetch('http://127.0.0.1:3201/__test_phase5_setup', { method: 'POST', headers: { 'x-test-shutdown': credentials.shutdownKey } });
  expect(fixtureResponse.ok).toBe(true); const fixture = await fixtureResponse.json() as { workerId: string; chefId: string; roomId: string; stayId: string };
  let updateId = 501;
  async function bot(text: string, id = 501, callback = false) {
    const update = { update_id: updateId++, ...(callback ? { callback_query: { id: String(updateId), from: { id, is_bot: false, first_name: 'Test' }, chat_instance: 'test', data: text, message: { message_id: 1, date: 1, chat: { id, type: 'private', first_name: 'Test' }, text: 'Task' } } } : { message: { message_id: updateId, date: 1, from: { id, is_bot: false, first_name: 'Test' }, chat: { id, type: 'private', first_name: 'Test' }, text, ...(text.startsWith('/') ? { entities: [{ type: 'bot_command', offset: 0, length: text.length }] } : {}) } }) };
    const response = await fetch('http://127.0.0.1:3201/__test_bot_update', { method: 'POST', headers: { 'x-test-shutdown': credentials.shutdownKey, 'content-type': 'application/json' }, body: JSON.stringify(update) });
    expect(response.ok).toBe(true); return await response.json() as { text: string }[];
  }
  const capture = async (name: string) => { await page.mouse.move(0, 0); await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 7000 }); await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `.impeccable/review/phase5-${name}.png`, fullPage: true }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true); };
  await mkdir('.impeccable/review', { recursive: true });
  await page.goto('/'); await page.getByLabel('Login', { exact: true }).fill(credentials.username); await page.getByLabel('Parol', { exact: true }).fill(credentials.password); await page.getByRole('button', { name: 'Kirish', exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 1100 }); await page.getByRole('button', { name: 'Xodimlar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Phase5 Tozalovchi Telegram ulanishi', exact: true }).click();
  await page.route('**/api/telegram/link-code', async route => {
    const upstream = await route.fetch(); const body = await upstream.json();
    await route.fulfill({ response: upstream, json: { ...body, expiresAt: new Date(Date.now() - 1000).toISOString() } });
  });
  await dialog.getByRole('button', { name: 'Yangi ulanish kodi yaratish' }).click();
  await expect(dialog.getByText('Kod muddati tugadi. Yangi kod yarating.', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Bir martalik ulanish kodi')).toHaveCount(0);
  await page.unroute('**/api/telegram/link-code');
  await dialog.getByRole('button', { name: 'Yangi ulanish kodi yaratish' }).click();
  const code = await dialog.getByLabel('Bir martalik ulanish kodi').inputValue(); expect(code).toHaveLength(40);
  await capture('link-dialog');
  await page.setViewportSize({ width: 390, height: 844 }); await capture('link-dialog-mobile');
  await page.setViewportSize({ width: 1440, height: 1100 });
  expect((await bot(code)).at(-1)!.text).toContain('ulandi');
  await expect(dialog.getByText('Ulangan', { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(dialog.getByLabel('Bir martalik ulanish kodi')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Yopish', exact: true }).click();
  await capture('staff-desktop');
  await page.setViewportSize({ width: 390, height: 844 }); await capture('staff-mobile');
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.getByRole('button', { name: 'Phase5 Oshpaz Telegram ulanishi', exact: true }).click();
  await dialog.getByRole('button', { name: 'Yangi ulanish kodi yaratish' }).click();
  const chefCode = await dialog.getByLabel('Bir martalik ulanish kodi').inputValue(); expect((await bot(chefCode, 502)).at(-1)!.text).toContain('ulandi');
  await dialog.getByRole('button', { name: 'Yopish', exact: true }).click();
  await page.getByRole('button', { name: 'Tozalash', exact: true }).click(); await page.getByRole('button', { name: 'Bugungi rejani yaratish' }).click();
  await page.getByLabel('Xona bo‘yicha', { exact: true }).selectOption(fixture.roomId);
  await page.getByRole('button', { name: 'Xodimga biriktirish', exact: true }).click(); await page.getByLabel('Tozalovchini tanlash').selectOption(fixture.workerId); await page.getByRole('button', { name: 'Biriktirishni saqlash' }).click();
  await expect(page.getByRole('button', { name: 'Biriktirishni saqlash' })).toBeDisabled(); await dialog.getByRole('button', { name: 'Yopish', exact: true }).click();
  const tasks = await bot('/today'); expect(JSON.stringify(tasks)).toContain('7-xona');
  const actualTasks = await (await page.request.get(`/api/cleaning-tasks?roomId=${fixture.roomId}`)).json(); const taskId = actualTasks.items[0].id;
  await bot(`start:${taskId}`, 501, true); expect((await bot(`complete:${taskId}`, 501, true)).at(-1)!.text).toContain('Tugallangan');
  expect((await bot(`report:${fixture.stayId}`, 501, true)).at(-1)!.text).toContain('Hozircha xona band');
  await page.getByRole('button', { name: 'Boshqaruv paneli', exact: true }).click();
  const inbox = page.getByRole('region', { name: /Ketish bildirishnomalari/ }); const report = inbox.getByRole('row').filter({ hasText: '7-xona' }); await report.getByRole('button', { name: 'Ko‘rib chiqish' }).click();
  await dialog.getByRole('button', { name: 'Ketishni tasdiqlash', exact: true }).click(); await dialog.getByLabel('Mehmon haqiqatan ketganini tasdiqlayman').check(); await dialog.getByLabel('To‘lanmagan qoldiq saqlanishini tushunaman').check(); await dialog.getByRole('button', { name: 'Ketishni tasdiqlash', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const room = await (await page.request.get(`/api/rooms/${fixture.roomId}`)).json(); expect(room).toMatchObject({ occupancy: 'VACANT', cleanliness: 'DIRTY' }); expect(room.cleaningTasks.filter((task: { type: string }) => task.type === 'FULL_CLEANING')).toHaveLength(1);
  const breakfast = await (await page.request.get('/api/breakfast/current')).json(); expect((await bot('/breakfast', 502)).at(-1)!.text).toContain(`${breakfast.guestCount} kishiga`);
  const status = await (await page.request.get('/api/notifications/status')).json(); expect(status.schedule).toEqual({ breakfast: '04:00', housekeeping: '04:00', timezone: 'Asia/Tashkent' });
  await expect(page.getByText(/Oxirgi muvaffaqiyatli Telegram xabari:/)).toBeVisible();
  await page.getByText('Yetkazish va ishlar tarixi', { exact: true }).click();
  const history = await (await page.request.get('/api/notifications?pageSize=10')).json();
  const historyPages = Math.ceil(history.total / 10);
  if (history.total > 10) {
    const region = page.getByRole('region', { name: 'Telegram va kunlik hisobotlar', exact: true });
    await expect(region.getByRole('button', { name: 'Keyingi', exact: true })).toBeEnabled();
    await region.getByRole('button', { name: 'Keyingi', exact: true }).click();
    await expect(region.getByText(`2 / ${historyPages}`, { exact: true })).toBeVisible();
    await expect(region.locator('tbody tr')).toHaveCount(Math.min(10, history.total - 10));
    await region.getByRole('button', { name: 'Oldingi', exact: true }).click();
    await expect(region.getByText(`1 / ${historyPages}`, { exact: true })).toBeVisible();
  }

  await capture('dashboard-desktop');
  await page.setViewportSize({ width: 768, height: 1024 }); await capture('dashboard-tablet');
  await page.setViewportSize({ width: 390, height: 844 }); await capture('dashboard-mobile');
  await page.setViewportSize({ width: 1440, height: 1100 }); await page.getByRole('button', { name: 'Xodimlar', exact: true }).click();
  await page.getByRole('button', { name: 'Phase5 Tozalovchi Telegram ulanishi', exact: true }).click();
  page.once('dialog', value => void value.accept()); await dialog.getByRole('button', { name: 'Ulanishni bekor qilish', exact: true }).click(); await expect(dialog.getByText('Ulanmagan', { exact: true })).toBeVisible();
  expect((await bot('/today')).at(-1)!.text).toContain('Ulanish faol emas');
  await dialog.getByRole('button', { name: 'Yopish', exact: true }).click();
  expect((await page.request.post('/api/internal/telegram', { data: { telegramUserId: '501', action: 'menu' } })).status()).toBe(404);
});
