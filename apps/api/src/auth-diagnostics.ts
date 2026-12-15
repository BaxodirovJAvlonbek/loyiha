import { randomUUID } from 'node:crypto';
import type { RequestHandler, Response } from 'express';

export type AuthStage = 'received' | 'validation' | 'lookup' | 'verification' | 'session' | 'authenticated';
export type AuthFailure = 'account_missing' | 'account_inactive' | 'password_rejected' | 'verifier_unavailable';
type Trace = { requestId: string; origin: string; stage: AuthStage; failure?: AuthFailure };
type Event = Trace & { event: 'auth_result'; instance: string; time: string; status: number; classification: string };
export const authInstance = randomUUID();
const recent: Event[] = [];
export const recentAuthDiagnostics = () => recent.map(event => ({ ...event }));

export function authStage(response: Response, stage: AuthStage, failure?: AuthFailure) {
  const trace = response.locals.hotelosAuth as Trace | undefined;
  if (trace) { trace.stage = stage; trace.failure = failure; }
}

export function authDiagnostics(origins: string[]): RequestHandler {
  return (request, response, next) => {
    if (request.method !== 'POST' || request.path !== '/auth/login') { next(); return; }
    const supplied = request.get('x-request-id') ?? '';
    const requestId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(supplied) ? supplied : randomUUID();
    const origin = request.get('origin') ?? '';
    const trace: Trace = { requestId, origin: origins.includes(origin) ? origin : 'untrusted', stage: 'received' };
    response.locals.hotelosAuth = trace;
    response.setHeader('X-Request-ID', requestId);
    response.setHeader('X-HotelOS-Auth-Instance', authInstance);
    response.once('finish', () => {
      const status = response.statusCode;
      const classification = status === 429 ? 'rate_limited' : status === 403 ? 'origin_rejected'
        : trace.failure ?? (status >= 500 ? `${trace.stage}_unavailable` : status === 400 ? 'invalid_input' : status === 201 ? 'success' : 'rejected');
      const event: Event = { ...trace, event: 'auth_result', instance: authInstance, time: new Date().toISOString(), status, classification };
      recent.push(event); if (recent.length > 20) recent.shift();
      // Fixed fields only: never pass requests, body values, users, errors or cookies.
      if (process.env.NODE_ENV !== 'test') console.info(JSON.stringify(event));
    });
    next();
  };
}
