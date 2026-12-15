import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException({
    message: 'Maʼlumotlarni tekshiring',
    issues: result.error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message })),
  });
  return result.data;
}
export const uuid = (value: string) => parse(z.uuid(), value);
export const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).default(''),
  direction: z.enum(['asc', 'desc']).default('asc'),
});
export const amountSchema = z.string().regex(/^\d{1,16}$/).transform(BigInt)
  .refine(value => value <= 1000000000000000n, 'Summa juda katta');
export const positiveRateSchema = z.string().regex(/^\d{1,16}$/).refine(value => /^\d{1,16}$/.test(value) && BigInt(value) > 0n && BigInt(value) <= 1000000000000000n, 'Musbat, ruxsat etilgan narx talab qilinadi');
