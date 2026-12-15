import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthRequest, Roles } from './security';
import { JsonBody, ProtectedApi, Queries } from './api-docs';
import { parse, uuid } from './validation';
import { HousekeepingService } from './housekeeping';
import { CheckoutReportsService } from './checkout-reports';

@ApiTags('Housekeeping tasks')
@ProtectedApi()
@Roles('ADMIN', 'RECEPTIONIST', 'HOUSEKEEPER')
@Controller('cleaning-tasks')
export class CleaningTasksController {
  constructor(@Inject(HousekeepingService) private readonly service: HousekeepingService) {}
  @Get()
  @Queries('page', 'pageSize', 'scope', 'search', 'roomId', 'floor', 'type', 'status', 'assignedToId', 'serviceDate', 'sort', 'direction')
  @ApiOperation({ summary: 'Vazifalar', description: 'HOUSEKEEPER faqat o‘ziga biriktirilgan vazifalarni oladi. scope=plan tanlangan kun va tugallanmagan oldingi FULL vazifalarni, history yakunlangan/bekor qilinganlarni ko‘rsatadi. Pasport yoki to‘lov maydonlari yo‘q.' })
  list(@Query() query: unknown, @Req() request: AuthRequest) { return this.service.list(query, request.actor.id); }
  @Get('history')
  @Queries('page', 'pageSize', 'roomId', 'floor', 'type', 'status', 'assignedToId', 'serviceDate', 'sort', 'direction')
  history(@Query() query: unknown, @Req() request: AuthRequest) { return this.service.list(query, request.actor.id, true); }
  @Roles('ADMIN', 'RECEPTIONIST')
  @Post('generate-daily')
  @JsonBody({ serviceDate: { type: 'string', format: 'date' } })
  generate(@Body() body: unknown, @Req() request: AuthRequest) { const input = parse(z.object({ serviceDate: z.iso.date().optional() }).strict(), body); return this.service.generateDaily(input.serviceDate, request.actor.id); }
  @Roles('ADMIN')
  @Post()
  @JsonBody({ roomId: { type: 'string', format: 'uuid' }, stayId: { type: 'string', format: 'uuid' }, type: { type: 'string', enum: ['FULL_CLEANING', 'LIGHT_CLEANING'] }, serviceDate: { type: 'string', format: 'date' }, notes: { type: 'string', maxLength: 2000 }, assignedToId: { type: 'string', format: 'uuid' } }, ['roomId', 'stayId', 'type', 'serviceDate'])
  create(@Body() body: unknown, @Req() request: AuthRequest) { return this.service.create(body, request.actor.id); }
  @Get(':id')
  detail(@Param('id') id: string, @Req() request: AuthRequest) { return this.service.detail(uuid(id), request.actor.id); }
  @Roles('ADMIN', 'RECEPTIONIST')
  @Patch(':id/assign')
  @JsonBody({ assignedToId: { type: 'string', format: 'uuid', nullable: true } }, ['assignedToId'])
  assign(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthRequest) { return this.service.assign(uuid(id), parse(z.object({ assignedToId: z.uuid().nullable() }).strict(), body).assignedToId, request.actor.id); }
  @Roles('HOUSEKEEPER')
  @Post(':id/start')
  start(@Param('id') id: string, @Req() request: AuthRequest) { return this.service.execute(uuid(id), 'start', request.actor.id); }
  @Roles('HOUSEKEEPER')
  @Post(':id/complete')
  complete(@Param('id') id: string, @Req() request: AuthRequest) { return this.service.execute(uuid(id), 'complete', request.actor.id); }
  @Roles('ADMIN', 'RECEPTIONIST')
  @Post(':id/cancel')
  @JsonBody({ confirm: { type: 'boolean', enum: [true] } }, ['confirm'])
  cancel(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthRequest) { parse(z.object({ confirm: z.literal(true) }).strict(), body); return this.service.cancel(uuid(id), request.actor.id); }
  @Roles('ADMIN', 'RECEPTIONIST')
  @Post(':id/reopen')
  reopen(@Param('id') id: string, @Req() request: AuthRequest) { return this.service.reopen(uuid(id), request.actor.id); }
  @Roles('ADMIN', 'RECEPTIONIST')
  @Post(':id/inspect')
  inspect(@Param('id') id: string, @Req() request: AuthRequest) { return this.service.inspect(uuid(id), request.actor.id); }
}

