import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { roomInventory } from '../prisma/room-inventory';
import { DEFAULT_CHECKOUT_HOUR, hotelDate, moneySchema } from '../packages/shared/src';

describe('confirmed room inventory', () => {
  it('contains exactly 22 distinct numbered rooms', () => {
    expect(roomInventory.map(r => r.number)).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
  });
  it('has 21 sellable rooms and 41 guest beds', () => {
    const sellable = roomInventory.filter(r => r.sellable);
    expect(sellable).toHaveLength(21);
    expect(sellable.reduce((sum, r) => sum + r.capacity, 0)).toBe(41);
  });
  it('excludes room 9 from guest accommodation', () => {
    expect(roomInventory.find(r => r.number === 9)).toMatchObject({ sellable: false, category: 'STAFF_ONLY', capacity: 0 });
  });
  it('preserves the confirmed floor and capacity assignments', () => {
    expect(roomInventory.filter(r => r.floor === 1)).toHaveLength(14);
    expect(roomInventory.filter(r => r.category === 'LUX_TRIPLE').map(r => r.number)).toEqual([15, 16, 17, 18, 21]);
    expect(roomInventory.filter(r => r.bedType === 'DOUBLE').map(r => r.number)).toEqual([19, 20, 22]);
    expect(roomInventory.filter(r => r.category === 'STANDARD_SINGLE').map(r => r.number)).toEqual([8, 10, 11, 12, 13, 14]);
  });
});

describe('hotel-wide accounting and local date rules', () => {
  it('ships the custom constraints in the versioned migration', async () => {
    const migration = await readFile('prisma/migrations/20261111090000_foundation/migration.sql', 'utf8');
    const constraints = await readFile('prisma/constraints.sql', 'utf8');
    expect(migration.endsWith(constraints)).toBe(true);
  });
  it('uses Tashkent date at the UTC midnight boundary', () => {
    expect(hotelDate(new Date('2026-11-10T19:00:00Z'))).toBe('2026-11-11');
    expect(hotelDate(new Date('2026-11-10T18:59:59Z'))).toBe('2026-11-10');
    expect(DEFAULT_CHECKOUT_HOUR).toBe(12);
  });
  it('parses money without floating point loss', () => {
    expect(moneySchema.parse('9007199254740993')).toBe(9007199254740993n);
    expect(moneySchema.safeParse('12.5').success).toBe(false);
    expect(moneySchema.safeParse('-1').success).toBe(false);
    expect(moneySchema.safeParse('9223372036854775808').success).toBe(false);
  });
});
