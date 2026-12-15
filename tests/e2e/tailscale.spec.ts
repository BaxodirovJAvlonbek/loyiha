import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium, expect, test } from '@playwright/test';

test('local HTTP and simulated remote HTTPS preserve auth, CSRF, rooms and PDF access', async () => {
  const credentials = JSON.parse(await readFile('.test-db/e2e-auth.json', 'utf8')) as { username: string; password: string; shutdownKey: string };
  const setup = await fetch('http://127.0.0.1:3201/__test_remote_setup', { method: 'POST', headers: { 'x-test-shutdown': credentials.shutdownKey } });
  expect(setup.ok).toBe(true); const fixture = await setup.json() as { stayId: string };
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--host-resolver-rules=MAP javlonbee.tail410de4.ts.net 127.0.0.1', '--no-proxy-server'] });
  const instances: string[] = [];
  try {
    for (const origin of ['http://127.0.0.1:3200', 'https://javlonbee.tail410de4.ts.net:3443']) {
      const context = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
      const page = await context.newPage(); const apiRequests: string[] = []; const sockets: string[] = [];
      page.on('request', request => { if (['fetch', 'xhr'].includes(request.resourceType())) apiRequests.push(request.url()); });
      page.on('websocket', socket => sockets.push(socket.url()));
      const call = (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => page.evaluate(async ({ path, method, body, headers }) => {
        const response = await fetch(path, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
        const pdf = response.headers.get('content-type')?.includes('application/pdf');
        const text = pdf ? new TextDecoder().decode(new Uint8Array(await response.arrayBuffer()).subarray(0, 5)) : await response.text();
        const resultHeaders: Record<string, string> = {}; response.headers.forEach((value, key) => { resultHeaders[key] = value; });
        return { status: response.status, headers: resultHeaders, text };
      }, { path, method, body, headers });
      await page.goto('/'); await expect(page.getByLabel('Login', { exact: true })).toBeVisible();
      expect((await call('/api/rooms')).status).toBe(401);
      for (const path of ['/api/internal/outbox', '/api/Internal/outbox', '/api/docs', '/api/docs-json', '/api/health', '/api/__test_remote_setup']) expect((await call(path)).status).toBe(404);
      expect((await page.request.post('http://127.0.0.1:3200/api/auth/login', { headers: { origin: 'https://evil.example' }, data: { username: credentials.username, password: credentials.password } })).status()).toBe(403);
      await page.getByLabel('Login', { exact: true }).fill(credentials.username);
      await page.getByLabel('Parol', { exact: true }).fill(credentials.password);
      const loginResponse = page.waitForResponse(response => response.url() === `${origin}/api/auth/login` && response.request().method() === 'POST');
      await page.getByRole('button', { name: 'Kirish', exact: true }).click();
      const authenticated = await loginResponse; expect(authenticated.status()).toBe(201);
      expect(authenticated.headers()['x-request-id']).toMatch(/^[a-f0-9-]{36}$/);
      instances.push(authenticated.headers()['x-hotelos-auth-instance'] ?? '');
      await expect(page.getByRole('button', { name: 'Xonalar', exact: true })).toBeVisible();
      await page.reload(); await expect(page.getByRole('button', { name: 'Xonalar', exact: true })).toBeVisible();
      const cookies = await context.cookies(); const session = cookies.find(cookie => cookie.name === 'hotelos_session');
      expect(session?.httpOnly).toBe(true); expect(session?.sameSite).toBe('Strict'); expect(session?.secure).toBe(origin.startsWith('https:'));
      const me = JSON.parse((await call('/api/auth/me')).text);
      const rooms = await call('/api/rooms'); expect(rooms.status).toBe(200);
      expect((await call('/api/auth/logout', 'POST')).status).toBe(403);
      const document = await call('/api/documents', 'POST', { stayId: fixture.stayId, type: 'PAYMENT_SUMMARY', requestKey: randomUUID() }, { 'x-csrf-token': me.csrfToken });
      expect(document.status).toBe(201); const issued = JSON.parse(document.text);
      const pdf = await call(`/api/documents/${issued.id}/pdf?download=true`);
      expect(pdf.status).toBe(200); expect(pdf.headers['content-type']).toContain('application/pdf'); expect(pdf.headers['content-disposition']).toContain('attachment');
      expect(pdf.headers['x-document-checksum']).toMatch(/^[a-f0-9]{64}$/); expect(pdf.text).toBe('%PDF-');
      expect(apiRequests.every(url => url.startsWith(`${origin}/api/`))).toBe(true); expect(sockets).toHaveLength(0);
      expect((await call('/api/auth/logout', 'POST', undefined, { 'x-csrf-token': me.csrfToken })).status).toBe(201);
      expect((await call('/api/auth/me')).status).toBe(401); expect((await call(`/api/documents/${issued.id}/pdf`)).status).toBe(401);
      await page.reload(); await expect(page.getByLabel('Login', { exact: true })).toBeVisible(); await context.close();
    }
    expect(instances[0]).toBeTruthy(); expect(instances[0]).toBe(instances[1]);
  } finally { await browser.close(); }
});
