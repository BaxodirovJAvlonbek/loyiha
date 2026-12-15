import { Body, ConflictException, Controller, Get, Inject, Patch, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { Database } from './database';
import { AuthRequest, Roles, safeUserSelect } from './security';
import { hashPassword, passwordSchema, usernameSchema } from './auth';
import { pageSchema, parse, uuid } from './validation';
import { JsonBody, ProtectedApi, Queries } from './api-docs';

const createSchema = z.object({ username: usernameSchema, password: passwordSchema, role: z.enum(Role),
  displayName: z.string().trim().min(1).max(200), phone: z.string().trim().max(30).optional() }).strict();
const updateSchema = z.object({ active: z.boolean().optional(), role: z.enum(Role).optional(),
  password: passwordSchema.optional(), displayName: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().max(30).optional() }).strict().refine(value => Object.keys(value).length > 0);
const userQuery = pageSchema.extend({ sort: z.enum(['username', 'role', 'createdAt']).default('username'), role: z.enum(Role).optional(), active: z.enum(['true', 'false']).optional() });

@ApiTags('Users')
@ProtectedApi()
@Roles(Role.ADMIN)
@Controller('users')
export class UsersController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  @Queries('page', 'pageSize', 'search', 'sort', 'direction', 'role', 'active')
  async list(@Query() query: unknown) {
    const input = parse(userQuery, query);
    const where = { role: input.role, active: input.active === undefined ? undefined : input.active === 'true',
      ...(input.search ? { username: { contains: input.search, mode: 'insensitive' as const } } : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.user.findMany({ where, select: safeUserSelect, orderBy: [{ [input.sort]: input.direction }, { id: 'asc' }], take: input.pageSize, skip: (input.page - 1) * input.pageSize }),
      this.db.user.count({ where }),
    ]);
    return { items, total, page: input.page, pageSize: input.pageSize };
  }

  @Post()
  @JsonBody({ username: { type: 'string' }, password: { type: 'string', format: 'password', minLength: 12, maxLength: 128 }, role: { type: 'string', enum: Object.values(Role) }, displayName: { type: 'string' }, phone: { type: 'string' } }, ['username', 'password', 'role', 'displayName'])
  async create(@Body() body: unknown, @Req() request: AuthRequest) {
    const { password, displayName, phone, ...input } = parse(createSchema, body);
    const passwordHash = await hashPassword(password);
    return this.db.$transaction(async tx => {
      const user = await tx.user.create({ data: { ...input, passwordHash, employeeProfile: { create: { displayName, phone } } }, select: safeUserSelect });
      await tx.auditLog.create({ data: { actorId: request.actor.id, action: 'USER_CREATED', entityType: 'User', entityId: user.id } });
      return user;
    });
  }

  @Patch(':id')
  @JsonBody({ password: { type: 'string', format: 'password', minLength: 12, maxLength: 128 }, role: { type: 'string', enum: Object.values(Role) }, displayName: { type: 'string' }, phone: { type: 'string' }, active: { type: 'boolean' } })
  async update(@Param('id') rawId: string, @Body() body: unknown, @Req() request: AuthRequest) {
    const id = uuid(rawId);
    const { password, displayName, phone, ...input } = parse(updateSchema, body);
    const passwordHash = password ? await hashPassword(password) : undefined;
    return this.db.$transaction(async tx => {
      // All role/activation edits serialize, including the last-admin check.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(650022)::text`;
      const previous = await tx.user.findUniqueOrThrow({ where: { id } });
      if (previous.role === Role.ADMIN && previous.active && (input.active === false || (input.role && input.role !== Role.ADMIN))) {
        if (await tx.user.count({ where: { role: Role.ADMIN, active: true } }) <= 1) throw new ConflictException('Oxirgi administratorni o‘chirib bo‘lmaydi');
      }
      const user = await tx.user.update({ where: { id }, data: {
        ...input, passwordHash,
        ...(input.active === false || (input.role !== undefined && input.role !== previous.role) ? { telegramUserId: null, telegramVersion: { increment: 1 } } : {}),
        ...(displayName !== undefined || phone !== undefined ? { employeeProfile: { upsert: {
          create: { displayName: displayName ?? previous.username, phone }, update: { displayName, phone },
        } } } : {}),
      }, select: safeUserSelect });
      if (passwordHash || input.active !== undefined || input.role !== undefined) {
        await tx.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
        await tx.telegramLinkCode.updateMany({ where: { userId: id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await tx.auditLog.create({ data: { actorId: request.actor.id, action: 'USER_UPDATED', entityType: 'User', entityId: id } });
      return user;
    });
  }
}

