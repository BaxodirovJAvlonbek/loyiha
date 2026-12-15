import { createHash } from 'node:crypto';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Database } from './database';
import { staff, managerRoles } from './staff-access';
import { parse, pageSchema } from './validation';
import { lockRoomAndStay } from './operations';
import { savedProfile } from './hotel-settings';
import { billingForStay } from './accounting';
import { hotelDate } from './hotel-time';
import { PdfRendererService, type DocumentSnapshot } from './document-templates';

const inputSchema = z.object({ stayId: z.uuid(), type: z.enum(['DEPARTURE', 'PAYMENT_RECEIPT', 'PAYMENT_SUMMARY']), paymentId: z.uuid().optional(), guestId: z.uuid().optional(),
  format: z.enum(['A4', 'NARROW']).default('A4'), requestKey: z.uuid(), replacesId: z.uuid().optional(), reason: z.string().trim().min(5).max(500).optional(),
}).strict().refine(data => (data.type === 'PAYMENT_RECEIPT') === Boolean(data.paymentId), 'To‘lov cheki uchun bitta to‘lovni tanlang')
  .refine(data => data.type !== 'DEPARTURE' || data.format === 'A4', 'Ketish varaqasi A4 shaklida beriladi')
  .refine(data => Boolean(data.replacesId) === Boolean(data.reason), 'Almashtirish sababi va oldingi hujjatni kiriting');
const querySchema = pageSchema.extend({ stayId: z.uuid().optional(), room: z.coerce.number().int().min(1).max(22).optional(), type: z.enum(['DEPARTURE', 'PAYMENT_RECEIPT', 'PAYMENT_SUMMARY']).optional(),
  number: z.string().trim().max(100).optional(), from: z.iso.date().optional(), to: z.iso.date().optional(), sort: z.enum(['issuedAt', 'number']).default('issuedAt') });
