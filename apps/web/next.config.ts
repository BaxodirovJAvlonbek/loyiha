import type { NextConfig } from 'next';
const production = process.env.NODE_ENV === 'production';
const policy = ["default-src 'self'", `script-src 'self' 'unsafe-inline'${production ? '' : " 'unsafe-eval'"}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", `connect-src 'self'${production ? '' : ' ws: wss:'}`, "frame-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'"].join('; ');
const config: NextConfig = { allowedDevOrigins: ['javlonbee.tail410de4.ts.net'], distDir: process.env.HOTELOS_BUILD_DIR ?? '.next', poweredByHeader: false, async headers() { return [{ source: '/:path*', headers: [
  { key: 'Content-Security-Policy', value: policy }, { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' }, { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
] }]; } };
export default config;
