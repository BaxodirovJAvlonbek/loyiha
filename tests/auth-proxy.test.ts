import { createServer } from 'node:http';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../apps/web/src/app/api/[...path]/route';

let captured: Buffer; let calls = 0; let contentType: string | undefined;
const server = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on('data', chunk => chunks.push(chunk));
  request.on('end', () => {
    calls++; captured = Buffer.concat(chunks); contentType = request.headers['content-type'];
    expect(request.headers.authorization).toBeUndefined();
    response.writeHead(401, { 'content-type': 'application/json', 'x-request-id': request.headers['x-request-id'] as string, 'x-hotelos-auth-instance': 'fixture-instance' });
    response.end(JSON.stringify({ message: 'Fixture rejection' }));
  });
});
beforeAll(async () => { await new Promise<void>(accept => server.listen(0, '127.0.0.1', accept)); const address = server.address(); if (!address || typeof address === 'string') throw Error('Missing test port'); vi.stubEnv('INTERNAL_API_URL', `http://127.0.0.1:${address.port}`); });
afterAll(async () => { await new Promise<void>(accept => server.close(() => accept())); vi.unstubAllEnvs(); });
it('preserves exact credential bytes, content type, status and diagnostic IDs on either browser origin', async () => {
  for (const origin of ['http://localhost:3000', 'https://javlonbee.tail410de4.ts.net']) {
    const body = Buffer.from(JSON.stringify({ username: ' MiXeD ', password: ' 🔐 O‘g‘iloy "\\\r\n ' }));
    const response = await POST(new NextRequest(`${origin}/api/auth/login`, { method: 'POST', headers: { host: new URL(origin).host, origin, 'content-type': 'application/json; charset=utf-8', authorization: 'Bearer test-only-never-forward' }, body }), { params: Promise.resolve({ path: ['auth', 'login'] }) });
    expect(captured.equals(body)).toBe(true); expect(contentType).toBe('application/json; charset=utf-8');
    expect(response.status).toBe(401); expect(response.headers.get('x-request-id')).toMatch(/^[a-f0-9-]{36}$/);
    expect(response.headers.get('x-hotelos-auth-instance')).toBe('fixture-instance');
    expect(await response.json()).toEqual({ message: 'Fixture rejection' });
  }
});
it('does not transform non-UTF8 input into different bytes', async () => {
  const body = Buffer.from([0x7b, 0x22, 0x80, 0xff, 0x22, 0x7d]);
  await POST(new NextRequest('http://localhost:3000/api/auth/login', { method: 'POST', headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json' }, body }), { params: Promise.resolve({ path: ['auth', 'login'] }) });
  expect(captured.equals(body)).toBe(true);
});
it('blocks a cross-host mutation before contacting any upstream', async () => {
  const before = calls;
  const response = await POST(new NextRequest('http://localhost:3000/api/auth/login', { method: 'POST', headers: { host: 'localhost:3000', origin: 'https://javlonbee.tail410de4.ts.net' }, body: '{}' }), { params: Promise.resolve({ path: ['auth', 'login'] }) });
  expect(response.status).toBe(403); expect(calls).toBe(before);
});
