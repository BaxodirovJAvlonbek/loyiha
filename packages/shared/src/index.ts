import { z } from 'zod';

export const HOTEL_TIMEZONE = 'Asia/Tashkent';
export const HOTEL_CURRENCY = 'UZS';
export const DEFAULT_CHECKOUT_HOUR = 12;
export const roles = ['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPER', 'CHEF'] as const;
export const roleSchema = z.enum(roles);
export type Role = z.infer<typeof roleSchema>;

export function hotelDate(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: HOTEL_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find(p => p.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

// Sums are integer UZS; API boundaries must serialize database BigInts as strings.
export const moneySchema = z.string().regex(/^\d{1,19}$/).transform(value => BigInt(value))
  .refine(value => value <= 9223372036854775807n, 'Summa juda katta');

export * from './telegram-reports';
