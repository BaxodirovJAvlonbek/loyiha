import 'reflect-metadata';
import { Controller, Get, Inject, Module, ServiceUnavailableException } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import helmet from 'helmet';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Database } from './database';
import { Public, SessionGuard } from './security';
import { ApiErrors } from './errors';
import { AuthController } from './auth';
import { UsersController } from './users';
import { GuestsController, RoomsController, StaysController } from './hotel';
import { CheckoutService, PaymentsController, StayOperationsController } from './operations';
import { DashboardController } from './dashboard';
import { HousekeepingService } from './housekeeping';
import { CheckoutReportsService } from './checkout-reports';
import { CleaningTasksController, HousekeepingController, CheckoutReportsController } from './housekeeping-api';
import { TelegramService } from './telegram';
import { BreakfastReportService } from './breakfast';
import { NotificationsService } from './notifications';
import { AutomationService } from './automation';
import { StaffReportsService } from './staff-reports';
import { TelegramController, BreakfastController, NotificationsController, WorkerController } from './phase5-api';
import { DocumentController, HotelSettingsController, AuditController } from './phase6-api';
import { DocumentService } from './documents';
import { PdfRendererService } from './document-templates';
import { HotelSettingsService } from './hotel-settings';
import { AuditService } from './audit';
import { RoomTariffsController } from './room-tariffs';
import { browserOrigins } from './browser-origins';
import { authDiagnostics } from './auth-diagnostics';

@Public()
@Controller('health')
class HealthController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  live() { return { status: 'ok', service: 'hotel-os-api' }; }
  @Get('ready')
  async ready() {
    try {
      const encoding = await this.db.$queryRaw<{ server_encoding: string }[]>`SHOW server_encoding`;
      if (encoding[0]?.server_encoding !== 'UTF8') throw new Error('UTF8 required');
      return { status: 'ok', database: 'connected' };
    }
    catch { throw new ServiceUnavailableException('Maʼlumotlar bazasi mavjud emas'); }
  }
}

const controllers = [RoomTariffsController, HealthController, AuthController, UsersController, GuestsController, RoomsController, StaysController, PaymentsController, StayOperationsController, DashboardController, CleaningTasksController, HousekeepingController, CheckoutReportsController, TelegramController, BreakfastController, NotificationsController, WorkerController, DocumentController, HotelSettingsController, AuditController];
const businessServices = [CheckoutService, HousekeepingService, CheckoutReportsService, TelegramService, BreakfastReportService, NotificationsService, AutomationService, StaffReportsService, DocumentService, PdfRendererService, HotelSettingsService, AuditService];
const guards = [{ provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_GUARD, useClass: SessionGuard }];
@Module({ imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60000, limit: 180 }])], controllers, providers: [Database, ...businessServices, ...guards] })
export class AppModule {}

export async function createApp(database?: Database) {
  const module = database ? {
    module: class TestApplication {}, imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60000, limit: 180 }])],
    controllers, providers: [{ provide: Database, useValue: database }, ...businessServices, ...guards],
  } : AppModule;
  const app = await NestFactory.create<NestExpressApplication>(module, { logger: process.env.NODE_ENV === 'test' ? false : ['error', 'warn', 'log'] });
  const origins = browserOrigins();
  app.use(authDiagnostics(origins));
  app.use(helmet());
  app.useBodyParser('json', { limit: '256kb' });
  app.enableCors({ origin: origins, credentials: true });
  app.enableShutdownHooks();
  const express = app.getHttpAdapter().getInstance();
  express.disable('x-powered-by');
  express.set('json replacer', (_key: string, value: unknown) => typeof value === 'bigint' ? value.toString() : value);
  // Only a local reverse proxy may supply forwarding metadata, never arbitrary peers.
  if (process.env.TRUST_PROXY) express.set('trust proxy', 'loopback');
  app.useGlobalFilters(new ApiErrors());
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder().setTitle('HotelOS API').setVersion('0.6.0')
      .addCookieAuth('hotelos_session').addApiKey({ type: 'apiKey', in: 'header', name: 'x-csrf-token' }, 'csrf').build();
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  }
  return app;
}
