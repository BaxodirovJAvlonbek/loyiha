export type ReportRoom = { room: number; guests: number; floor?: number; plannedCheckOut?: string };
export type StaffReport = { date: string; snapshotAt: Date | string; delayed: boolean; guestCount: number; occupiedRooms: number; rooms: ReportRoom[]; plannedFull: ReportRoom[]; continuing: ReportRoom[]; fullCleaning: { room: { number: number }; status: string }[]; lightCleaning: { room: { number: number }; status: string }[]; blocked: unknown[]; historicalDetailsAvailable: boolean };
const time = (value: Date | string) => new Intl.DateTimeFormat('uz-Latn-UZ', { timeZone: 'Asia/Tashkent', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
export function housekeeperMessage(report: StaffReport, official = false) {
  const roomNames = (tasks: StaffReport['fullCleaning']) => tasks.map(task => `${task.room.number}-xona · ${task.status === 'PENDING' ? 'Kutilmoqda' : 'Bajarilmoqda'}`).join('\n') || 'Yo‘q';
  return `☀️ Xayrli tong!\n📅 Sana: ${report.date}\n👥 Jami mehmonlar: ${report.guestCount}\n🏨 Band xonalar: ${report.occupiedRooms}\n${report.rooms.map(room => `${room.room}-xona — ${room.guests} kishi${room.plannedCheckOut ? ` · Ketish: ${time(room.plannedCheckOut)}` : ''}`).join('\n') || 'Band xona yo‘q'}\n\n🔴 To‘liq tozalash rejalashtirilgan — mehmon ketishi kutilmoqda\n${report.plannedFull.map(room => `${room.room}-xona — ${room.guests} kishi · hali band\nKetish vaqti: ${time(room.plannedCheckOut!)}`).join('\n') || 'Yo‘q'}\n\n🔴 To‘liq tozalash kerak\n${roomNames(report.fullCleaning)}\n\n🟡 Yengil tozalash\n${report.continuing.map(room => `${room.room}-xona — ${room.guests} kishi`).join('\n') || 'Yo‘q'}\nBiriktirilgan yengil vazifalar:\n${roomNames(report.lightCleaning)}\n\n📋 Jami: rejalashtirilgan to‘liq ${report.plannedFull.length}; bajarishga tayyor to‘liq ${report.fullCleaning.length}; davom etadigan xonalar ${report.continuing.length}; biriktirilgan yengil ${report.lightCleaning.length}.\n${report.blocked.length ? `Cheklangan biriktirilgan vazifalar: ${report.blocked.length}. /today orqali sababini tekshiring.\n` : ''}${!report.historicalDetailsAvailable ? 'Tarixiy ketish tafsilotlari qayd etilmagan.\n' : ''}Hisoblangan: ${time(report.snapshotAt)}\n${official ? `Reja: 04:00 Asia/Tashkent${report.delayed ? ' · kechiktirilgan' : ''}. Mehmonlar soni oshpaz bilan bir xil saqlangan hisobotdan.\n` : 'Joriy hisob; saqlangan 04:00 hisobotini almashtirmaydi.\n'}Vazifalar joriy holat va shaxsiy biriktirish bo‘yicha. Ro‘yxat maʼlumotlari; bino bandligi tekshiruvi emas.`;
}

// Telegram limits text to 4096 UTF-16 units. Prefer newline boundaries and never
// split a surrogate pair; multipart retry can repeat a remotely accepted prefix.
export function telegramChunks(text: string, limit = 3500): string[] {
  const chunks: string[] = [];
  while (text.length > limit) {
    let end = text.lastIndexOf('\n', limit);
    if (end < limit / 2) end = limit;
    if (/[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
    chunks.push(text.slice(0, end)); text = text.slice(end).replace(/^\n/, '');
  }
  if (text) chunks.push(text);
  return chunks;
}
