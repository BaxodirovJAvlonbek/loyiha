import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { roomInventory } from '../prisma/room-inventory';
import { testDatabase } from './support/database';

interface Database {
  exec(sql: string): Promise<unknown>;
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  close(): Promise<unknown>;
}

function constraintsSuite(name: string, open: () => Promise<Database>, initialize: boolean) {
  describe(name, () => {
    let db: Database;
    let roomId: string;
    let userId: string;

    beforeAll(async () => {
      db = await open();
      if (initialize) {
        await db.exec(await readFile('prisma/migrations/20261111090000_foundation/migration.sql', 'utf8'));
      }
    }, 60000);
    afterAll(async () => { if (db) await db.close(); });
    beforeEach(async () => {
      await db.exec('BEGIN');
      roomId = randomUUID();
      userId = randomUUID();
      await db.query(`INSERT INTO "Room" ("id","number","floor","category","capacity","updatedAt")
        VALUES ($1,9001,1,'STANDARD_DOUBLE',2,NOW())`, [roomId]);
      await db.query(`INSERT INTO "User" ("id","username","passwordHash","role","updatedAt")
        VALUES ($1,$2,'not-a-login-hash','RECEPTIONIST',NOW())`, [userId, userId]);
    });
    afterEach(async () => { await db.exec('ROLLBACK'); });

    async function stay(targetRoom = roomId, people = 1) {
      const id = randomUUID();
      await db.query(`INSERT INTO "Stay" ("id","roomId","plannedCheckIn","actualCheckIn","plannedCheckOut","nightlyRate","totalAmount","updatedAt")
        VALUES ($1,$2,NOW(),NOW(),NOW()+INTERVAL '1 day',100000,100000,NOW())`, [id, targetRoom]);
      for (let i = 0; i < people; i++) {
        const guestId = randomUUID();
        await db.query(`INSERT INTO "Guest" ("id","firstName","lastName","passportSeries","passportNumber","nationality","updatedAt")
          VALUES ($1,'Test','Guest','TEST',$2,'UZ',NOW())`, [guestId, guestId.replaceAll('-', '').slice(0, 30)]);
        await db.query(`INSERT INTO "StayGuest" ("stayId","guestId","isPrimary") VALUES ($1,$2,$3)`, [id, guestId, i === 0]);
      }
      return id;
    }
    const validate = () => db.exec('SET CONSTRAINTS ALL IMMEDIATE');

    it('accepts the exact inventory and preserves independent room states', async () => {
      for (const room of roomInventory) {
        await db.query(`INSERT INTO "Room" ("id","number","floor","category","capacity","sellable","bedType","updatedAt")
          VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())`, [randomUUID(), room.number, room.floor, room.category, room.capacity, room.sellable, room.bedType]);
      }
      const { rows } = await db.query(`SELECT COUNT(*)::int AS count, SUM("capacity")::int AS capacity
        FROM "Room" WHERE "number" BETWEEN 1 AND 22`);
      expect(rows[0]).toEqual({ count: 22, capacity: 41 });
      await validate();
    });
    it('accepts an active stay with a primary guest', async () => {
      await stay();
      await validate();
    });
    it('rejects an active stay with no registered guest', async () => {
      await stay(roomId, 0);
      await expect(validate()).rejects.toThrow(/primary guest/);
    });
    it('rejects over-capacity check-in at transaction validation', async () => {
      await stay(roomId, 3);
      await expect(validate()).rejects.toThrow(/capacity/);
    });
    it('rejects active stays in the staff room', async () => {
      await db.query(`UPDATE "Room" SET "category"='STAFF_ONLY',"capacity"=0,"sellable"=false WHERE "id"=$1`, [roomId]);
      await stay();
      await expect(validate()).rejects.toThrow(/sellable guest room/);
    });
    it('rejects a second active stay in the same room', async () => {
      await stay();
      await expect(stay()).rejects.toThrow(/Stay_one_active_room/);
    });
    it('rejects lowering room capacity below active guest count', async () => {
      await stay(roomId, 2);
      await db.query(`UPDATE "Room" SET "capacity"=1 WHERE "id"=$1`, [roomId]);
      await expect(validate()).rejects.toThrow(/capacity/);
    });
    it('preserves an active stay past planned noon checkout', async () => {
      const id = await stay();
      await db.query(`UPDATE "Stay" SET "plannedCheckIn"=NOW()-INTERVAL '2 days',
        "plannedCheckOut"=NOW()-INTERVAL '1 day' WHERE "id"=$1`, [id]);
      await validate();
      const { rows } = await db.query(`SELECT "status","actualCheckOut" FROM "Stay" WHERE "id"=$1`, [id]);
      expect(rows[0]).toEqual({ status: 'ACTIVE', actualCheckOut: null });
    });
    it('records a pending report without vacating room, closing stay or making a task', async () => {
      const id = await stay();
      await db.query(`UPDATE "Room" SET "occupancy"='OCCUPIED' WHERE "id"=$1`, [roomId]);
      await db.query(`INSERT INTO "CheckoutReport" ("id","stayId","roomId","reportedByUserId") VALUES ($1,$2,$3,$4)`, [randomUUID(), id, roomId, userId]);
      await validate();
      expect((await db.query(`SELECT "occupancy" FROM "Room" WHERE "id"=$1`, [roomId])).rows[0]?.occupancy).toBe('OCCUPIED');
      expect((await db.query(`SELECT "status" FROM "Stay" WHERE "id"=$1`, [id])).rows[0]?.status).toBe('ACTIVE');
      expect((await db.query(`SELECT COUNT(*)::int AS count FROM "CleaningTask" WHERE "stayId"=$1`, [id])).rows[0]?.count).toBe(0);
    });
    it('rejects duplicate pending checkout reports', async () => {
      const id = await stay();
      const insert = () => db.query(`INSERT INTO "CheckoutReport" ("id","stayId","roomId","reportedByUserId") VALUES ($1,$2,$3,$4)`, [randomUUID(), id, roomId, userId]);
      await insert();
      await expect(insert()).rejects.toThrow(/CheckoutReport_one_pending/);
    });
    it('requires a review timestamp for reviewed reports', async () => {
      const id = await stay();
      await expect(db.query(`INSERT INTO "CheckoutReport" ("id","stayId","roomId","reportedByUserId","status","reviewedByUserId")
        VALUES ($1,$2,$3,$4,'REJECTED',$4)`, [randomUUID(), id, roomId, userId])).rejects.toThrow(/review_consistency/);
    });
    it('deduplicates full cleaning across different dates', async () => {
      const id = await stay();
      await db.query(`INSERT INTO "CleaningTask" ("id","roomId","stayId","serviceDate","type","updatedAt")
        VALUES ($1,$2,$3,CURRENT_DATE,'FULL_CLEANING',NOW())`, [randomUUID(), roomId, id]);
      await expect(db.query(`INSERT INTO "CleaningTask" ("id","roomId","stayId","serviceDate","type","updatedAt")
        VALUES ($1,$2,$3,CURRENT_DATE+1,'FULL_CLEANING',NOW())`, [randomUUID(), roomId, id])).rejects.toThrow(/one_full_per_stay/);
    });
    it('deduplicates light cleaning by stay and service date', async () => {
      const id = await stay();
      const insert = () => db.query(`INSERT INTO "CleaningTask" ("id","roomId","stayId","serviceDate","type","updatedAt")
        VALUES ($1,$2,$3,CURRENT_DATE,'LIGHT_CLEANING',NOW())`, [randomUUID(), roomId, id]);
      await insert();
      await expect(insert()).rejects.toThrow(/stayId_type_serviceDate/);
    });
    it('requires a matching room for checkout reports', async () => {
      const id = await stay();
      await expect(db.query(`INSERT INTO "CheckoutReport" ("id","stayId","roomId","reportedByUserId") VALUES ($1,$2,$3,$4)`,
        [randomUUID(), id, randomUUID(), userId])).rejects.toThrow(/foreign key/);
    });
    it('requires actual checkout for a checked-out stay', async () => {
      const id = await stay();
      await expect(db.query(`UPDATE "Stay" SET "status"='CHECKED_OUT' WHERE "id"=$1`, [id])).rejects.toThrow(/valid_dates_money/);
    });
    it('preserves guest and stay history after a recorded checkout', async () => {
      const id = await stay();
      await db.query(`UPDATE "Stay" SET "status"='CHECKED_OUT',"actualCheckOut"=NOW() WHERE "id"=$1`, [id]);
      await validate();
      expect((await db.query(`SELECT COUNT(*)::int AS count FROM "StayGuest" WHERE "stayId"=$1`, [id])).rows[0]?.count).toBe(1);
      await expect(db.query(`DELETE FROM "Stay" WHERE "id"=$1`, [id])).rejects.toThrow(/foreign key/);
    });
    it('rejects negative payments', async () => {
      const id = await stay();
      await expect(db.query(`INSERT INTO "Payment" ("id","stayId","recordedById","amount","method","idempotencyKey")
        VALUES ($1,$2,$3,-1,'CASH',$4)`, [randomUUID(), id, userId, randomUUID()])).rejects.toThrow(/positive_amount/);
    });
  });
}

constraintsSuite('PostgreSQL migration (embedded engine)', async () => {
  const db = new PGlite();
  return { exec: sql => db.exec(sql), query: (sql, params) => db.query(sql, params), close: () => db.close() };
}, true);

constraintsSuite('PostgreSQL integration (native disposable migrated database)', async () => {
    const setup = await testDatabase();
    const client = new Client({ connectionString: setup.url });
    await client.connect();
    return { exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params), close: async () => { await client.end(); await setup.close(); } };
  }, false);
