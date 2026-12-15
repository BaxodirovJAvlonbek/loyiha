import { Inject, Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { Database } from './database';
import { staff } from './staff-access';
import { pageSchema, parse } from './validation';

export const auditActions: Record<string, string> = {
  ROOM_TARIFF_UPDATED: 'Xona tarifi yangilandi',
  AUTH_LOGIN: 'Tizimga kirish', AUTH_LOGOUT: 'Tizimdan chiqish', USER_CREATED: 'Xodim yaratildi', USER_UPDATED: 'Xodim yangilandi',
  ADMIN_BOOTSTRAPPED: 'Birinchi administrator yaratildi',
  GUEST_CREATED: 'Mehmon ro‘yxatga olindi', GUEST_UPDATED: 'Mehmon yangilandi', ROOM_UPDATED: 'Xona yangilandi', STAY_CHECKED_IN: 'Joylashtirish', STAY_UPDATED: 'Yashash yangilandi', STAY_CHECKED_OUT: 'Ketish tasdiqlandi', PAYMENT_RECORDED: 'To‘lov qayd etildi',
  CLEANING_CREATED: 'Tozalash vazifasi yaratildi', CLEANING_ASSIGNED: 'Vazifa biriktirildi', CLEANING_STARTED: 'Tozalash boshlandi', CLEANING_COMPLETED: 'Tozalash tugallandi', CLEANING_CANCELLED: 'Vazifa bekor qilindi', CLEANING_REOPENED: 'Vazifa qayta ochildi', CLEANING_INSPECTED: 'Tekshiruv tasdiqlandi',
  CHECKOUT_REPORT_CREATED: 'Ketish bildirildi', CHECKOUT_REPORT_REJECTED: 'Ketish xabari rad etildi', CHECKOUT_REPORT_CONFIRMED: 'Ketish xabari tasdiqlandi',
  TELEGRAM_CODE_CREATED: 'Telegram kodi yaratildi', TELEGRAM_LINKED: 'Telegram ulandi', TELEGRAM_REVOKED: 'Telegram bekor qilindi', TELEGRAM_LOGOUT: 'Telegramdan chiqildi', INSPECTION_POLICY_UPDATED: 'Tekshiruv tartibi yangilandi',
  HOTEL_SETTINGS_UPDATED: 'Mehmonxona rekvizitlari yangilandi', HOTEL_LOGO_UPDATED: 'Logotip yangilandi', DOCUMENT_ISSUED: 'Hujjat chiqarildi', DOCUMENT_REISSUED: 'Hujjat qayta chiqarildi', DOCUMENT_ACCESSED: 'Hujjat ochildi', DOCUMENT_PRINTED: 'Chop etish nusxasi ochildi',
};
const entities = ['User', 'Guest', 'Room', 'Stay', 'Payment', 'CleaningTask', 'CheckoutReport', 'Setting', 'Document'];
const inputSchema = pageSchema.extend({ actorId: z.uuid().optional(), role: z.enum(Role).optional(), action: z.string().max(100).optional(), entityType: z.string().max(100).optional(), entityId: z.string().max(100).optional(), from: z.iso.date().optional(), to: z.iso.date().optional(), sort: z.enum(['createdAt', 'action']).default('createdAt') });
// Never return arbitrary stored metadata. Old/imported events may contain secrets.
export function safeAuditMetadata(value: unknown) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const output: Record<string, unknown> = {};
  for (const key of ['previousNightlyRate', 'nightlyRate']) if (typeof input[key] === 'string' && /^\d{1,16}$/.test(input[key])) output[key] = input[key];
  if (['BULK', 'INDIVIDUAL'].includes(String(input.operation))) output.operation = input.operation;
  if (Number.isInteger(input.roomNumber) && Number(input.roomNumber) >= 1 && Number(input.roomNumber) <= 22) output.roomNumber = input.roomNumber;
  for (const key of ['roomId', 'stayId', 'cleaningTaskId', 'assignedToId', 'previousAssignedToId', 'replacesId']) if (typeof input[key] === 'string' && z.uuid().safeParse(input[key]).success) output[key] = input[key];
  for (const key of ['acknowledgedUnpaid', 'inspectionEnabled', 'hasLogo', 'enabled']) if (typeof input[key] === 'boolean') output[key] = input[key];
  if (['FULL_CLEANING', 'LIGHT_CLEANING', 'DEPARTURE', 'PAYMENT_RECEIPT', 'PAYMENT_SUMMARY'].includes(String(input.type))) output.type = input.type;
  if (['MANUAL', 'AWAITING_CHECKOUT', 'FULL_CLEANING_PRIORITY'].includes(String(input.reason))) output.reason = input.reason;
  return output;
}
@Injectable()
export class AuditService {
  constructor(@Inject(Database) private readonly db: Database) {}
  async facets(actorId: string) {
    await staff(this.db, actorId, ['ADMIN']);
    return { actors: await this.db.user.findMany({ select: { id: true, username: true }, orderBy: { username: 'asc' }, take: 500 }), actions: auditActions, entities };
  }
  async list(query: unknown, actorId: string) {
    await staff(this.db, actorId, ['ADMIN']);
    const input = parse(inputSchema, query);
    const where: Prisma.AuditLogWhereInput = { actorId: input.actorId, actorRole: input.role, action: input.action, entityType: input.entityType, entityId: input.entityId,
      createdAt: { gte: input.from ? new Date(`${input.from}T00:00:00+05:00`) : undefined, lt: input.to ? new Date(Date.parse(`${input.to}T00:00:00+05:00`) + 86400000) : undefined },
      ...(input.search ? { OR: [{ actor: { username: { contains: input.search, mode: 'insensitive' } } }, { action: { in: Object.entries(auditActions).filter(([, label]) => label.toLocaleLowerCase().includes(input.search.toLocaleLowerCase())).map(([action]) => action) } }] } : {}),
    };
    return this.db.$transaction(async tx => {
      const items = (await tx.auditLog.findMany({ where, include: { actor: { select: { username: true, employeeProfile: { select: { displayName: true } } } } }, orderBy: [{ [input.sort]: input.direction }, { id: 'asc' }], skip: (input.page - 1) * input.pageSize, take: input.pageSize })).map(row => ({
        id: row.id, createdAt: row.createdAt, actor: row.actor, actorRole: row.actorRole,
        action: auditActions[row.action] ? row.action : 'OTHER', actionLabel: auditActions[row.action] ?? 'Boshqa amal',
        entityType: entities.includes(row.entityType) ? row.entityType : 'Boshqa',
        entityId: z.uuid().safeParse(row.entityId).success || ['hotelProfile', 'inspectionEnabled'].includes(row.entityId) ? row.entityId : 'Yashirilgan havola',
        summary: safeAuditMetadata(row.metadata), result: 'Qayd etilgan',
      }));
      return { items, total: await tx.auditLog.count({ where }), page: input.page, pageSize: input.pageSize };
    }, { isolationLevel: 'RepeatableRead' });
  }
}
