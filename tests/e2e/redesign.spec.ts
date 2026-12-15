import { readFile, mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('room-linked registration, safe dismissal, editing and checkout handoff', async ({ page }) => {
  test.setTimeout(240000);
  const auth = JSON.parse(await readFile('.test-db/e2e-auth.json', 'utf8')) as { username: string; password: string };
  await mkdir('.impeccable/review/redesign', { recursive: true });
  const capture = async (name: string) => { await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 7000 }); await expect(page.getByRole('status', { name: 'Yuklanmoqda', exact: true })).toHaveCount(0); await page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0); }); await page.screenshot({ path: `.impeccable/review/redesign/${name}.png`, fullPage: true }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true); };
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto('/'); await expect(page.getByRole('heading', { name: 'Tizimga kirish' })).toBeVisible();
  await page.screenshot({ path: '.impeccable/review/redesign/login-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 }); await capture('login-mobile'); await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByLabel('Login', { exact: true }).fill(auth.username); await page.getByLabel('Parol', { exact: true }).fill(auth.password); await page.getByRole('button', { name: 'Kirish', exact: true }).click();
  await page.getByRole('button', { name: 'Mehmon qo‘shish' }).click(); const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Mehmonni saqlash' }).click(); await expect(dialog.getByText('Ismni kiriting', { exact: true })).toBeVisible(); await capture('registration-validation');
  await dialog.getByLabel('Familiya', { exact: true }).fill('RedesignSinov'); await dialog.getByLabel('Ism', { exact: true }).fill('Dilnoza'); await dialog.getByLabel('Fuqarolik', { exact: true }).fill('UZ'); await dialog.getByLabel('Pasport seriyasi', { exact: true }).fill('TEST'); await dialog.getByLabel('Pasport raqami', { exact: true }).fill('REDESIGN001');
  await dialog.getByRole('button', { name: 'Saqlash va xonaga joylashtirish' }).click();
  await dialog.getByLabel('Joylashtirish uchun xona').selectOption({ label: '12-xona · 1 kishi' });
  await expect(dialog.getByRole('heading', { name: '12-xonaga joylashtirish' })).toBeVisible();
  await capture('registration-room');
  await dialog.getByLabel('Ketish sanasi', { exact: true }).fill('2030-12-01'); await dialog.getByRole('button', { name: 'Joylashtirishni tasdiqlash' }).click();
  await expect(dialog).not.toBeVisible(); const row = page.getByRole('row').filter({ hasText: 'RedesignSinov' }); await expect(row.getByRole('button', { name: '12-xona · Band' })).toBeVisible();
  await capture('guest-linked-desktop'); await page.setViewportSize({ width: 390, height: 844 }); await row.getByRole("button", { name: "12-xona · Band" }).scrollIntoViewIfNeeded(); await expect(row.getByRole('button', { name: '12-xona · Band' })).toBeInViewport(); await capture('guest-linked-mobile'); await page.setViewportSize({ width: 1440, height: 1000 });
  await row.getByRole('button', { name: 'RedesignSinov tarixini ko‘rish' }).click(); await expect(dialog.getByText('12-xona · Faol', { exact: true })).toBeVisible(); await capture('guest-history'); await dialog.getByRole('button', { name: 'Yopish', exact: true }).click();
  const session = await (await page.request.get('/api/auth/me')).json();
  const before = await (await page.request.get('/api/stays?roomId=' + (await (await page.request.get('/api/rooms')).json()).find((room: { number: number }) => room.number === 12).id)).json(); const stay = before.items[0];
  await row.getByRole('button', { name: '12-xona · Band' }).click(); await expect(dialog.getByRole('heading', { name: 'Faol yashash' })).toBeVisible();
  await capture('room-detail');
  await dialog.getByRole('button', { name: 'Maʼlumotlarni o‘zgartirish' }).click(); await dialog.getByRole('button', { name: 'O‘zgarishlarni saqlamasdan qaytish' }).click();
  await dialog.getByRole('button', { name: 'Ketishni tasdiqlash', exact: true }).click(); await dialog.getByRole('button', { name: 'Xona maʼlumotlariga qaytish' }).click();
  const after = await (await page.request.get(`/api/stays/${stay.id}`)).json(); expect(after.status).toBe('ACTIVE'); expect(after.actualCheckOut).toBeNull(); expect(after.room.occupancy).toBe('OCCUPIED');
  expect((await page.request.post(`/api/stays/${stay.id}/cancel`, { headers: { origin: 'http://127.0.0.1:3200', 'x-csrf-token': session.csrfToken }, data: {} })).status()).toBe(404);
  await dialog.getByRole('button', { name: 'Mehmon maʼlumotlarini tahrirlash' }).click(); await dialog.getByLabel('Telefon (ixtiyoriy)').fill('+998001234567');
  page.once('dialog', prompt => prompt.dismiss()); await dialog.getByRole('button', { name: 'Yopish', exact: true }).click(); await expect(dialog.getByLabel('Telefon (ixtiyoriy)')).toHaveValue('+998001234567');
  await dialog.getByRole('button', { name: 'Mehmonni saqlash' }).click(); await expect(dialog.getByRole('heading', { name: 'Faol yashash' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Ketishni tasdiqlash', exact: true }).click(); await capture('checkout-desktop'); await page.setViewportSize({ width: 390, height: 844 }); await capture('checkout-mobile'); await page.setViewportSize({ width: 1440, height: 1000 }); await dialog.getByLabel('Mehmon haqiqatan ketganini tasdiqlayman').check(); await dialog.getByLabel('To‘lanmagan qoldiq saqlanishini tushunaman').check(); await dialog.getByRole('button', { name: 'Ketishni tasdiqlash', exact: true }).click();
  await expect(dialog.getByLabel('Mehmon haqiqatan ketganini tasdiqlayman')).toHaveCount(0); await expect(dialog.getByText('To‘liq tozalash', { exact: false }).first()).toBeVisible(); const out = await (await page.request.get(`/api/stays/${stay.id}`)).json(); expect(out.status).toBe('CHECKED_OUT'); expect(out.room.occupancy).toBe('VACANT'); expect(out.room.cleanliness).toBe('DIRTY');
  const tasks = await (await page.request.get(`/api/cleaning-tasks?roomId=${stay.roomId}&scope=all`)).json(); expect(tasks.items.filter((task: { stayId: string; type: string }) => task.stayId === stay.id && task.type === 'FULL_CLEANING')).toHaveLength(1);
  const full = tasks.items.find((task: { stayId: string }) => task.stayId === stay.id);
  expect((await page.request.post(`/api/cleaning-tasks/${full.id}/cancel`, { headers: { origin: 'http://127.0.0.1:3200', 'x-csrf-token': session.csrfToken }, data: { confirm: true } })).status()).toBe(201);
  await expect(dialog.getByRole('button', { name: 'To‘liq tozalashni qayta ochish' })).toBeVisible({ timeout: 15000 }); page.once('dialog', prompt => prompt.accept()); await dialog.getByRole('button', { name: 'To‘liq tozalashni qayta ochish' }).click();
  await expect.poll(async () => (await (await page.request.get(`/api/cleaning-tasks/${full.id}`)).json()).status).toBe('PENDING');
  const recovered = await (await page.request.get(`/api/stays/${stay.id}`)).json(); expect(recovered.status).toBe('CHECKED_OUT'); expect(recovered.room.occupancy).toBe('VACANT'); expect(recovered.room.cleanliness).toBe('DIRTY');
  await capture('housekeeping-handoff'); await dialog.getByRole('button', { name: 'Yopish', exact: true }).click();
  for (const [label, name] of [['Mijozlar', 'guests'], ['Boshqaruv paneli', 'dashboard'], ['Xonalar', 'rooms'], ['Yashashlar', 'stays'], ['To‘lovlar', 'payments'], ['Tozalash', 'housekeeping'], ['Hujjatlar', 'documents'], ['Sozlamalar', 'settings'], ['Amallar tarixi', 'audit']]) {
    await page.getByRole('button', { name: label!, exact: true }).click(); await expect(page.getByRole('heading', { name: label!, exact: true })).toBeVisible();
    await capture(name! + '-desktop'); await page.setViewportSize({ width: 390, height: 844 }); await capture(name! + '-mobile'); await page.setViewportSize({ width: 1440, height: 1000 });
  }
});