const metadataSelect = { id: true, number: true, stayId: true, paymentId: true, type: true, issuedAt: true, issuedById: true, status: true, format: true, templateVersion: true, checksum: true, replacesId: true } as const;
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
@Injectable()
export class DocumentService {
  constructor(@Inject(Database) private readonly db: Database, @Inject(PdfRendererService) private readonly renderer: PdfRendererService) {}
  async issue(body: unknown, actorId: string) {
    const input = parse(inputSchema, body);
    const requestHash = digest(JSON.stringify(input));
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`document:${input.requestKey}`},0))::text`;
      await staff(tx, actorId, managerRoles, true);
      const previous = await tx.document.findUnique({ where: { requestKey: input.requestKey }, select: { ...metadataSelect, requestHash: true } });
      if (previous) {
        if (previous.requestHash !== requestHash || previous.issuedById !== actorId) throw new ConflictException('Takroriy so‘rov kaliti boshqa hujjatga tegishli');
        const { requestHash: _hash, ...metadata } = previous; void _hash; return { ...metadata, replayed: true };
      }
      const stay = await lockRoomAndStay(tx, input.stayId);
      if (stay.status === 'CANCELLED') throw new ConflictException('Bekor qilingan yashash uchun hujjat berilmaydi');
      if (input.type === 'DEPARTURE' && (stay.status !== 'CHECKED_OUT' || !stay.actualCheckOut)) throw new ConflictException('Avval haqiqiy ketishni tasdiqlang. Rejadagi sana haqiqiy ketish emas');
      await tx.$queryRaw`SELECT key FROM "Setting" WHERE key = 'hotelProfile' FOR SHARE`;
      const hotel = await savedProfile(tx);
      if (!hotel) throw new ConflictException('Hujjat chiqarishdan oldin administrator mehmonxona nomi, manzili va telefonini Sozlamalarda saqlashi kerak');
      const guests = await tx.stayGuest.findMany({ where: { stayId: stay.id }, include: { guest: { select: { id: true, firstName: true, middleName: true, lastName: true, nationality: true } } }, orderBy: [{ isPrimary: 'desc' }, { guestId: 'asc' }] });
      const person = input.guestId ? guests.find(item => item.guestId === input.guestId) : guests.find(item => item.isPrimary);
      if (!person) throw new ConflictException('Mehmon bu yashashda ro‘yxatga olinmagan');
      const payments = await tx.payment.findMany({ where: { stayId: stay.id, status: 'COMPLETED' }, orderBy: [{ transactionAt: 'asc' }, { id: 'asc' }], take: 1001 });
      if (payments.length > 1000) throw new ConflictException('Bu yashashda 1000 dan ortiq to‘lov bor. Hujjatni alohida tayyorlash kerak');
      const payment = input.paymentId ? payments.find(item => item.id === input.paymentId) : null;
      if (input.type === 'PAYMENT_RECEIPT' && !payment) throw new ConflictException('Yashashga tegishli yakunlangan to‘lov talab qilinadi');
      const replaced = input.replacesId ? await tx.document.findUnique({ where: { id: input.replacesId } }) : null;
      if (input.replacesId && (!replaced || !['ISSUED', 'LEGACY'].includes(replaced.status) || replaced.stayId !== stay.id || replaced.type !== input.type || replaced.paymentId !== (input.paymentId ?? null))) throw new ConflictException('Oldingi hujjat bu yashash yoki to‘lovga mos emas yoki almashtirilgan');
      const now = new Date(); const year = Number(hotelDate(now).slice(0, 4));
      const counter = await tx.$queryRaw<{ value: number }[]>`INSERT INTO "DocumentCounter" (year,value) VALUES (${year},1) ON CONFLICT (year) DO UPDATE SET value="DocumentCounter".value+1 RETURNING value`;
      const code = input.type === 'DEPARTURE' ? 'DEP' : input.type === 'PAYMENT_RECEIPT' ? 'RCPT' : 'SUM';
      const number = `${year}-${code}-${String(counter[0]!.value).padStart(6, '0')}`;
      const actor = await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { username: true, employeeProfile: { select: { displayName: true } } } });
      const amounts = await billingForStay(tx, stay.id, stay.totalAmount);
      const row = (item: typeof payments[number]) => ({ id: item.id, amount: item.amount.toString(), method: item.method, transactionAt: item.transactionAt.toISOString() });
      const snapshot: DocumentSnapshot = { version: 1, number, type: input.type, format: input.format, issuedAt: now.toISOString(), issuedBy: actor.employeeProfile?.displayName ?? actor.username,
        hotel, room: stay.room.number, guest: [person.guest.lastName, person.guest.firstName, person.guest.middleName].filter(Boolean).join(' '), nationality: person.guest.nationality,
        checkIn: stay.actualCheckIn.toISOString(), actualCheckOut: stay.actualCheckOut?.toISOString() ?? null,
        nights: stay.actualCheckOut ? Math.max(0, Math.round((Date.parse(hotelDate(stay.actualCheckOut)) - Date.parse(hotelDate(stay.actualCheckIn))) / 86400000)) : 0,
        guestCount: guests.length, nightlyRate: stay.nightlyRate.toString(), totalAmount: amounts.totalAmount.toString(), paidAmount: amounts.paidAmount.toString(), remainingBalance: amounts.remainingBalance.toString(), creditAmount: amounts.creditAmount.toString(),
        payment: payment ? row(payment) : null, payments: input.type === 'PAYMENT_SUMMARY' ? payments.map(row) : [], replacesNumber: replaced?.number ?? null };
      const pdf = await this.renderer.render(snapshot);
      if (pdf.length > 16777216 || !pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new ConflictException('PDF tayyorlanmadi. Qayta urinib ko‘ring');
      const document = await tx.document.create({ data: { number, stayId: stay.id, paymentId: input.paymentId, issuedById: actorId, type: input.type, format: input.format,
        requestKey: input.requestKey, requestHash, snapshot: snapshot as unknown as Prisma.InputJsonObject, pdfBytes: new Uint8Array(pdf), checksum: digest(pdf), printHtml: this.renderer.html(snapshot), replacesId: input.replacesId, replacementReason: input.reason }, select: metadataSelect });
      if (replaced) await tx.document.update({ where: { id: replaced.id }, data: { status: 'SUPERSEDED' } });
      await tx.auditLog.create({ data: { actorId, action: replaced ? 'DOCUMENT_REISSUED' : 'DOCUMENT_ISSUED', entityType: 'Document', entityId: document.id, metadata: { type: input.type, ...(replaced ? { replacesId: replaced.id } : {}) } } });
      return { ...document, replayed: false };
    }, { timeout: 30000 });
  }
  async list(query: unknown, actorId: string) {
    await staff(this.db, actorId, managerRoles);
    const input = parse(querySchema, query);
    const from = input.from ? new Date(`${input.from}T00:00:00+05:00`) : undefined;
    const to = input.to ? new Date(Date.parse(`${input.to}T00:00:00+05:00`) + 86400000) : undefined;
    if (from && to && from >= to) throw new ConflictException('Sana oralig‘ini tekshiring');
    const where: Prisma.DocumentWhereInput = { stayId: input.stayId, type: input.type, number: input.number ? { contains: input.number, mode: 'insensitive' } : undefined, issuedAt: { gte: from, lt: to },
      ...(input.room ? { snapshot: { path: ['room'], equals: input.room } } : {}),
      ...(input.search ? { OR: [{ snapshot: { path: ['guest'], string_contains: input.search, mode: 'insensitive' } }, { number: { contains: input.search, mode: 'insensitive' } }] } : {}),
    };
    return this.db.$transaction(async tx => {
      const rows = await tx.document.findMany({ where, select: { ...metadataSelect, snapshot: true }, orderBy: [{ [input.sort]: input.direction }, { id: 'asc' }], skip: (input.page - 1) * input.pageSize, take: input.pageSize });
      const items = rows.map(({ snapshot, ...row }) => { const data = snapshot as unknown as Partial<DocumentSnapshot>; return { ...row, guest: data.guest ?? 'Eski hujjat', room: data.room ?? null }; });
      return { items, total: await tx.document.count({ where }), page: input.page, pageSize: input.pageSize };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async detail(id: string, actorId: string) { await staff(this.db, actorId, managerRoles); return this.db.document.findUniqueOrThrow({ where: { id }, select: { ...metadataSelect, snapshot: true, replacementReason: true, replacedBy: { select: { id: true, number: true } } } }); }
  async file(id: string, actorId: string, print = false) {
    await staff(this.db, actorId, managerRoles);
    const doc = await this.db.document.findUnique({ where: { id }, select: { number: true, pdfBytes: true, printHtml: true, checksum: true } });
    if (!doc) throw new NotFoundException('Hujjat topilmadi');
    if (!doc.pdfBytes || !doc.printHtml) throw new ConflictException('Eski hujjatning PDF nusxasi saqlanmagan. Yangi nusxa chiqaring');
    await this.db.auditLog.create({ data: { actorId, action: print ? 'DOCUMENT_PRINTED' : 'DOCUMENT_ACCESSED', entityType: 'Document', entityId: id } });
    return doc;
  }
}
