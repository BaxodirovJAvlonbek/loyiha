import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloudDemoInstance, cloudTelegramConfig, verifyTelegramHeader, authorizeCloudWebhook } from '../apps/api/src/cloud-telegram-security';
import { CloudTelegramLedger } from '../apps/api/src/cloud-telegram-ledger';
import { testDatabase } from './support/database';
import type { Request } from 'express';

const env = {
  CLOUD_DEMO_TELEGRAM_ENABLED: '1', HOTELOS_CLOUD_RUNTIME: '1', K_SERVICE: 'orom-hotelos-demo',
  SQL_HOST: '/app/cloudsql/' + cloudDemoInstance, SQL_DB_NAME: 'cloud_sql_production_database',
  CLOUD_DEMO_BOT_ID: '999990001', CLOUD_DEMO_BOT_TOKEN: '999990001:' + 'A'.repeat(35), CLOUD_DEMO_WEBHOOK_SECRET: 'B'.repeat(48),
};
describe('isolated cloud Telegram security', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('is disabled by default and refuses local/other cloud identities', () => {
    expect(() => cloudTelegramConfig({})).toThrow();
    for (const field of ['HOTELOS_CLOUD_RUNTIME', 'K_SERVICE', 'SQL_HOST', 'SQL_DB_NAME']) {
      expect(() => cloudTelegramConfig({ ...env, [field]: 'unrelated' })).toThrow();
    }
    expect(cloudTelegramConfig(env).botId).toBe(env.CLOUD_DEMO_BOT_ID);
  });
  it('refuses mismatched bot credentials and weak/invalid webhook secrets', () => {
    expect(() => cloudTelegramConfig({ ...env, CLOUD_DEMO_BOT_ID: '123456' })).toThrow();
    for (const secret of ['', 'short', 'a'.repeat(257), ' '.repeat(40)]) expect(() => cloudTelegramConfig({ ...env, CLOUD_DEMO_WEBHOOK_SECRET: secret })).toThrow();
  });
  it('accepts only the exact secret header and rejects arrays', () => {
    expect(verifyTelegramHeader(env.CLOUD_DEMO_WEBHOOK_SECRET, env.CLOUD_DEMO_WEBHOOK_SECRET)).toBe(true);
    for (const supplied of [undefined, '', ['B'.repeat(48)], 'C'.repeat(48)]) expect(verifyTelegramHeader(env.CLOUD_DEMO_WEBHOOK_SECRET, supplied)).toBe(false);
  });
});

describe('cloud update ledger on disposable native PostgreSQL (not real Telegram)', () => {
  let setup: Awaited<ReturnType<typeof testDatabase>>;
  beforeAll(async () => { setup = await testDatabase(); }, 120000);
  afterAll(async () => { await setup?.close(); }, 60000);
  afterEach(() => vi.unstubAllEnvs());
  it('requires valid webhook header and synthetic marker before update processing', async () => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const request = { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': env.CLOUD_DEMO_WEBHOOK_SECRET } } as unknown as Request;
    await expect(authorizeCloudWebhook(setup.db, request)).rejects.toThrow();
    await setup.db.setting.create({ data: { key: 'syntheticDemo', value: { synthetic: true, instance: cloudDemoInstance } } });
    await expect(authorizeCloudWebhook(setup.db, request)).resolves.toBeUndefined();
    await expect(authorizeCloudWebhook(setup.db, { ...request, headers: {} } as Request)).rejects.toThrow();
    await setup.db.setting.update({ where: { key: 'syntheticDemo' }, data: { value: { synthetic: true, instance: 'wrong-instance' } } });
    await expect(authorizeCloudWebhook(setup.db, request)).rejects.toThrow();
  });
  it('admits only one concurrent duplicate and preserves receipt across service recreation', async () => {
    const ledger = new CloudTelegramLedger(setup.db);
    const claims = await Promise.all(Array.from({ length: 12 }, () => ledger.claim(env.CLOUD_DEMO_BOT_ID, 100)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    const receipt = claims.find(Boolean)!;
    await ledger.finish(receipt, 'DONE');
    expect(await new CloudTelegramLedger(setup.db).claim(env.CLOUD_DEMO_BOT_ID, 100)).toBeNull();
    const record = await setup.db.setting.findUniqueOrThrow({ where: { key: receipt.key } });
    expect(record.value).toMatchObject({ state: 'DONE' });
    expect(JSON.stringify(record.value)).not.toMatch(/password|token|message|chat|code/i);
  });
  it('does not replay crash/uncertain receipts; a fresh update can proceed', async () => {
    const ledger = new CloudTelegramLedger(setup.db);
    const receipt = (await ledger.claim(env.CLOUD_DEMO_BOT_ID, 101))!;
    expect(await new CloudTelegramLedger(setup.db).claim(env.CLOUD_DEMO_BOT_ID, 101)).toBeNull();
    await ledger.finish(receipt, 'UNCERTAIN');
    expect(await ledger.claim(env.CLOUD_DEMO_BOT_ID, 101)).toBeNull();
    expect(await ledger.claim(env.CLOUD_DEMO_BOT_ID, 102)).not.toBeNull();
  });
  it('cannot complete a receipt with an unrelated claim', async () => {
    const ledger = new CloudTelegramLedger(setup.db);
    const receipt = (await ledger.claim(env.CLOUD_DEMO_BOT_ID, 103))!;
    await expect(ledger.finish({ ...receipt, claim: 'unrelated' }, 'DONE')).rejects.toThrow();
    expect(await ledger.claim('888880001', 103)).not.toBeNull();
    await expect(ledger.claim(env.CLOUD_DEMO_BOT_ID, -1)).rejects.toThrow();
  });
});
