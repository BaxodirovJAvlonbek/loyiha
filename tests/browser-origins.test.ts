import { afterEach, expect, it, vi } from 'vitest';
import { browserOrigins, secureBrowserCookie } from '../apps/api/src/browser-origins';
afterEach(() => vi.unstubAllEnvs());
it('accepts only configured exact origins and does not infer HTTPS from forwarded headers', () => {
  vi.stubEnv('WEB_ORIGINS', 'http://localhost:3000,https://javlonbee.tail410de4.ts.net');
  expect(browserOrigins()).toHaveLength(2);
  expect(secureBrowserCookie('http://localhost:3000')).toBe(false);
  expect(secureBrowserCookie('https://javlonbee.tail410de4.ts.net')).toBe(true);
});
it.each(['https://*.ts.net', 'https://example.com/path', 'https://example.com/', 'http://192.168.1.2:3000', 'null', 'https://user:pass@example.com'])('rejects unsafe origin %s', origin => {
  vi.stubEnv('WEB_ORIGINS', origin); expect(() => browserOrigins()).toThrow();
});
