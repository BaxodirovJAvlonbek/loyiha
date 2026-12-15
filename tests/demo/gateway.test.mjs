import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdir, mkdtemp, copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { projectRoot } from '../../scripts/windows/runtime-control.mjs';
import { createDemoGateway } from '../../scripts/demo/gateway.mjs';

let gateway; let port; let api; let received; let count = 0;
const remote = 'https://synthetic-gateway-test.trycloudflare.com';
before(async () => {
  api = createServer((request, response) => { const chunks = []; request.on('data', chunk => chunks.push(chunk)); request.on('end', () => { count++; received = { headers: request.headers, body: Buffer.concat(chunks) }; response.writeHead(401, { 'content-type': 'application/json', 'set-cookie': ['hotelos_session=production-must-not-forward', 'hotelos_demo_session=' + 'a'.repeat(64) + '; HttpOnly; SameSite=Strict'], 'x-request-id': request.headers['x-request-id'] }); response.end(JSON.stringify({ message: 'Fixture invalid credentials' })); }); });
  await new Promise(done => api.listen(0, '127.0.0.1', done));
  const reservation = createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done)); port = reservation.address().port; await new Promise(done => reservation.close(done));
  gateway = await createDemoGateway(projectRoot, { port, localOrigin: `http://localhost:${port}`, api: `http://127.0.0.1:${api.address().port}` }); await gateway.listen();
});
after(async () => { await gateway?.close(); await new Promise(done => api.close(done)); });
const call = (path, options = {}) => new Promise((accept, reject) => {
  const child = request({ hostname: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: { host: new URL(remote).host, ...options.headers } }, incoming => {
    const chunks = []; incoming.on('data', chunk => chunks.push(chunk)); incoming.on('end', () => { const headers = new Headers(); for (const [name, value] of Object.entries(incoming.headers)) for (const part of Array.isArray(value) ? value : [value]) if (typeof part === 'string') headers.append(name, part); accept(new Response(Buffer.concat(chunks), { status: incoming.statusCode, headers })); });
  }); child.on('error', reject); child.end(options.body);
});
test('closed startup gate never serves demo data and detects an anonymous origin probe', async () => {
  gateway.beginProbe('fixture-probe'); const response = await call('/?__demo_gate_probe=fixture-probe'); assert.equal(response.status, 503); assert.equal(gateway.probeReached(), true); assert.equal(count, 0); gateway.open(remote);
});
test('classic assets have strict CSP, no external resources, and secrets/config paths are inaccessible', async () => {
  const response = await call('/'); const html = await response.text(); assert.equal(response.status, 200); assert.ok(response.headers.get('content-security-policy').includes("script-src 'self'")); assert.ok(!response.headers.get('content-security-policy').includes('unsafe')); assert.ok(html.includes('Faqat sun’iy'));
  for (const path of ['/.env', '/.hotelos-demo/DEMO-LOGIN.txt', '/.hotelos-demo/demo.json', '/scripts/demo/config.mjs']) assert.equal((await call(path)).status, 404);
});
test('worker, unknown browser roots and arbitrary hosts are rejected before API forwarding', async () => {
  const previous = count; for (const path of ['/api/internal/health', '/api/Internal/health', '/api/users', '/api/settings/hotel', '/api/docs-json', '/api/health', '/api/rooms/%2f..']) assert.equal((await call(path)).status, 404);
  assert.equal((await call('/', { headers: { host: 'untrusted.invalid' } })).status, 403); assert.equal(count, previous);
});
test('exact Origin/Host and CSRF headers remain enforced/forwarded; no production or Access cookie reaches API', async () => {
  assert.equal((await call('/api/auth/login', { method: 'POST', headers: { origin: 'https://untrusted.invalid' }, body: '{}' })).status, 403);
  const body = JSON.stringify({ username: 'fixture', password: ' 🔐 "\\ with whitespace ' });
  const response = await call('/api/auth/login', { method: 'POST', headers: { origin: remote, 'content-type': 'application/json; charset=utf-8', authorization: 'Bearer never-forward', 'x-csrf-token': 'fixture-csrf', cookie: 'hotelos_session=production-cookie; CF_Authorization=cloudflare-token; hotelos_demo_session=' + 'a'.repeat(64) }, body });
  assert.equal(response.status, 401); assert.equal(received.body.toString(), body); assert.equal(received.headers.authorization, undefined); assert.equal(received.headers.cookie, 'hotelos_demo_session=' + 'a'.repeat(64)); assert.equal(received.headers['x-csrf-token'], 'fixture-csrf'); assert.ok(response.headers.getSetCookie().every(value => value.startsWith('hotelos_demo_session=')));
});
test('oversized requests are rejected without contacting API', async () => { const previous = count; const response = await call('/api/guests', { method: 'POST', headers: { origin: remote }, body: 'x'.repeat(70000) }); assert.equal(response.status, 413); assert.equal(count, previous); });
test('loss of connector/API can close the gate immediately', async () => { gateway.closeGate(); assert.equal((await call('/api/rooms')).status, 503); });
test('fixed public assets reload from disk without recreating a gateway or tunnel', async () => {
  const base = join(projectRoot, '.test-db/demo-assets'); await mkdir(base, { recursive: true }); const folder = await mkdtemp(join(base, 'case-')); await mkdir(join(folder, 'apps/demo-web'), { recursive: true });
  for (const name of ['index.html', 'demo-api.js', 'demo.js', 'demo.css']) await copyFile(join(projectRoot, 'apps/demo-web', name), join(folder, 'apps/demo-web', name));
  const reservation = createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done)); const targetPort = reservation.address().port; await new Promise(done => reservation.close(done));
  const live = await createDemoGateway(folder, { port: targetPort, localOrigin: `http://127.0.0.1:${targetPort}` }); await live.listen(); live.openLocalForTest();
  try {
    const path = join(folder, 'apps/demo-web/demo.js'); await writeFile(path, '/* synthetic version one */');
    assert.equal(await (await fetch(`http://127.0.0.1:${targetPort}/demo.js`)).text(), '/* synthetic version one */');
    await writeFile(path, '/* synthetic version two */');
    const updated = await fetch(`http://127.0.0.1:${targetPort}/demo.js`); assert.equal(await updated.text(), '/* synthetic version two */'); assert.equal(updated.headers.get('cache-control'), 'no-store');
  } finally { await live.close(); }
});
