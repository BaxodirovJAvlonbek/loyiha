import { randomBytes, createHash } from 'node:crypto';
import { ConflictException, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { Database } from './database';
import { staff } from './staff-access';
import { parse } from './validation';

export const telegramId = (value: unknown) => BigInt(parse(z.string().regex(/^[1-9]\d{0,15}$/).refine(value => BigInt(value) <= 9007199254740991n), value));
const digest = (code: string) => createHash('sha256').update(`hotelos-link:${code}`).digest('hex');
const eligible = ['HOUSEKEEPER', 'CHEF'] as const;
const safeLink = { id: true, active: true, role: true, telegramEnabled: true, telegramUserId: true, telegramVersion: true } as const;

@Injectable()
export class TelegramService {
  constructor(@Inject(Database) private readonly db: Database) {}
  async status(userId: string, actorId: string) {
    await staff(this.db, actorId, ['ADMIN']);
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: safeLink });
    const code = await this.db.telegramLinkCode.findFirst({ where: { userId, usedAt: null, revokedAt: null }, select: { expiresAt: true }, orderBy: { createdAt: 'desc' } });
    return { userId, linked: user.telegramUserId !== null, enabled: user.telegramEnabled, eligible: user.active && eligible.includes(user.role as typeof eligible[number]), codeExpiresAt: code?.expiresAt ?? null };
  }
  async generate(userId: string, actorId: string, now = new Date()) {
    const code = randomBytes(20).toString('hex');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      await staff(tx, actorId, ['ADMIN'], true);
      await staff(tx, userId, [...eligible]);
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: safeLink });
      if (!user.telegramEnabled || user.telegramUserId) throw new ConflictException('Avval Telegram ruxsatini yoqing yoki mavjud ulanishni bekor qiling');
      await tx.telegramLinkCode.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
      const expiresAt = new Date(now.getTime() + 600000);
      await tx.telegramLinkCode.create({ data: { userId, codeHash: digest(code), expiresAt } });
      await tx.auditLog.create({ data: { actorId, action: 'TELEGRAM_CODE_CREATED', entityType: 'User', entityId: userId } });
      return { code, expiresAt };
    });
  }
  async revoke(userId: string, actorId: string, enabled?: boolean) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      await staff(tx, actorId, ['ADMIN'], true);
      await tx.user.update({ where: { id: userId }, data: { telegramUserId: null, telegramVersion: { increment: 1 }, ...(enabled === undefined ? {} : { telegramEnabled: enabled }) } });
      await tx.telegramLinkCode.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId, action: 'TELEGRAM_REVOKED', entityType: 'User', entityId: userId, metadata: { ...(enabled === undefined ? {} : { enabled }) } } });
      return { linked: false };
    });
  }
  async link(id: bigint, input: string, now = new Date()) {
    // Invalid attempts commit before code validation; failures cannot roll back the rate limit.
    await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`telegram:${id}`},0))::text`;
      const previous = await tx.telegramAttempt.findUnique({ where: { telegramUserId: id } });
      const current = previous && now.getTime() - previous.windowAt.getTime() < 600000;
      if (current && previous.attempts >= 5) throw new ForbiddenException('Urinishlar ko‘p. 10 daqiqadan keyin qayta urinib ko‘ring');
      await tx.telegramAttempt.upsert({ where: { telegramUserId: id }, create: { telegramUserId: id, windowAt: now, attempts: 1 }, update: current ? { attempts: { increment: 1 } } : { windowAt: now, attempts: 1 } });
    });
    if (!/^[a-f0-9]{40}$/.test(input)) throw new UnauthorizedException('Kod noto‘g‘ri yoki muddati tugagan');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`telegram:${id}`},0))::text`;
      const reference = await tx.telegramLinkCode.findUnique({ where: { codeHash: digest(input) }, select: { userId: true } });
      if (!reference) throw new UnauthorizedException('Kod noto‘g‘ri yoki muddati tugagan');
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${reference.userId}::uuid FOR UPDATE`;
      const code = await tx.telegramLinkCode.findUniqueOrThrow({ where: { codeHash: digest(input) } });
      await staff(tx, reference.userId, [...eligible]);
      const user = await tx.user.findUniqueOrThrow({ where: { id: reference.userId }, select: safeLink });
      if (!user.telegramEnabled || user.telegramUserId || code.usedAt || code.revokedAt || code.expiresAt <= now) throw new UnauthorizedException('Kod noto‘g‘ri yoki muddati tugagan');
      if (await tx.user.count({ where: { telegramUserId: id } })) throw new ConflictException('Telegram hisobi boshqa xodimga ulangan');
      await tx.user.update({ where: { id: user.id }, data: { telegramUserId: id, telegramVersion: { increment: 1 } } });
      await tx.telegramLinkCode.update({ where: { id: code.id }, data: { usedAt: now } });
      await tx.auditLog.create({ data: { actorId: user.id, action: 'TELEGRAM_LINKED', entityType: 'User', entityId: user.id } });
      return { role: user.role };
    });
  }
  async actor(id: bigint) {
    const user = await this.db.user.findUnique({ where: { telegramUserId: id }, select: safeLink });
    if (!user || !user.active || !user.telegramEnabled || !eligible.includes(user.role as typeof eligible[number])) throw new UnauthorizedException('Telegram ulanishi faol emas. Administrator bergan kod bilan ulaning');
    return user;
  }
  async logout(id: bigint) {
    return this.db.$transaction(async tx => {
      const reference = await this.actor(id);
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${reference.id}::uuid FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: reference.id } });
      if (user.telegramUserId !== id) throw new UnauthorizedException('Ulanish bekor qilingan');
      await tx.user.update({ where: { id: user.id }, data: { telegramUserId: null, telegramVersion: { increment: 1 } } });
      await tx.telegramLinkCode.updateMany({ where: { userId: user.id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId: user.id, action: 'TELEGRAM_LOGOUT', entityType: 'User', entityId: user.id } });
      return { unlinked: true };
    });
  }
}
