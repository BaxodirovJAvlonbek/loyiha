import { describe, expect, it } from 'vitest';
import { GrammyError, HttpError } from 'grammy';
import { ServiceError } from '../apps/bot/src/client';
import { jobFailure, safeFailure } from '../apps/bot/src/diagnostics';

describe('Sanitized bot/worker startup diagnostics', () => {
  it('records OUTBOX attempt and operation without raw internal messages', () => {
    const result = jobFailure({ name: 'OUTBOX', id: '42', attemptsMade: 3 }, new ServiceError(401, 'sensitive-token password private-url', 'outbox/claim'));
    expect(result).toMatchObject({ event: 'job_failed', job: 'OUTBOX', id: '42', attempt: 3, code: 'API_AUTH_REJECTED', operation: 'outbox/claim', status: 401 }); expect(JSON.stringify(result)).not.toMatch(/sensitive|password|private-url/);
  });
  it('classifies connection refusal and API outage without dumping error/cause', () => {
    expect(safeFailure(Object.assign(new Error('redis://user:password@host'), { code: 'ECONNREFUSED', cause: 'token' }))).toEqual({ code: 'ECONNREFUSED' });
    expect(safeFailure(new ServiceError(503, 'private', 'outbox/finish'))).toEqual({ code: 'API_UNAVAILABLE', status: 503, operation: 'outbox/finish' });
  });
  it('classifies Telegram polling conflict without description, payload or token', () => {
    const error = new GrammyError('private token', { ok: false, error_code: 409, description: 'private token' }, 'getUpdates', {});
    expect(safeFailure(error)).toEqual({ code: 'TELEGRAM_POLLING_CONFLICT', status: 409 });
  });
  it('untrusted names, ids and messages are not logged', () => {
    expect(jobFailure({ name: 'passport-secret', id: 'password-value', attemptsMade: 1 }, new Error('password-value'))).toMatchObject({ job: 'unknown', id: 'custom', code: 'UNCLASSIFIED_ERROR' });
  });
  it('Telegram transport exceptions do not disclose their URL, token or nested error', () => {
    expect(safeFailure(new HttpError('https://private-token-url', new Error('private nested token')))).toEqual({ code: 'TELEGRAM_NETWORK_ERROR' });
  });
});
