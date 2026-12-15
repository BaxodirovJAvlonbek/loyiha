import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { assertDemoDatabaseURL } from '../../../scripts/demo/safety.mjs';

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is required');
    if (process.env.HOTELOS_DEMO === '1') assertDemoDatabaseURL(connectionString);
    super({ adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 5000 }) });
  }
  async onModuleDestroy() { await this.$disconnect(); }
}
