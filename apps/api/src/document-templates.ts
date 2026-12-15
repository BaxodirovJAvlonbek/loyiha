import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import type { HotelProfile } from './hotel-settings';

export type DocumentSnapshot = {
  version: 1; number: string; type: 'DEPARTURE' | 'PAYMENT_RECEIPT' | 'PAYMENT_SUMMARY'; format: 'A4' | 'NARROW';
  issuedAt: string; issuedBy: string; hotel: HotelProfile; room: number; guest: string; nationality: string;
  checkIn: string; actualCheckOut: string | null; nights: number; guestCount: number;
  nightlyRate: string; totalAmount: string; paidAmount: string; remainingBalance: string; creditAmount: string;
  payment: { id: string; amount: string; method: string; transactionAt: string } | null;
  payments: { id: string; amount: string; method: string; transactionAt: string }[];
  replacesNumber: string | null;
};
export const documentNames = { DEPARTURE: 'Ketish varaqasi', PAYMENT_RECEIPT: 'To‘lov cheki', PAYMENT_SUMMARY: 'Yashash bo‘yicha to‘lovlar hisoboti' };
const dateTime = (value: string) => new Intl.DateTimeFormat('uz-Latn-UZ', { timeZone: 'Asia/Tashkent', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const money = (value: string) => `${BigInt(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so‘m`;
const method = (value: string) => value === 'CASH' ? 'Naqd' : 'Plastik';
const escape = (value: unknown) => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
export function documentContent(s: DocumentSnapshot) {
  const bilingual = (uz: string, en: string) => s.hotel.bilingual ? `${uz} / ${en}` : uz;
  const rows: [string, string][] = [
    [bilingual('Hujjat raqami', 'Document number'), s.number], [bilingual('Berilgan sana', 'Issued at'), dateTime(s.issuedAt)],
    [bilingual('Mehmon', 'Guest'), s.guest], [bilingual('Xona', 'Room'), String(s.room)],
    [bilingual('Kelish', 'Actual check-in'), dateTime(s.checkIn)],
    [bilingual('Haqiqiy ketish', 'Actual checkout'), s.actualCheckOut ? dateTime(s.actualCheckOut) : 'Hali tasdiqlanmagan'],
  ];
  if (s.type === 'DEPARTURE') rows.push([bilingual('Fuqaroligi', 'Nationality'), s.nationality], [bilingual('Yashash kechalari', 'Nights stayed'), String(s.nights)], [bilingual('Ro‘yxatdagi mehmonlar', 'Registered guests'), String(s.guestCount)]);
  else {
    if (s.payment) rows.push(['Ushbu tranzaksiya uchun qabul qilingan summa', money(s.payment.amount)], ['To‘lov usuli', method(s.payment.method)], ['Tranzaksiya raqami', s.payment.id], ['To‘langan vaqt', dateTime(s.payment.transactionAt)]);
    rows.push(['Bir tun narxi', money(s.nightlyRate)], ['Yashash jami', money(s.totalAmount)], ['Hisob bo‘yicha jami to‘langan', money(s.paidAmount)], ['Qolgan qarzdorlik', money(s.remainingBalance)]);
    if (s.creditAmount !== '0') rows.push(['Ortiqcha to‘lov', money(s.creditAmount)]);
  }
  rows.push([bilingual('Bergan xodim', 'Issued by'), s.issuedBy]);
  if (s.replacesNumber) rows.push(['Almashtirilgan hujjat', s.replacesNumber]);
  const disclaimer = s.type === 'DEPARTURE' ? 'Ushbu varaq mehmonxonada qayd etilgan yashash va tasdiqlangan ketishni ko‘rsatadi. Immigratsiya ro‘yxati, davlat tasdig‘i yoki huquqiy sertifikat emas.' : s.type === 'PAYMENT_RECEIPT' ? 'Bu hujjat ko‘rsatilgan bitta to‘lov qabul qilinganini tasdiqlaydi. Rasmiy fiskal chek emas. Qarzdorlik qabul qilingan to‘lov sifatida ko‘rsatilmaydi.' : 'Bu yashash bo‘yicha to‘lovlar hisoboti. Alohida tranzaksiya uchun to‘lov qabul qilinganini tasdiqlovchi chek yoki fiskal hujjat emas.';
  return { rows, disclaimer };
}
@Injectable()
export class PdfRendererService {
  private readonly regular = readFileSync(resolve(__dirname, '../assets/fonts/NotoSans-Regular.ttf'));
  private readonly bold = readFileSync(resolve(__dirname, '../assets/fonts/NotoSans-Bold.ttf'));
  html(s: DocumentSnapshot) {
    const { rows, disclaimer } = documentContent(s);
    const narrow = s.format === 'NARROW';
    const width = narrow ? `${s.hotel.receiptWidthMm}mm` : '210mm';
    return `<!doctype html><html lang="uz-Latn"><head><meta charset="utf-8"><title>${escape(s.number)}</title><style>
@font-face{font-family:Noto;src:url(data:font/ttf;base64,${this.regular.toString('base64')})}*{box-sizing:border-box}body{font-family:Noto,sans-serif;color:#111;margin:0 auto;padding:${narrow ? 5 : 18}mm;max-width:${width};font-size:${narrow ? 10 : 12}pt;line-height:1.5}h1{font-size:${narrow ? 15 : 22}pt;margin:24px 0 8px}h2{font-size:14pt;margin-top:24px}p{overflow-wrap:anywhere;margin:6px 0}img{max-width:140px;max-height:70px;object-fit:contain}dl{margin-top:24px}dl div{break-inside:avoid;border-bottom:1px solid #ccc;padding:10px 0}dt{font-size:9pt;color:#444}dd{margin:4px 0 0;overflow-wrap:anywhere}article{break-inside:avoid;padding:10px 0;border-bottom:1px solid #ccc}small{font-size:9pt}.signatures{margin-top:32px;min-height:80px;display:flex;justify-content:space-between;gap:20px}.signatures span{max-width:48%}@page{size:${narrow ? `${s.hotel.receiptWidthMm}mm 297mm` : 'A4 portrait'};margin:${narrow ? 5 : 18}mm}@media print{body{padding:0;max-width:none}h1,h2{break-after:avoid}header{break-inside:avoid}} </style></head><body><header>${s.hotel.logoDataUrl ? `<img src="${escape(s.hotel.logoDataUrl)}" alt="Mehmonxona logotipi">` : ''}<h2>${escape(s.hotel.name)}</h2>${[s.hotel.legalName, s.hotel.address, s.hotel.phone, s.hotel.email, s.hotel.website, s.hotel.registration].filter(Boolean).map(value => `<p>${escape(value)}</p>`).join('')}</header><h1>${escape(documentNames[s.type])}</h1>${s.type === 'DEPARTURE' && s.hotel.bilingual ? '<p>Hotel Stay / Departure Confirmation</p>' : ''}<dl>${rows.map(([key, value]) => `<div><dt>${escape(key)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>${s.type === 'PAYMENT_SUMMARY' ? `<h2>Qabul qilingan to‘lovlar</h2>${s.payments.length ? s.payments.map(payment => `<article>${escape(dateTime(payment.transactionAt))} · ${escape(method(payment.method))}<p>${escape(money(payment.amount))}</p><small>${escape(payment.id)}</small></article>`).join('') : '<p>Qabul qilingan to‘lov yo‘q.</p>'}` : ''}<p><small>${escape(disclaimer)}</small></p><div class="signatures"><span>Vakolatli xodim imzosi<br>__________________</span><span>Mehmonxona muhri uchun joy</span></div>${s.type !== 'DEPARTURE' && s.hotel.receiptFooter ? `<p>${escape(s.hotel.receiptFooter)}</p>` : ''}<p><small>${escape(s.number)} · Andoza 1.0 · Asia/Tashkent · UZS</small></p></body></html>`;
  }
  async render(s: DocumentSnapshot): Promise<Buffer> {
    const narrow = s.format === 'NARROW';
    const margin = narrow ? 14 : 50;
    const doc = new PDFDocument({ size: narrow ? [s.hotel.receiptWidthMm * 72 / 25.4, 841.89] : 'A4', margins: { top: margin, left: margin, right: margin, bottom: margin + 30 }, bufferPages: true,
      info: { Title: `${documentNames[s.type]} - ${s.number}`, Author: s.hotel.name, Creator: 'HotelOS document template 1.0', CreationDate: new Date(s.issuedAt), ModDate: new Date(s.issuedAt) } });
    const result = new Promise<Buffer>((resolve, reject) => { const chunks: Buffer[] = []; doc.on('data', (chunk: Buffer) => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
    try {
      doc.registerFont('Body', this.regular).registerFont('Bold', this.bold).font('Body').fontSize(narrow ? 9 : 10);
      if (s.hotel.logoDataUrl) { doc.image(Buffer.from(s.hotel.logoDataUrl.split(',')[1]!, 'base64'), doc.x, doc.y, { fit: [narrow ? 90 : 140, 55] }); doc.moveDown(5); }
      doc.font('Bold').fontSize(narrow ? 14 : 18).text(s.hotel.name).moveDown(0.4);
      doc.font('Body').fontSize(narrow ? 8 : 10);
      for (const value of [s.hotel.legalName, s.hotel.address, s.hotel.phone, s.hotel.email, s.hotel.website, s.hotel.registration].filter(Boolean)) doc.text(value);
      doc.moveDown(1.5).font('Bold').fontSize(narrow ? 14 : 20).text(documentNames[s.type]).moveDown(0.3);
      if (s.type === 'DEPARTURE' && s.hotel.bilingual) doc.font('Body').fontSize(11).text('Hotel Stay / Departure Confirmation').moveDown();
      const { rows, disclaimer } = documentContent(s);
      for (const [key, value] of rows) {
        doc.font('Body').fontSize(narrow ? 7.5 : 8.5);
        const labelHeight = doc.heightOfString(key);
        doc.fontSize(narrow ? 9 : 11);
        const needed = labelHeight + doc.heightOfString(value, { width: doc.page.width - margin * 2 }) + 20;
        if (doc.y + needed > doc.page.height - margin - 35) doc.addPage();
        doc.fontSize(narrow ? 7.5 : 8.5).fillColor('#555').text(key).fillColor('#111').fontSize(narrow ? 9 : 11).text(value).moveDown(0.8);
      }
      if (s.type === 'PAYMENT_SUMMARY') {
        doc.font('Bold').fontSize(12).text('Qabul qilingan to‘lovlar').moveDown();
        if (!s.payments.length) doc.font('Body').fontSize(10).text('Qabul qilingan to‘lov yo‘q.');
        for (const payment of s.payments) {
          if (doc.y > doc.page.height - margin - 85) doc.addPage();
          doc.font('Body').fontSize(narrow ? 8 : 10).text(`${dateTime(payment.transactionAt)} · ${method(payment.method)}`).text(money(payment.amount)).fontSize(7).text(payment.id).moveDown();
        }
      }
      doc.font('Body').fontSize(narrow ? 7 : 9).text(disclaimer).moveDown(2);
      if (doc.y > doc.page.height - margin - 100) doc.addPage();
      doc.fontSize(9).text('Vakolatli xodim imzosi').moveDown().text('_______________________').moveDown(2).text('Mehmonxona muhri uchun joy').moveDown(3);
      if (s.type !== 'DEPARTURE' && s.hotel.receiptFooter) doc.text(s.hotel.receiptFooter);
      const pages = doc.bufferedPageRange();
      for (let i = pages.start; i < pages.start + pages.count; i++) {
        doc.switchToPage(i); const bottom = doc.page.margins.bottom; doc.page.margins.bottom = 0;
        doc.font('Body').fontSize(narrow ? 6 : 8).fillColor('#555').text(`${s.number} · ${i + 1}/${pages.count}`, margin, doc.page.height - 26, { width: doc.page.width - margin * 2, align: 'center', lineBreak: false });
        doc.page.margins.bottom = bottom;
      }
      doc.end();
    } catch (error) { doc.destroy(error instanceof Error ? error : new Error('PDF rendering failed')); }
    return result;
  }
}
