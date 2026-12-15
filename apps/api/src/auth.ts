import { Body, Controller, Get, Inject, Post, Req, Res, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { hash, verify, argon2id } from 'argon2';
import { serialize } from 'cookie';
import type { Response } from 'express';
import { z } from 'zod';
import { Database } from './database';
import { AuthRequest, csrfToken, hashToken, newToken, Public, Roles, SESSION_COOKIE } from './security';
import { parse } from './validation';
import { ProtectedApi } from './api-docs';
import { secureBrowserCookie } from './browser-origins';
import { authStage } from './auth-diagnostics';

export const passwordSchema = z.string().min(12, 'Parol kamida 12 belgidan iborat bo‘lsin').max(128);
export const usernameSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,100}$/);
export const hashPassword = (password: string) => hash(password, { type: argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 });
const loginSchema = z.object({ username: usernameSchema, password: z.string().min(1).max(128) }).strict();
const cookieOptions = (request: AuthRequest) => ({ httpOnly: true, secure: secureBrowserCookie(request.headers.origin), sameSite: 'strict' as const, path: '/' });

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  // Equal-cost verification prevents nonexistent usernames taking a visibly faster path.
  private readonly dummyHash = hashPassword(newToken());
  constructor(@Inject(Database) private readonly db: Database) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('login')
  @ApiBody({ schema: { type: 'object', required: ['username', 'password'], properties: { username: { type: 'string' }, password: { type: 'string', format: 'password' } } } })
  async login(@Body() body: unknown, @Res({ passthrough: true }) response: Response, @Req() request: AuthRequest) {
    authStage(response, 'validation');
    const input = parse(loginSchema, body);
    authStage(response, 'lookup');
    const user = await this.db.user.findUnique({ where: { username: input.username }, include: { employeeProfile: true } });
    authStage(response, 'verification');
    let valid: boolean;
    try { valid = await verify(user?.passwordHash ?? await this.dummyHash, input.password); }
    catch {
      authStage(response, 'verification', 'verifier_unavailable');
      throw new ServiceUnavailableException('Kirish xizmati vaqtincha mavjud emas. Keyinroq qayta urinib ko‘ring');
    }
    if (!user || !user.active || !valid) {
      authStage(response, 'verification', !user ? 'account_missing' : !user.active ? 'account_inactive' : 'password_rejected');
      throw new UnauthorizedException('Login yoki parol noto‘g‘ri');
    }
    authStage(response, 'session');
    const token = newToken();
    const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
    await this.db.$transaction(async tx => {
      await tx.authSession.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt } });
      await tx.auditLog.create({ data: { actorId: user.id, action: 'AUTH_LOGIN', entityType: 'User', entityId: user.id } });
    });
    response.setHeader('Set-Cookie', serialize(SESSION_COOKIE, token, { ...cookieOptions(request), expires: expiresAt }));
    authStage(response, 'authenticated');
    return { user: { id: user.id, username: user.username, role: user.role, displayName: user.employeeProfile?.displayName ?? user.username }, csrfToken: csrfToken(token) };
  }

  @Roles(...Object.values(Role))
  @Get('me')
  @ProtectedApi()
  me(@Req() request: AuthRequest) { return { user: request.actor, csrfToken: request.csrf }; }

  @Roles(...Object.values(Role))
  @Post('logout')
  @ProtectedApi()
  async logout(@Req() request: AuthRequest, @Res({ passthrough: true }) response: Response) {
    await this.db.$transaction(async tx => {
      await tx.authSession.update({ where: { id: request.sessionId }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId: request.actor.id, action: 'AUTH_LOGOUT', entityType: 'User', entityId: request.actor.id } });
    });
    response.setHeader('Set-Cookie', serialize(SESSION_COOKIE, '', { ...cookieOptions(request), maxAge: 0 }));
    return { success: true };
  }
}
