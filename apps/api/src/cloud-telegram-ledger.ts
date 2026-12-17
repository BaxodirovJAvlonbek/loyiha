import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Database } from './database';

// Only cloud bootstrap registers this service. Existing Setting rows are untouched.
// No raw Telegram payload, linking code, chat text or credential is persisted here.
@Injectable()
export class CloudTelegramLedger {
  constructor(@Inject(Database) private readonly db: Database) {}
  async claim(botId: string, updateId: number, now = new Date()) {
    if (!/^[1-9]\d{4,15}$/.test(botId) || !Number.isSafeInteger(updateId) || updateId < 0) throw Error('Invalid update identity');
    const key = `cloudtg:${botId}:${updateId}`;
    const claim = randomUUID();
    const result = await this.db.setting.createMany({ data: [{ key, value: { state: 'PROCESSING', claim, receivedAt: now.toISOString() } }], skipDuplicates: true });
    return result.count === 1 ? { key, claim } : null;
  }
  async finish(receipt: { key: string; claim: string }, state: 'DONE' | 'UNCERTAIN') {
    const result = await this.db.setting.updateMany({ where: { key: receipt.key, value: { path: ['claim'], equals: receipt.claim } },
      data: { value: { state, claim: receipt.claim, finishedAt: new Date().toISOString() } } });
    if (result.count !== 1) throw Error('Update receipt unavailable');
  }
}
