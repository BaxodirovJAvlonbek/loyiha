import { mkdir, readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('room 11 editable agreed pricing, real partial/full payments and default preservation', async ({ page, browser }) => {
  test.setTimeout(180000);
  const auth = JSON.parse(await readFile('.test-db/e2e-auth.json', 'utf8')) as { username: string; password: string; shutdownKey: string };
  await mkdir('.impeccable/review/pricing', { recursive: true });
  const capture = async (name: string) => { await page.mouse.move(0, 0); await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 7000 }); await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `.impeccable/review/pricing/${name}.png`, fullPage: true }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); };
  await page.goto('/'); await page.getByLabel('Login', { exact: true }).fill(auth.username); await page.getByLabel('Parol', { exact: true }).fill(auth.password); await page.getByRole('button', { name: 'Kirish', exact: true }).click(); await expect(page.getByRole('button', { name: 'Chiqish', exact: true })).toBeVisible(); await page.setViewportSize({ width: 1440, height: 1000 });
  const session = await (await page.request.get('/api/auth/me')).json(); const headers = { origin: 'http://127.0.0.1:3200', 'x-csrf-token': session.csrfToken };
  const room = (await (await page.request.get('/api/rooms')).json()).find((r: { number: number }) => r.number === 11);
  let worker = (await (await page.request.get('/api/housekeeping/assignees')).json()).find((r: { username: string }) => r.username === 'browser_housekeeper');
  if (!worker) { expect((await page.request.post('http://127.0.0.1:3201/__test_phase4_setup', { headers: { 'x-test-shutdown': auth.shutdownKey } })).ok()).toBe(true); worker = (await (await page.request.get('/api/housekeeping/assignees')).json()).find((r: { username: string }) => r.username === 'browser_housekeeper'); }
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:3200' }); const cleaner = await context.newPage(); await cleaner.goto('/'); await cleaner.getByLabel('Login', { exact: true }).fill('browser_housekeeper'); await cleaner.getByLabel('Parol', { exact: true }).fill(auth.password); await cleaner.getByRole('button', { name: 'Kirish', exact: true }).click(); await expect(cleaner.getByRole('heading', { name: 'Mening vazifalarim' })).toBeVisible(); const workerSession = await (await cleaner.request.get('/api/auth/me')).json();
  const clean = async () => {
    const list = await (await page.request.get(`/api/cleaning-tasks?roomId=${room.id}&scope=all`)).json(); const task = list.items.find((t: { type: string; status: string }) => t.type === 'FULL_CLEANING' && ['PENDING', 'IN_PROGRESS'].includes(t.status)); expect(task).toBeTruthy();
    expect((await page.request.patch(`/api/cleaning-tasks/${task.id}/assign`, { headers, data: { assignedToId: worker.id } })).status()).toBe(200);
    const options = { headers: { origin: 'http://127.0.0.1:3200', 'x-csrf-token': workerSession.csrfToken }, data: {} };
    expect((await cleaner.request.post(`/api/cleaning-tasks/${task.id}/start`, options)).status()).toBe(201); expect((await cleaner.request.post(`/api/cleaning-tasks/${task.id}/complete`, options)).status()).toBe(201);
  };
  // Other browser workflows can leave a real active stay in this disposable room.
  // Complete the normal checkout/cleaning path rather than forcing room state.
  const priorRoom = await (await page.request.get(`/api/rooms/${room.id}`)).json();
  const priorStay = priorRoom.stays.find((stay: { status: string }) => stay.status === 'ACTIVE');
  if (priorStay) {
    const { billing } = await (await page.request.get(`/api/stays/${priorStay.id}/payments`)).json();
    expect((await page.request.post(`/api/stays/${priorStay.id}/check-out`, { headers, data: { confirm: true, acknowledgeUnpaid: true, expectedTotalAmount: billing.totalAmount, expectedPaidAmount: billing.paidAmount } })).status()).toBe(201);
  }
  const readyRoom = await (await page.request.get(`/api/rooms/${room.id}`)).json();
  if (readyRoom.cleanliness !== 'CLEAN') await clean();
  expect((await (await page.request.get(`/api/rooms/${room.id}`)).json()).nightlyRate).toBe('0');
  await page.getByRole('button', { name: 'Xonalar', exact: true }).click(); await page.getByRole('button', { name: /^11-xona,/ }).click(); const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Standart bir kechalik narx', { exact: true })).toHaveValue(/0/);
  await dialog.getByLabel('Familiya', { exact: true }).fill('PricingSinov'); await dialog.getByLabel('Ism', { exact: true }).fill('Malika'); await dialog.getByLabel('Fuqarolik', { exact: true }).fill('UZ'); await dialog.getByLabel('Pasport seriyasi', { exact: true }).fill('TEST'); await dialog.getByLabel('Pasport raqami', { exact: true }).fill('PRICING11');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); const day = (offset: number) => new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10);
  await expect(dialog.getByLabel('Kelish sanasi', { exact: true })).toHaveValue(/^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/);
  await dialog.getByLabel('Ketish sanasi', { exact: true }).fill(day(3));
  const rate = dialog.getByLabel('Bir kechalik narx', { exact: true }); await expect(rate).toBeEditable(); await rate.fill('150000'); await rate.press('Backspace'); await expect(rate).toHaveValue('15000'); await rate.fill(''); await expect(rate).toHaveValue(''); await rate.fill('130000'); await rate.blur(); await expect(rate).toHaveValue('130 000');
  const pricing = dialog.getByRole('region', { name: 'Yashash narxi', exact: true }); await expect(pricing.locator('dd').nth(0)).toHaveText('3 tun'); await expect(pricing.locator('dd').nth(1)).toHaveText(/390.*000/);
  await dialog.getByLabel('Ketish sanasi', { exact: true }).fill(day(4)); await expect(pricing.locator('dd').nth(1)).toHaveText(/520.*000/); await dialog.getByLabel('Ketish sanasi', { exact: true }).fill(day(3));
  await pricing.getByRole('heading', { name: 'Yashash narxi', exact: true }).click(); await pricing.scrollIntoViewIfNeeded(); await capture('editable-desktop'); await page.setViewportSize({ width: 390, height: 844 }); await rate.scrollIntoViewIfNeeded(); await capture('editable-mobile'); await page.setViewportSize({ width: 1440, height: 1000 });
  await dialog.getByRole('button', { name: 'Ro‘yxatga olish va xonaga joylashtirish' }).click(); await expect(dialog.getByRole('heading', { name: 'Faol yashash', exact: true })).toBeVisible();
  const activeRoom = await (await page.request.get(`/api/rooms/${room.id}`)).json(); const stay = activeRoom.stays.find((s: { status: string }) => s.status === 'ACTIVE'); expect(stay.nightlyRate).toBe('130000'); expect(stay.totalAmount).toBe('390000'); expect(activeRoom.nightlyRate).toBe('0');
  const account = dialog.getByRole('heading', { name: 'Joylashtirish yakunlandi · to‘lov', exact: true }).locator('..'); await expect(account.getByText('To‘lanmagan', { exact: true })).toBeVisible(); expect((await (await page.request.get(`/api/stays/${stay.id}/payments`)).json()).total).toBe(0);
  await account.getByLabel('Hozir to‘langan summa', { exact: true }).fill('100000'); await account.getByRole('button', { name: 'To‘lovni saqlash', exact: true }).click(); await expect(account.getByText('Haqiqiy to‘lov qabul qilinganini tasdiqlang', { exact: true })).toBeVisible();
  await account.getByLabel('Ushbu mablag‘ haqiqatan qabul qilinganini tasdiqlayman').check(); await account.getByRole('button', { name: 'To‘lovni saqlash', exact: true }).click(); await expect(account.getByText('Qisman to‘langan', { exact: true })).toBeVisible(); await capture('partial-payment-desktop');
  await account.getByLabel('Hozir to‘langan summa', { exact: true }).fill('290000'); await account.getByLabel('To‘lov turi', { exact: true }).selectOption('CARD'); await account.getByLabel('Ushbu mablag‘ haqiqatan qabul qilinganini tasdiqlayman').check(); await account.getByRole('button', { name: 'To‘lovni saqlash', exact: true }).click(); await expect(account.getByText('To‘langan', { exact: true })).toBeVisible();
  const paid = await (await page.request.get(`/api/stays/${stay.id}/payments`)).json(); expect(paid.total).toBe(2); expect(paid.billing).toMatchObject({ paidAmount: '390000', remainingBalance: '0', paymentStatus: 'PAID' });
  await page.request.patch(`/api/rooms/${room.id}`, { headers, data: { nightlyRate: '150000' } }); expect((await (await page.request.get(`/api/stays/${stay.id}`)).json()).nightlyRate).toBe('130000');
  await dialog.getByRole('button', { name: 'Ketishni tasdiqlash', exact: true }).click(); await dialog.getByLabel('Mehmon haqiqatan ketganini tasdiqlayman').check(); await dialog.getByRole('button', { name: 'Ketishni tasdiqlash', exact: true }).click(); await expect(dialog.getByLabel('Mehmon haqiqatan ketganini tasdiqlayman')).toHaveCount(0); await dialog.getByRole('button', { name: 'Yopish', exact: true }).click(); await clean();
  await expect(page.getByRole('button', { name: /^11-xona,.*Bo‘sh, Toza$/ })).toBeVisible({ timeout: 15000 }); await page.getByRole('button', { name: /^11-xona,/ }).click(); await expect(dialog.getByLabel('Bir kechalik narx', { exact: true })).toHaveValue('150 000'); await dialog.getByRole('button', { name: 'Mavjud mehmonni tanlash', exact: true }).click(); await expect(dialog.getByLabel('Bir kechalik narx', { exact: true })).toHaveValue('150 000'); await context.close();
});
