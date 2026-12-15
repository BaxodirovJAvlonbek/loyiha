import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { createDemoGateway } from '../../scripts/demo/gateway.mjs';
import { projectRoot } from '../../scripts/windows/runtime-control.mjs';

test('browser distinguishes Cloudflare rejection/redirect from a normal HotelOS login', { timeout: 60000 }, async () => {
  const reservation = createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done)); const port = reservation.address().port; await new Promise(done => reservation.close(done));
  const origin = `http://127.0.0.1:${port}`; const gateway = await createDemoGateway(projectRoot, { port, localOrigin: origin });
  await gateway.listen(); gateway.openLocalForTest();
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage(); let posts = 0; const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/auth/me', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ message: 'Tizimga kiring' }) }));
    await page.route('**/api/auth/login', route => { posts++; return route.fulfill({ status: 401, contentType: 'text/plain; charset=utf-8', body: 'Unauthorized\n' }); });
    await page.goto(origin); await page.getByRole('heading', { name: 'Tizimga kirish', exact: true }).waitFor();
    await page.getByLabel('Login', { exact: true }).fill('synthetic_test'); await page.getByLabel('Parol', { exact: true }).fill('fixture-not-a-real-secret'); await page.getByRole('button', { name: 'Kirish', exact: true }).click();
    await page.getByRole('heading', { name: 'Email orqali kirishni tasdiqlang', exact: true }).waitFor();
    assert.ok((await page.locator('#access-message').innerText()).includes('Cloudflare email seansi'));
    assert.equal(await page.getByRole('link', { name: 'Email orqali qayta tasdiqlash', exact: true }).getAttribute('href'), '/');
    assert.equal(await page.getByLabel('Parol', { exact: true }).inputValue(), ''); assert.equal(posts, 1);
    assert.ok(!(await page.locator('body').innerText()).includes('Unexpected token'));
    await page.unroute('**/api/auth/me');
    await page.route('**/api/auth/me', route => route.fulfill({ status: 302, headers: { location: 'https://login.trycloudflare.com/authorize' } }));
    let brokerRequests = 0; page.on('request', request => { if (request.url().startsWith('https://login.trycloudflare.com')) brokerRequests++; });
    await page.reload(); await page.getByRole('heading', { name: 'Email orqali kirishni tasdiqlang', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Tizimga kirish', exact: true }).isVisible(), false); assert.equal(brokerRequests, 0); assert.equal(posts, 1);
    let topLevelGets = 0; page.on('request', request => { if (request.isNavigationRequest() && request.url() === `${origin}/` && request.method() === 'GET') topLevelGets++; });
    await page.getByRole('link', { name: 'Email orqali qayta tasdiqlash', exact: true }).click();
    await page.getByRole('heading', { name: 'Email orqali kirishni tasdiqlang', exact: true }).waitFor();
    assert.equal(topLevelGets, 1); assert.equal(posts, 1); assert.deepEqual(errors, []);
    await page.unroute('**/api/auth/me');
    await page.route('**/api/auth/me', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { displayName: 'Synthetic test' }, csrfToken: 'fixture-csrf' }) }));
    await page.route('**/api/rooms', route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await page.getByRole('button', { name: 'Qayta tekshirish', exact: true }).click();
    await page.getByRole('heading', { name: 'Xonalar', exact: true }).waitFor();
    assert.equal(await page.locator('#access').isVisible(), false); assert.equal(posts, 1);
  } finally { await browser.close(); await gateway.close(); }
});
