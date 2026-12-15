import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { projectRoot } from '../../scripts/windows/runtime-control.mjs';
const context = { window: {} };
runInNewContext(await readFile(join(projectRoot, 'apps/demo-web/demo-api.js'), 'utf8'), context);
const client = (response, csrf = '') => context.window.HotelOSDemoApi.createClient({ fetch: async () => response, csrf: () => csrf });

test('ngrok access/quota errors never masquerade as expired Cloudflare email sessions', async () => {
  const request = response => context.window.HotelOSDemoApi.createClient({ provider: 'ngrok', fetch: async () => response });
  await assert.rejects(request(new Response('private', { status: 401 }))('/auth/me'), error => error.code === 'REMOTE_REAUTH' && error.reauthRequired && !error.message.includes('Cloudflare'));
  await assert.rejects(request(new Response('private', { status: 403 }))('/rooms'), error => error.code === 'REMOTE_UNAVAILABLE' && !error.reauthRequired && !error.message.includes('private'));
});
test('plain Cloudflare Unauthorized becomes a safe email reauthentication message', async () => {
  await assert.rejects(() => client(new Response('Unauthorized\n', { status: 401, headers: { 'content-type': 'text/plain; charset=utf-8' } }))('/auth/login', 'POST', {}), error => error.code === 'CLOUDFLARE_REAUTH' && error.reauthRequired && error.message.includes('email seansi') && !error.message.includes('Unexpected token'));
});
test('plain Cloudflare Forbidden is access denial, never incorrect HotelOS credentials', async () => {
  await assert.rejects(() => client(new Response('Forbidden', { status: 403 }))('/auth/login', 'POST', {}), error => error.code === 'CLOUDFLARE_DENIED' && error.reauthRequired);
});
test('manual redirects request top-level reauthentication without following the broker in fetch', async () => {
  await assert.rejects(() => client({ type: 'opaqueredirect', status: 0 })('/auth/me'), error => error.code === 'CLOUDFLARE_REAUTH' && error.reauthRequired);
});
test('backend JSON invalid credentials remain distinct from a Cloudflare session rejection', async () => {
  await assert.rejects(() => client(Response.json({ message: 'Login yoki parol noto‘g‘ri' }, { status: 401 }))('/auth/login', 'POST', {}), error => error.code === 'API_REJECTED' && !error.reauthRequired && error.message === 'Login yoki parol noto‘g‘ri');
});
test('backend expired session is a normal HotelOS login, not an email authentication failure', async () => {
  await assert.rejects(() => client(Response.json({ message: 'Tizimga kiring' }, { status: 401 }))('/auth/me'), error => error.code === 'SESSION_REQUIRED' && !error.reauthRequired);
});
test('proxy-marked non-JSON rejection does not falsely blame Cloudflare', async () => {
  await assert.rejects(() => client(new Response('Unauthorized', { status: 401, headers: { 'x-hotelos-demo-gateway': '1' } }))('/auth/login', 'POST', {}), error => error.code === 'INVALID_RESPONSE' && !error.reauthRequired);
});
test('malformed JSON and server HTML never expose raw response bodies or parser messages', async () => {
  await assert.rejects(() => client(new Response('PRIVATE-TEST-PAYLOAD', { headers: { 'content-type': 'application/json' } }))('/auth/me'), error => error.code === 'INVALID_RESPONSE' && !error.message.includes('PRIVATE-TEST-PAYLOAD') && !error.message.includes('Unexpected token'));
  await assert.rejects(() => client(new Response('<html>private error</html>', { status: 502, headers: { 'content-type': 'text/html' } }))('/auth/me'), error => error.code === 'SERVICE_UNAVAILABLE' && !error.message.includes('private error'));
});
test('rate limit and network failures produce meaningful retry messages', async () => {
  await assert.rejects(() => client(new Response('too many', { status: 429 }))('/auth/login'), error => error.code === 'RATE_LIMITED' && !error.reauthRequired);
  const network = context.window.HotelOSDemoApi.createClient({ fetch: async () => { throw Error('private transport details'); } });
  await assert.rejects(() => network('/auth/me'), error => error.code === 'NETWORK_UNAVAILABLE' && !error.message.includes('private transport details'));
});
test('same-origin credentials, bytes and CSRF are preserved and redirects are not followed', async () => {
  let captured;
  const request = context.window.HotelOSDemoApi.createClient({ csrf: () => 'fixture-csrf', fetch: async (url, options) => { captured = { url, options }; return Response.json({ ok: true }); } });
  const body = { username: 'MiXeD', password: ' 🔐 "\\ unchanged ' };
  await request('/auth/login', 'POST', body);
  assert.equal(captured.url, '/api/auth/login'); assert.equal(captured.options.credentials, 'same-origin'); assert.equal(captured.options.redirect, 'manual'); assert.equal(captured.options.headers['x-csrf-token'], 'fixture-csrf'); assert.equal(captured.options.body, JSON.stringify(body));
});
