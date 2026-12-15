import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable,
  SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { parse as parseCookie } from 'cookie';
import { Database } from './database';
import { browserOrigins } from './browser-origins';

export const Public = () => SetMetadata('public', true);
export const Internal = () => SetMetadata('internal', true);
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export const SESSION_COOKIE = process.env.HOTELOS_DEMO === '1' ? 'hotelos_demo_session' : 'hotelos_session';
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const csrfToken = (token: string) => hashToken(`hotelos-csrf:${token}`);
export const newToken = () => randomBytes(32).toString('hex');
export type Actor = { id: string; username: string; role: Role; displayName: string };
export type AuthRequest = Request & { actor: Actor; sessionId: string; csrf: string };
export const safeUserSelect = {
  id: true, username: true, role: true, active: true, createdAt: true,
  employeeProfile: { select: { displayName: true, phone: true } },
} as const;

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Reflector) private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const response = context.switchToHttp().getResponse();
    response.setHeader('Cache-Control', 'no-store');
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>('internal', targets)) {
      if (process.env.HOTELOS_DEMO === '1') throw new ForbiddenException('Demo muhitida avtomatlashtirish o‘chirilgan');
      const secret = process.env.INTERNAL_WORKER_SECRET;
      const supplied = request.headers.authorization;
      if (!secret || secret.length < 32 || typeof supplied !== 'string' || Buffer.byteLength(supplied) !== Buffer.byteLength(`Bearer ${secret}`)
        || !timingSafeEqual(Buffer.from(supplied), Buffer.from(`Bearer ${secret}`))) throw new UnauthorizedException('Ichki xizmat ruxsati talab qilinadi');
      return true;
    }
    const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    if (mutating && !browserOrigins().includes(request.headers.origin ?? '')) throw new ForbiddenException('So‘rov manbasi tasdiqlanmadi');
    if (this.reflector.getAllAndOverride<boolean>('public', targets)) return true;
    const raw = parseCookie(request.headers.cookie ?? '')[SESSION_COOKIE];
    if (!raw || !/^[a-f0-9]{64}$/.test(raw)) throw new UnauthorizedException('Tizimga kiring');
    const session = await this.db.authSession.findUnique({ where: { tokenHash: hashToken(raw) }, include: { user: { include: { employeeProfile: true } } } });
    if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.active) {
      throw new UnauthorizedException('Seans tugagan. Qayta kiring');
    }
    request.actor = { id: session.user.id, username: session.user.username, role: session.user.role,
      displayName: session.user.employeeProfile?.displayName ?? session.user.username };
    request.sessionId = session.id;
    request.csrf = csrfToken(raw);
    if (mutating) {
      const supplied = request.headers['x-csrf-token'];
      if (typeof supplied !== 'string' || !/^[a-f0-9]{64}$/.test(supplied)
        || !timingSafeEqual(Buffer.from(supplied), Buffer.from(request.csrf))) {
        throw new ForbiddenException('Xavfsizlik tokeni noto‘g‘ri. Sahifani yangilang');
      }
    }
    // Default deny: an authenticated route must explicitly name allowed roles.
    const allowed = this.reflector.getAllAndOverride<Role[]>('roles', targets);
    if (!allowed?.includes(request.actor.role)) throw new ForbiddenException('Bu amal uchun ruxsat yo‘q');
    return true;
  }
}
