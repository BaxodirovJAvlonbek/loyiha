import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../apps/api/src/app';
import { bootstrapAdmin } from '../apps/api/src/bootstrap-admin';
import { recentAuthDiagnostics } from '../apps/api/src/auth-diagnostics';
import { testDatabase } from './support/database';

describe('authentication failure classification without credential disclosure', () => {
  let setup: Awaited<ReturnType<typeof testDatabase>>;
  let app: INestApplication; let url: string;
  const password = ` 🔐 O‘g‘iloy "\\\r\n${randomBytes(16).toString('hex')} `;
  const local = 'http://localhost:3000'; const remote = 'https://javlonbee.tail410de4.ts.net';
  const username = 'diagnostic_admin';
  const login = (origin: string, body: unknown = { username, password }, requestId = randomUUID()) => fetch(`${url}/auth/login`, { method: 'POST', headers: { origin, 'content-type': 'application/json', 'x-request-id': requestId }, body: JSON.stringify(body) });
  beforeAll(async () => {
    vi.stubEnv('WEB_ORIGINS', `${local},${remote}`);
    setup = await testDatabase(); await bootstrapAdmin(setup.db, username, password);
    app = await createApp(setup.db); await app.listen(0, '127.0.0.1'); url = await app.getUrl();
  });
  afterAll(async () => { if (app) await app.close(); if (setup) await setup.close(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
  it('normalizes username only; accepts identical Unicode/password bytes for either validated origin', async () => {
    const responses = [];
    for (const origin of [local, remote]) {
      const id = randomUUID(); const response = await login(origin, { username: ` ${username.toUpperCase()} `, password }, id);
      expect(response.status).toBe(201); expect(response.headers.get('x-request-id')).toBe(id);
      expect(response.headers.get('set-cookie')?.includes('Secure')).toBe(origin === remote);
      const cookie = response.headers.get('set-cookie')!.split(';')[0]!;
      expect((await fetch(`${url}/auth/me`, { headers: { cookie } })).status).toBe(200);
      const { csrfToken } = await response.json();
      expect((await fetch(`${url}/auth/logout`, { method: 'POST', headers: { origin, cookie } })).status).toBe(403);
      expect((await fetch(`${url}/auth/logout`, { method: 'POST', headers: { origin, cookie, 'x-csrf-token': csrfToken } })).status).toBe(201);
      expect((await fetch(`${url}/auth/me`, { headers: { cookie } })).status).toBe(401);
      responses.push(response.headers.get('x-hotelos-auth-instance'));
    }
    expect(responses[0]).toBeTruthy(); expect(responses[0]).toBe(responses[1]);
  });
  it('rejects invalid credentials consistently and never stores credential material in diagnostics', async () => {
    for (const origin of [local, remote]) expect((await login(origin, { username, password: 'invalid-fixture-password' })).status).toBe(401);
    expect(recentAuthDiagnostics().at(-1)?.classification).toBe('password_rejected');
    const encoded = JSON.stringify(recentAuthDiagnostics());
    for (const secret of [password, username, 'invalid-fixture-password', 'passwordHash', 'hotelos_session']) expect(encoded).not.toContain(secret);
    expect(recentAuthDiagnostics().length).toBeLessThanOrEqual(20);
  });
  it('separates origin, validation and invalid-account rejection without exposing the reason to clients', async () => {
    expect((await login('https://untrusted.example/?credential=must-not-log')).status).toBe(403);
    expect(recentAuthDiagnostics().at(-1)).toMatchObject({ origin: 'untrusted', classification: 'origin_rejected' });
    expect(JSON.stringify(recentAuthDiagnostics())).not.toContain('must-not-log');
    expect((await login(local, { username: '!', password })).status).toBe(400);
    expect(recentAuthDiagnostics().at(-1)?.classification).toBe('invalid_input');
    expect((await login(remote, { username: 'missing_account', password })).status).toBe(401);
    expect(recentAuthDiagnostics().at(-1)?.classification).toBe('account_missing');
  });
  it('reports a broken stored verifier as 503, never as an incorrect password', async () => {
    const user = await setup.db.user.findUniqueOrThrow({ where: { username } });
    try {
      await setup.db.user.update({ where: { id: user.id }, data: { passwordHash: 'invalid-test-verifier' } });
      const response = await login(remote); expect(response.status).toBe(503);
      expect(JSON.stringify(await response.json())).not.toContain('Login yoki parol noto‘g‘ri');
      expect(recentAuthDiagnostics().at(-1)?.classification).toBe('verifier_unavailable');
    } finally { await setup.db.user.update({ where: { id: user.id }, data: { passwordHash: user.passwordHash } }); }
  });
});