@ApiTags('Housekeeping plan and policy')
@ProtectedApi()
@Roles('ADMIN', 'RECEPTIONIST', 'HOUSEKEEPER')
@Controller('housekeeping')
export class HousekeepingController {
  constructor(@Inject(HousekeepingService) private readonly service: HousekeepingService) {}
  @Roles('ADMIN')
  @Post('rooms/:id/reconcile')
  @JsonBody({ confirm: { type: 'boolean', enum: [true] } }, ['confirm'])
  reconcile(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthRequest) { parse(z.object({ confirm: z.literal(true) }).strict(), body); return this.service.reconcileRoom(uuid(id), request.actor.id); }
  @Get('daily-plan')
  @Queries('serviceDate')
  @ApiOperation({ summary: 'Kunlik reja', description: 'Tanlangan sanaga tegishli saqlangan vazifalar va joriy tugallanmagan FULL vazifalar. Holatlar joriy; tarixiy bandlik snapshoti emas. AWAITING_CHECKOUT — tasdiqlanmagan faol yashash, tozalash turi emas.' })
  plan(@Query('serviceDate') date: string | undefined, @Req() request: AuthRequest) { return this.service.dailyPlan(date, request.actor.id); }
  @Roles('ADMIN', 'RECEPTIONIST')
  @Get('assignees')
  @Queries('includeInactive')
  assignees(@Query('includeInactive') value: string | undefined, @Req() request: AuthRequest) { const input = parse(z.enum(['true', 'false']).optional(), value); return this.service.assignees(request.actor.id, input === 'true'); }
  @Get('policy')
  policy(@Req() request: AuthRequest) { return this.service.policy(request.actor.id); }
  @Roles('ADMIN')
  @Patch('policy')
  @JsonBody({ inspectionEnabled: { type: 'boolean' } }, ['inspectionEnabled'])
  setPolicy(@Body() body: unknown, @Req() request: AuthRequest) { return this.service.setPolicy(parse(z.object({ inspectionEnabled: z.boolean() }).strict(), body).inspectionEnabled, request.actor.id); }
}

@ApiTags('Checkout reports')
@ProtectedApi()
@Roles('ADMIN', 'RECEPTIONIST', 'HOUSEKEEPER')
@Controller('checkout-reports')
export class CheckoutReportsController {
  constructor(@Inject(CheckoutReportsService) private readonly service: CheckoutReportsService) {}
  @Roles('HOUSEKEEPER')
  @Get('eligible-rooms')
  eligible(@Req() request: AuthRequest) { return this.service.eligibleRooms(request.actor.id); }
  @Get()
  @Queries('page', 'pageSize', 'status', 'roomId', 'search', 'sort', 'direction')
  list(@Query() query: unknown, @Req() request: AuthRequest) { return this.service.list(query, request.actor.id); }
  @Roles('HOUSEKEEPER')
  @Post()
  @JsonBody({ roomId: { type: 'string', format: 'uuid' }, stayId: { type: 'string', format: 'uuid' }, notes: { type: 'string', maxLength: 2000 } }, ['roomId', 'stayId'])
  create(@Body() body: unknown, @Req() request: AuthRequest) { return this.service.create(body, request.actor.id); }
  @Get(':id')
  detail(@Param('id') id: string, @Req() request: AuthRequest) { return this.service.detail(uuid(id), request.actor.id); }
  @Roles('ADMIN', 'RECEPTIONIST')
  @Post(':id/confirm')
  @JsonBody({ confirm: { type: 'boolean', enum: [true] }, acknowledgeUnpaid: { type: 'boolean' }, expectedTotalAmount: { type: 'string' }, expectedPaidAmount: { type: 'string' } }, ['confirm', 'expectedTotalAmount', 'expectedPaidAmount'])
  confirm(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthRequest) { return this.service.confirm(uuid(id), body, request.actor.id); }
  @Roles('ADMIN', 'RECEPTIONIST')
  @Post(':id/reject')
  @JsonBody({ confirm: { type: 'boolean', enum: [true] } }, ['confirm'])
  reject(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthRequest) { parse(z.object({ confirm: z.literal(true) }).strict(), body); return this.service.reject(uuid(id), request.actor.id); }
}
