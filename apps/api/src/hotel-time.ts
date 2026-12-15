export const hotelDate = (instant = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(instant);
export function hotelDay(instant = new Date()) {
  const date = hotelDate(instant);
  const start = new Date(`${date}T00:00:00+05:00`);
  return { date, start, end: new Date(start.getTime() + 86400000), serviceDate: new Date(`${date}T00:00:00Z`) };
}
export function remainingNights(departure: Date, now: Date) {
  return Math.max(0, Math.round((Date.parse(`${hotelDate(departure)}T00:00:00Z`) - Date.parse(`${hotelDate(now)}T00:00:00Z`)) / 86400000));
}
