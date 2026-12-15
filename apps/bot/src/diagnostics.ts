import { GrammyError, HttpError } from 'grammy';
import { ServiceError } from './client';

export function safeFailure(error: unknown) {
  if (error instanceof ServiceError) return { code: [401, 403].includes(error.status) ? 'API_AUTH_REJECTED' : error.status === 503 ? 'API_UNAVAILABLE' : `API_HTTP_${error.status}`, operation: ['health', 'automation', 'outbox/claim', 'outbox/prepare', 'outbox/finish'].includes(error.operation ?? '') ? error.operation : 'internal', status: error.status };
  if (error instanceof GrammyError) return { code: error.error_code === 409 ? 'TELEGRAM_POLLING_CONFLICT' : error.error_code === 401 ? 'TELEGRAM_TOKEN_REJECTED' : error.error_code === 429 ? 'TELEGRAM_RATE_LIMIT' : 'TELEGRAM_API_ERROR', status: error.error_code };
  if (error instanceof HttpError) return { code: 'TELEGRAM_NETWORK_ERROR' };
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  if (error instanceof Error && ['QUEUE_STARTUP_FAILED', 'QUEUE_STARTUP_TIMEOUT'].includes(error.message)) return { code: error.message };
  return { code: ['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'EADDRINUSE'].includes(code) ? code : 'UNCLASSIFIED_ERROR' };
}
export function jobFailure(job: { name: string; id?: string; attemptsMade: number } | undefined, error: unknown) {
  return { event: 'job_failed', job: ['OUTBOX', 'RECOVER', 'BREAKFAST', 'HOUSEKEEPING'].includes(job?.name ?? '') ? job!.name : 'unknown', id: /^\d+$|^recovery-\d+$/.test(job?.id ?? '') ? job!.id : 'custom', attempt: Math.max(0, Math.min(10000, job?.attemptsMade ?? 0)), at: new Date().toISOString(), ...safeFailure(error) };
}
