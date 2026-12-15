import { NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';
export const dynamic = 'force-dynamic';
const browserRoots = new Set(['auth', 'users', 'guests', 'rooms', 'stays', 'payments', 'dashboard', 'cleaning-tasks', 'housekeeping', 'checkout-reports', 'telegram', 'breakfast', 'notifications', 'documents', 'settings', 'audit', 'room-tariffs']);

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  if (!browserRoots.has(path[0] ?? '')) return Response.json({ message: 'Topilmadi' }, { status: 404 });
  if (path.some(segment => !/^[a-zA-Z0-9_-]+$/.test(segment))) return Response.json({ message: 'Noto‘g‘ri manzil' }, { status: 400 });
  if (!['GET', 'HEAD'].includes(request.method)) {
    const origin = request.headers.get('origin');
    try {
      if (!origin || new URL(origin).host !== request.headers.get('host')) return Response.json({ message: 'So‘rov manbasi tasdiqlanmadi' }, { status: 403 });
    } catch { return Response.json({ message: 'So‘rov manbasi tasdiqlanmadi' }, { status: 403 }); }
  }
  const target = new URL(`${process.env.INTERNAL_API_URL ?? 'http://localhost:3001'}/${path.join('/')}`);
  target.search = request.nextUrl.search;
  const headers = new Headers();
  headers.set('x-request-id', randomUUID());
  for (const key of ['cookie', 'origin', 'content-type', 'x-csrf-token']) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  try {
    let body: ArrayBuffer | undefined;
    if (!['GET', 'HEAD'].includes(request.method)) {
      const reader = request.body?.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (reader) for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        const limit = path.join('/') === 'settings/hotel/logo' ? 196608 : 65536;
        if (size > limit) { await reader.cancel(); return Response.json({ message: 'So‘rov hajmi juda katta' }, { status: 413 }); }
        chunks.push(chunk.value);
      }
      // Preserve the exact incoming bytes; do not decode/re-encode credentials.
      body = new Uint8Array(Buffer.concat(chunks)).buffer;
    }
    const upstream = await fetch(target, { method: request.method, headers, body, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(20000) });
    const result = new Headers({ 'content-type': upstream.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' });
    for (const cookie of upstream.headers.getSetCookie()) result.append('set-cookie', cookie);
    for (const key of ['content-disposition', 'x-document-checksum', 'x-request-id', 'x-hotelos-auth-instance']) { const value = upstream.headers.get(key); if (value) result.set(key, value); }
    result.set('x-content-type-options', 'nosniff');
    return new Response(upstream.body, { status: upstream.status, headers: result });
  } catch { return Response.json({ message: 'API bilan aloqa yo‘q. Keyinroq qayta urinib ko‘ring' }, { status: 503 }); }
}
export { proxy as GET, proxy as POST, proxy as PATCH };
