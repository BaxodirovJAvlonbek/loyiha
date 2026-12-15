import { ConflictException, Inject, Injectable, BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import sharp from 'sharp';
import { z } from 'zod';
import { Database } from './database';
import { staff, managerRoles } from './staff-access';
import { parse } from './validation';

const text = (max: number) => z.string().trim().max(max);
export const hotelProfileSchema = z.object({
  name: text(200).min(2), legalName: text(200).default(''), address: text(500).min(5), phone: text(50).min(5),
  email: z.union([z.email().max(200), z.literal('')]).default(''),
  website: z.union([z.url().refine(value => /^https?:\/\//.test(value)), z.literal('')]).default(''),
  registration: text(200).default(''), receiptFooter: text(1000).default(''),
  receiptWidthMm: z.number().int().min(58).max(100).default(80), bilingual: z.boolean().default(true),
}).strict();
export type HotelProfile = z.infer<typeof hotelProfileSchema> & { logoDataUrl?: string };
export const operationalDefaults = { timezone: 'Asia/Tashkent', currency: 'UZS', checkout: '12:00', breakfast: '04:00', housekeeping: '04:00' };
export async function savedProfile(tx: Prisma.TransactionClient): Promise<HotelProfile | null> {
  const saved = await tx.setting.findUnique({ where: { key: 'hotelProfile' } });
  if (!saved) return null;
  return saved.value as unknown as HotelProfile;
}
@Injectable()
export class HotelSettingsService {
  constructor(@Inject(Database) private readonly db: Database) {}
  async get(actorId: string) { await staff(this.db, actorId, managerRoles); return { profile: await savedProfile(this.db), defaults: operationalDefaults }; }
  async update(body: unknown, actorId: string) {
    const profile = parse(hotelProfileSchema, body);
    return this.db.$transaction(async tx => {
      await staff(tx, actorId, ['ADMIN'], true);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(650023)::text`;
      const old = await savedProfile(tx);
      const value = { ...profile, ...(old?.logoDataUrl ? { logoDataUrl: old.logoDataUrl } : {}) };
      await tx.setting.upsert({ where: { key: 'hotelProfile' }, create: { key: 'hotelProfile', value }, update: { value } });
      await tx.auditLog.create({ data: { actorId, action: 'HOTEL_SETTINGS_UPDATED', entityType: 'Setting', entityId: 'hotelProfile' } });
      return { profile: value, defaults: operationalDefaults };
    });
  }
  async logo(body: unknown, actorId: string) {
    await staff(this.db, actorId, ['ADMIN']);
    const { dataUrl } = parse(z.object({ dataUrl: z.string().max(180000).nullable() }).strict(), body);
    let logoDataUrl: string | undefined;
    if (dataUrl) {
      const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
      if (!match) throw new BadRequestException('Faqat PNG yoki JPEG rasm qabul qilinadi');
      const bytes = Buffer.from(match[2]!, 'base64');
      if (bytes.length > 131072 || bytes.toString('base64') !== match[2]) throw new BadRequestException('Rasm 128 KB dan oshmasin');
      try {
        const image = sharp(bytes, { limitInputPixels: 4194304 });
        const metadata = await image.metadata();
        if (!['png', 'jpeg'].includes(metadata.format ?? '') || metadata.format !== (match[1] === 'jpeg' ? 'jpeg' : 'png') || (metadata.pages ?? 1) !== 1) throw new Error('Invalid image');
        const clean = await image.rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
        if (clean.length > 262144) throw new Error('Image too large');
        logoDataUrl = `data:image/png;base64,${clean.toString('base64')}`;
      } catch { throw new BadRequestException('Rasm buzilgan, juda katta yoki qo‘llab-quvvatlanmaydi'); }
    }
    return this.db.$transaction(async tx => {
      await staff(tx, actorId, ['ADMIN'], true);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(650023)::text`;
      const profile = await savedProfile(tx);
      if (!profile) throw new ConflictException('Avval mehmonxona rekvizitlarini saqlang');
      const { logoDataUrl: _old, ...rest } = profile;
      void _old;
      const value = { ...rest, ...(logoDataUrl ? { logoDataUrl } : {}) };
      await tx.setting.update({ where: { key: 'hotelProfile' }, data: { value } });
      await tx.auditLog.create({ data: { actorId, action: 'HOTEL_LOGO_UPDATED', entityType: 'Setting', entityId: 'hotelProfile', metadata: { hasLogo: Boolean(logoDataUrl) } } });
      return { profile: value, defaults: operationalDefaults };
    });
  }
}
