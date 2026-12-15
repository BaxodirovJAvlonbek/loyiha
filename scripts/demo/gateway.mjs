import { createServer } from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { apiPort, demoPort, exactDemoOrigin, localOrigin } from './safety.mjs';

const roots = new Set(['auth', 'rooms', 'guests', 'stays', 'documents', 'dashboard', 'payments']);
const policy = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const cookie = value => (value ?? '').split(';').map(part => part.trim()).filter(part => /^hotelos_demo_session=[a-f0-9]{64}$/.test(part)).join('; ');

export async function createDemoGateway(root, options = {}) {
  const port = options.port ?? demoPort;
  const api = options.api ?? `http://127.0.0.1:${apiPort}`;
  const local = options.localOrigin ?? localOrigin;
  const assets = new Map();
  for (const [path, file, type] of [['/', 'index.html', 'text/html; charset=utf-8'], ['/demo-api.js', 'demo-api.js', 'application/javascript; charset=utf-8'], ['/demo.js', 'demo.js', 'application/javascript; charset=utf-8'], ['/demo.css', 'demo.css', 'text/css; charset=utf-8']]) {
    const filename = join(root, 'apps/demo-web', file); await access(filename); assets.set(path, { filename, type });
  }
  const provider = options.provider ?? 'cloudflare';
  if (provider === 'ngrok' && !/^[a-f0-9]{64}$/.test(options.originSecret ?? '')) throw new Error('ngrok origin proof is required; refusing to serve an unprotected origin.');
  let origin = options.origin ? exactDemoOrigin(options.origin, provider) : undefined; let ready = false; let probe; let probeReached = false;
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (request, response) => {
    void (async () => {
      for (const [name, value] of Object.entries({ 'Content-Security-Policy': policy, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' })) response.setHeader(name, value);
      const fail = (status, message) => { response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); response.end(JSON.stringify({ message })); };
      response.setHeader('X-HotelOS-Demo-Gateway', '1');
      if (!request.url?.startsWith('/') || request.url.startsWith('//')) return fail(400, 'Noto‘g‘ri manzil');
      const url = new URL(request.url, 'http://demo.invalid');
      if (provider === 'ngrok' && origin && request.headers.host === new URL(origin).host) {
        const supplied = request.headers['x-hotelos-demo-edge-key'];
        if (typeof supplied !== 'string' || !/^[a-f0-9]{64}$/.test(supplied) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(options.originSecret))) return fail(403, 'Tashqi kirish tasdiqlanmadi');
      }
      if (probe && url.searchParams.get('__demo_gate_probe') === probe) probeReached = true;
      // The connector is created with email protection BEFORE this gate opens.
      if (!ready) return fail(503, 'Demo hali tayyor emas');
      const origins = [local, `http://127.0.0.1:${port}`, ...(origin ? [origin] : [])];
      if (!origins.some(value => new URL(value).host === request.headers.host)) return fail(403, 'Host tasdiqlanmadi');
      if (!['GET', 'HEAD', 'POST', 'PATCH'].includes(request.method)) return fail(405, 'Usul ruxsat etilmagan');
      if (!['GET', 'HEAD'].includes(request.method)) {
        if (!origins.includes(request.headers.origin) || new URL(request.headers.origin).host !== request.headers.host) return fail(403, 'So‘rov manbasi tasdiqlanmadi');
      }
      if (!url.pathname.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(request.method)) return fail(405, 'Usul ruxsat etilmagan');
        const asset = assets.get(url.pathname); if (!asset) return fail(404, 'Topilmadi');
        let bytes = request.method === 'HEAD' ? undefined : await readFile(asset.filename);
        if (bytes && url.pathname === '/' && provider === 'ngrok') bytes = Buffer.from(bytes.toString('utf8').replace('<html lang=', '<html data-transport="ngrok" lang='));
        response.writeHead(200, { 'content-type': asset.type }); response.end(bytes); return;
      }
      const parts = url.pathname.slice(5).split('/');
      if (!roots.has(parts[0]) || parts.some(part => !/^[a-zA-Z0-9_-]+$/.test(part))) return fail(404, 'Topilmadi');
      const headers = new Headers({ 'x-request-id': randomUUID() });
      for (const name of ['origin', 'content-type', 'x-csrf-token']) if (typeof request.headers[name] === 'string') headers.set(name, request.headers[name]);
      const demoCookie = cookie(request.headers.cookie); if (demoCookie) headers.set('cookie', demoCookie);
      let body;
      if (!['GET', 'HEAD'].includes(request.method)) {
        const bytes = await new Promise((accept, reject) => {
          let size = 0; let oversized = false; const chunks = [];
          request.on('data', chunk => { size += chunk.length; if (size > 65536) { oversized = true; chunks.length = 0; } else if (!oversized) chunks.push(chunk); });
          request.on('end', () => accept(oversized ? null : Buffer.concat(chunks))); request.on('error', reject);
        });
        if (!bytes) return fail(413, 'So‘rov hajmi juda katta'); body = new Uint8Array(bytes).buffer;
      }
      let upstream;
      try { upstream = await fetch(`${api}/${parts.join('/')}${url.search}`, { method: request.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(20000) }); }
      catch { return fail(503, 'Demo API vaqtincha mavjud emas'); }
      response.statusCode = upstream.status;
      for (const name of ['content-type', 'content-disposition', 'x-document-checksum', 'x-request-id', 'x-hotelos-auth-instance']) if (upstream.headers.has(name)) response.setHeader(name, upstream.headers.get(name));
      const cookies = upstream.headers.getSetCookie().filter(value => value.startsWith('hotelos_demo_session='));
      if (cookies.length) response.setHeader('set-cookie', cookies);
      if (upstream.body) { const stream = Readable.fromWeb(upstream.body); stream.on('error', () => response.destroy()); response.on('close', () => stream.destroy()); stream.pipe(response); }
      else response.end();
    })().catch(() => { if (!response.headersSent) { response.writeHead(500, { 'content-type': 'application/json' }); response.end(JSON.stringify({ message: 'Demo xizmatida xatolik' })); } else response.destroy(); });
  });
  return {
    listen: () => new Promise((accept, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', accept); }),
    beginProbe: nonce => { probe = nonce; probeReached = false; },
    probeReached: () => probeReached,
    open: value => { origin = exactDemoOrigin(value, provider); ready = true; },
    // Explicit local acceptance harness only; the public manager never calls it.
    openLocalForTest: () => { origin = undefined; ready = true; },
    closeGate: () => { ready = false; },
    close: () => new Promise(accept => { ready = false; server.closeAllConnections(); server.close(() => accept()); }),
  };
}
