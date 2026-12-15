import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthRequest, Roles } from './security';
import { JsonBody, ProtectedApi, Queries } from './api-docs';
import { parse, uuid } from './validation';
import { DocumentService } from './documents';
import { HotelSettingsService } from './hotel-settings';
import { AuditService } from './audit';

@ApiTags('Issued documents')
@ProtectedApi()
@Roles('ADMIN', 'RECEPTIONIST')
@Controller('documents')
export class DocumentController {
  constructor(@Inject(DocumentService) private readonly documents: DocumentService) {}
  @Get()
  @Queries('page', 'pageSize', 'search', 'room', 'type', 'number', 'from', 'to', 'stayId', 'sort', 'direction')
  list(@Query() query: unknown, @Req() req: AuthRequest) { return this.documents.list(query, req.actor.id); }
  @Post()
  @ApiOperation({ summary: 'Hujjat chiqarish', description: 'Idempotent requestKey. DEPARTURE faqat haqiqiy ketishdan keyin. PAYMENT_RECEIPT bitta COMPLETED paymentId uchun. PAYMENT_SUMMARY alohida hisobot. Almashtirish yangi raqam va sabab talab qiladi; eski baytlar saqlanadi.' })
  @JsonBody({ stayId: { type: 'string', format: 'uuid' }, type: { type: 'string', enum: ['DEPARTURE', 'PAYMENT_RECEIPT', 'PAYMENT_SUMMARY'] }, paymentId: { type: 'string', format: 'uuid' }, guestId: { type: 'string', format: 'uuid' }, requestKey: { type: 'string', format: 'uuid' }, format: { type: 'string', enum: ['A4', 'NARROW'] }, replacesId: { type: 'string', format: 'uuid' }, reason: { type: 'string', minLength: 5, maxLength: 500 } }, ['stayId', 'type', 'requestKey'])
  issue(@Body() body: unknown, @Req() req: AuthRequest) { return this.documents.issue(body, req.actor.id); }
  @Get(':id')
  detail(@Param('id') id: string, @Req() req: AuthRequest) { return this.documents.detail(uuid(id), req.actor.id); }
  @Get(':id/pdf')
  async pdf(@Param('id') id: string, @Query('download') download: string | undefined, @Req() req: AuthRequest, @Res() response: Response) {
    parse(z.enum(['true', 'false']).optional(), download);
    const document = await this.documents.file(uuid(id), req.actor.id);
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Content-Disposition', `${download === 'true' ? 'attachment' : 'inline'}; filename="${document.number}.pdf"`);
    response.setHeader('X-Document-Checksum', document.checksum!);
    response.send(Buffer.from(document.pdfBytes!));
  }
  @Get(':id/print')
  async print(@Param('id') id: string, @Req() req: AuthRequest, @Res() response: Response) {
    const document = await this.documents.file(uuid(id), req.actor.id, true);
    response.type('html').send(document.printHtml);
  }
}
@ApiTags('Hotel profile and logo')
@ProtectedApi()
@Roles('ADMIN', 'RECEPTIONIST')
@Controller('settings/hotel')
export class HotelSettingsController {
  constructor(@Inject(HotelSettingsService) private readonly settings: HotelSettingsService) {}
  @Get()
  get(@Req() req: AuthRequest) { return this.settings.get(req.actor.id); }
  @Roles('ADMIN')
  @Patch()
  @JsonBody({ name: { type: 'string' }, legalName: { type: 'string' }, address: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' }, website: { type: 'string' }, registration: { type: 'string' }, receiptFooter: { type: 'string' }, receiptWidthMm: { type: 'integer', minimum: 58, maximum: 100 }, bilingual: { type: 'boolean' } }, ['name', 'address', 'phone'])
  update(@Body() body: unknown, @Req() req: AuthRequest) { return this.settings.update(body, req.actor.id); }
  @Roles('ADMIN')
  @Post('logo')
  @JsonBody({ dataUrl: { type: 'string', nullable: true, description: 'PNG/JPEG data URL, maximum128KB binary; null removes logo. Re-encoded to safe PNG.' } }, ['dataUrl'])
  logo(@Body() body: unknown, @Req() req: AuthRequest) { return this.settings.logo(body, req.actor.id); }
}
@ApiTags('Administrative audit viewer')
@ProtectedApi()
@Roles('ADMIN')
@Controller('audit')
export class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}
  @Get('facets')
  facets(@Req() req: AuthRequest) { return this.audit.facets(req.actor.id); }
  @Get()
  @Queries('page', 'pageSize', 'search', 'from', 'to', 'actorId', 'role', 'action', 'entityType', 'entityId', 'sort', 'direction')
  list(@Query() query: unknown, @Req() req: AuthRequest) { return this.audit.list(query, req.actor.id); }
}
