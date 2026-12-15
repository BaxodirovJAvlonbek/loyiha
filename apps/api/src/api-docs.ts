import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiQuery, ApiSecurity, ApiUnauthorizedResponse, ApiForbiddenResponse } from '@nestjs/swagger';
type BodySchema = Extract<NonNullable<Parameters<typeof ApiBody>[0]>, { schema: unknown }>['schema'];
type SchemaObject = Exclude<BodySchema, { $ref: string }>;

export const ProtectedApi = () => applyDecorators(ApiCookieAuth(), ApiUnauthorizedResponse({ description: 'Seans mavjud emas yoki tugagan' }), ApiForbiddenResponse({ description: 'Vazifa yoki CSRF ruxsati yo‘q' }));
export const JsonBody = (properties: Record<string, SchemaObject>, required: string[] = []) => applyDecorators(
  ApiBody({ schema: { type: 'object', additionalProperties: false, properties, required } }), ApiSecurity('csrf'),
);
export const Queries = (...names: string[]) => applyDecorators(...names.map(name => ApiQuery({ name, required: false, type: String })));
export const guestProperties: Record<string, SchemaObject> = Object.fromEntries([
  ['firstName', 100], ['lastName', 100], ['middleName', 100], ['passportSeries', 20], ['passportNumber', 30], ['nationality', 100], ['phone', 30],
].map(([key, maxLength]) => [key, { type: 'string', maxLength }]));
export const guestRequired = ['firstName', 'lastName', 'passportSeries', 'passportNumber', 'nationality'];
