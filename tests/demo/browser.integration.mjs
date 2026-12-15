import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import { createDemoGateway } from '../../scripts/demo/gateway.mjs';
import { demoConfiguration, demoDirectory, DemoDocker } from '../../scripts/demo/config.mjs';
import { isolatedEnvironment, localOrigin } from '../../scripts/demo/safety.mjs';
import { execute, http, waitFor } from '../../scripts/windows/common.mjs';
import { projectRoot, runtimeRequest } from '../../scripts/windows/runtime-control.mjs';

test('actual synthetic demo: login, rooms, register, refresh, PDFs, CSRF, logout; production unchanged', { timeout: 120000 }, async () => {
  assert.equal(await runtimeRequest('demo'), null, 'Stop only the demo before this local acceptance test.');
  assert.equal(await runtimeRequest('demo-api'), null);
  const before = {}; for (const role of ['api', 'web', 'bot']) before[role] = (await runtimeRequest(role))?.pid;
  const { config } = await demoConfiguration(); const env = isolatedEnvironment({ ...config, origin: undefined }); const docker = new DemoDocker(config);
  let api; let gateway; let browser;
  try {
    await docker.start();
    await execute(process.execPath, [join(projectRoot, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], { cwd: projectRoot, env, timeout: 60000, windowsHide: true });
    await execute(process.execPath, [join(projectRoot, 'node_modules/tsx/dist/cli.mjs'), '--tsconfig', 'apps/api/tsconfig.json', 'scripts/demo/bootstrap.ts'], { cwd: projectRoot, env, timeout: 60000, windowsHide: true });
    api = spawn(process.execPath, [join(projectRoot, 'node_modules/tsx/dist/cli.mjs'), '--tsconfig', 'apps/api/tsconfig.json', 'apps/api/src/main.ts'], { cwd: projectRoot, env, stdio: 'ignore', windowsHide: true });
    await waitFor('local demo API test readiness', async () => Boolean(await runtimeRequest('demo-api')) && await http('http://127.0.0.1:3301/health/ready', async response => (await response.json()).database === 'connected'), 30000, 100);
    const internal = await fetch('http://127.0.0.1:3301/internal/health', { method: 'POST', headers: { authorization: 'Bearer fixture-secret' } }); assert.equal(internal.status, 403);
    gateway = await createDemoGateway(projectRoot); await gateway.listen(); gateway.openLocalForTest();
    browser = await chromium.launch({ channel: 'msedge', headless: true }); const context = await browser.newContext();
    await context.addCookies([{ name: 'hotelos_session', value: 'b'.repeat(64), domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Strict' }]);
    const page = await context.newPage();
    const errors = []; const sockets = []; page.on('pageerror', error => errors.push(error.message)); page.on('websocket', socket => sockets.push(socket.url()));
    const request = (path, options = {}) => fetch(`${localOrigin}${path}`, options);
    assert.equal((await request('/api/rooms')).status, 401); assert.equal((await request('/api/internal/health')).status, 404);
    assert.equal((await request('/api/auth/login', { method: 'POST', headers: { origin: 'https://evil.invalid', 'content-type': 'application/json' }, body: '{}' })).status, 403);
    await page.goto(localOrigin); await page.getByLabel('Login', { exact: true }).fill('demo_reception'); await page.getByLabel('Parol', { exact: true }).fill('deliberately-invalid'); await page.getByRole('button', { name: 'Kirish', exact: true }).click();
    await page.getByText('Login yoki parol noto‘g‘ri', { exact: true }).waitFor();
    await page.getByLabel('Parol', { exact: true }).fill(config.loginPassword); await page.getByRole('button', { name: 'Kirish', exact: true }).click(); await page.getByRole('heading', { name: 'Xonalar', exact: true }).waitFor();
    await page.locator('#table-body tr').first().waitFor(); assert.equal(await page.locator('#table-body tr').count(), 22);
    const cookies = await context.cookies(); assert.ok(cookies.some(item => item.name === 'hotelos_demo_session' && item.httpOnly)); assert.ok(cookies.some(item => item.name === 'hotelos_session' && item.value === 'b'.repeat(64)));
    await page.reload(); await page.getByRole('heading', { name: 'Xonalar', exact: true }).waitFor();
    const noCsrf = await page.request.post(`${localOrigin}/api/auth/logout`, { headers: { origin: localOrigin }, data: {} }); assert.equal(noCsrf.status(), 403);
    await page.getByRole('button', { name: 'Mijozlar', exact: true }).click(); await page.getByLabel('Ism', { exact: true }).fill('Sun’iy'); await page.getByLabel('Familiya', { exact: true }).fill('Brauzer-sinovi'); await page.getByLabel('Sun’iy pasport raqami', { exact: true }).fill('DEMO' + Date.now()); await page.getByRole('button', { name: 'Sun’iy mehmonni saqlash', exact: true }).click(); await page.getByText('Sun’iy mehmon saqlandi', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Hujjatlar', exact: true }).click(); await page.getByRole('link', { name: 'Yuklab olish', exact: true }).first().waitFor();
    const download = page.waitForEvent('download'); await page.getByRole('link', { name: 'Yuklab olish', exact: true }).first().click(); const file = await download; assert.ok(file.suggestedFilename().endsWith('.pdf'));
    const docs = await (await page.request.get(`${localOrigin}/api/documents`)).json(); const pdf = await page.request.get(`${localOrigin}/api/documents/${docs.items[0].id}/pdf?download=true`); assert.equal(pdf.status(), 200); assert.ok(pdf.headers()['content-type'].includes('application/pdf')); assert.ok((await PDFDocument.load(await pdf.body())).getPageCount() > 0);
    await page.screenshot({ path: join(demoDirectory, 'demo-browser.png'), fullPage: true });
    await page.getByRole('button', { name: 'Chiqish', exact: true }).click(); await page.getByRole('heading', { name: 'Tizimga kirish', exact: true }).waitFor(); assert.equal((await page.request.get(`${localOrigin}/api/rooms`)).status(), 401); assert.equal((await page.request.get(`${localOrigin}/api/documents/${docs.items[0].id}/pdf`)).status(), 401);
    assert.ok((await context.cookies()).some(item => item.name === 'hotelos_session' && item.value === 'b'.repeat(64)));
    assert.deepEqual(errors, []); assert.deepEqual(sockets, []);
    const after = {}; for (const role of ['api', 'web', 'bot']) after[role] = (await runtimeRequest(role))?.pid; assert.deepEqual(after, before);
    const result = { engine: await browser.version(), os: 'Windows 11', localOnly: true, cloudflareAuthorizedAccess: 'not tested by this local harness', login: true, rooms: 22, registration: true, sessionRefresh: true, pdf: true, csrf: true, logout: true, productionPidsUnchanged: true, pageErrors: errors, sockets };
    await writeFile(join(demoDirectory, 'browser-test.json'), JSON.stringify(result, null, 2), { mode: 0o600 });
  } finally {
    await browser?.close(); await gateway?.close(); await runtimeRequest('demo-api', 'stop');
    if (api) await waitFor('local demo API cleanup', async () => api.exitCode !== null || api.signalCode !== null, 20000, 100);
    await docker.stop();
  }
});
