import { timingSafeEqual } from 'node:crypto';
import { NotFoundException, UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
import type { Request } from 'express';
import type { Database } from './database';

export const cloudDemoOrigin = 'https://orom-hotelos-demo-831916683267.asia-southeast1.run.app';
export const cloudDemoInstance = 'braided-bee-82bjt:asia-southeast1:ai-studio-06fb16f3';
export function cloudTelegramConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.CLOUD_DEMO_TELEGRAM_ENABLED !== '1') throw new NotFoundException();
  if (env.HOTELOS_CLOUD_RUNTIME !== '1' || env.K_SERVICE !== 'orom-hotelos-demo' ||
      !env.SQL_HOST?.startsWith('/app/cloudsql/') || !env.SQL_HOST.includes(cloudDemoInstance) ||
      env.SQL_DB_NAME !== 'cloud_sql_production_database') throw new ServiceUnavailableException('DEMO muhiti tasdiqlanmadi');
  const token = env.CLOUD_DEMO_BOT_TOKEN ?? '';
  const secret = env.CLOUD_DEMO_WEBHOOK_SECRET ?? '';
  const botId = env.CLOUD_DEMO_BOT_ID ?? '';
  if (!/^[1-9]\d{4,15}$/.test(botId) || !token.startsWith(botId + ':') ||
      !/^\d{5,16}:[A-Za-z0-9_-]{30,}$/.test(token) || !/^[A-Za-z0-9_-]{32,256}$/.test(secret)) {
    throw new ServiceUnavailableException('DEMO bot sozlamasi to‘liq emas');
  }
  return { token, secret, botId };
}
export function verifyTelegramHeader(expected: string, supplied: unknown) {
  return typeof supplied === 'string' && Buffer.byteLength(supplied) === Buffer.byteLength(expected) &&
    timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}
export async function authorizeCloudWebhook(db: Database, request: Request) {
  const config = cloudTelegramConfig();
  if (request.method !== 'POST' || !verifyTelegramHeader(config.secret, request.headers['x-telegram-bot-api-secret-token'])) {
    throw new UnauthorizedException('Webhook tasdiqlanmadi');
  }
  const marker = await db.setting.findUnique({ where: { key: 'syntheticDemo' } });
  const value = marker?.value;
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.synthetic !== true ||
      (value.instance !== undefined && value.instance !== cloudDemoInstance)) throw new ServiceUnavailableException('Sintetik DEMO talab qilinadi');
}
