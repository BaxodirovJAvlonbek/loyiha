import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertDemoDatabaseURL, exactTunnelOrigin, isolatedEnvironment, protectedTunnelArguments, allowedEmail } from '../../scripts/demo/safety.mjs';
import { authenticationRedirect } from '../../scripts/demo/edge-probe.mjs';
const config = { databasePassword: 'a'.repeat(64), installId: 'test-installation', adminPassword: 'b'.repeat(48), loginPassword: 'Demo-' + 'c'.repeat(24), emptyEnvPath: 'test-empty.env', origin: 'https://synthetic-demo-123.trycloudflare.com' };
test('demo database URL can never select production port, user, host or database', () => {
  assert.equal(assertDemoDatabaseURL('postgresql://hotelos_demo:fake@127.0.0.1:55432/hotelos_demo').port, '55432');
  for (const value of ['postgresql://hotelos_demo:fake@127.0.0.1:5432/hotelos_demo', 'postgresql://postgres:fake@127.0.0.1:55432/hotelos_demo', 'postgresql://hotelos_demo:fake@localhost:55432/hotelos_demo', 'postgresql://hotelos_demo:fake@127.0.0.1:55432/hotelos', 'postgresql://hotelos_demo:fake@127.0.0.1:55432/hotelos_demo?schema=other']) assert.throws(() => assertDemoDatabaseURL(value));
});
test('only one canonical dynamic Quick Tunnel HTTPS origin is accepted', () => {
  assert.equal(exactTunnelOrigin(config.origin), config.origin);
  for (const value of ['http://demo.trycloudflare.com', 'https://*.trycloudflare.com', 'https://demo.trycloudflare.com.evil.invalid', 'https://demo.trycloudflare.com/', 'https://demo.trycloudflare.com:443', 'https://demo.trycloudflare.com?secret=test', 'https://demo.trycloudflare.com#x', 'https://name:password@demo.trycloudflare.com', 'https://trycloudflare.com', 'https://localhost']) assert.throws(() => exactTunnelOrigin(value));
});
test('production credentials, worker variables, proxy config and NODE_OPTIONS are not inherited', () => {
  const env = isolatedEnvironment(config, { PATH: 'system-path', DATABASE_URL: 'PRODUCTION_DATABASE', TELEGRAM_BOT_TOKEN: 'PRODUCTION_TOKEN', INTERNAL_WORKER_SECRET: 'PRODUCTION_SECRET', REDIS_URL: 'PRODUCTION_REDIS', NODE_OPTIONS: '--require unsafe.js', TUNNEL_TOKEN: 'PRODUCTION_TUNNEL', WEB_ORIGINS: '*' });
  assert.equal(env.PATH, 'system-path'); assert.equal(env.HOTELOS_DEMO, '1'); assert.equal(env.TELEGRAM_BOT_TOKEN, ''); assert.equal(env.INTERNAL_WORKER_SECRET, ''); assert.equal(env.REDIS_URL, ''); assert.equal(env.NODE_OPTIONS, undefined); assert.equal(env.TUNNEL_TOKEN, undefined);
  assert.ok(!JSON.stringify(env).includes('PRODUCTION_')); assert.ok(!env.WEB_ORIGINS.includes('*')); assert.ok(env.WEB_ORIGINS.includes(config.origin)); assertDemoDatabaseURL(env.DATABASE_URL);
});
test('connector arguments always protect only the intended demo port and exact approved email', () => {
  const args = protectedTunnelArguments(); assert.equal(args[args.indexOf('--allowed-mail') + 1], allowedEmail); assert.equal(allowedEmail, 'oromhotel44@gmail.com'); assert.equal(args[args.indexOf('--url') + 1], 'http://127.0.0.1:8089'); assert.ok(!args.join(' ').includes('*')); assert.ok(!args.join(' ').includes('3000'));
});
test('only the observed exact Cloudflare email authorization redirect is accepted', () => {
  assert.ok(authenticationRedirect('https://login.trycloudflare.com/authorize?state=fixture', config.origin));
  for (const target of ['https://evil.invalid/authorize', 'http://login.trycloudflare.com/authorize', 'https://login.trycloudflare.com.evil.invalid/authorize', 'https://login.trycloudflare.com/other', 'https://user:pass@login.trycloudflare.com/authorize']) assert.equal(authenticationRedirect(target, config.origin), false);
});
