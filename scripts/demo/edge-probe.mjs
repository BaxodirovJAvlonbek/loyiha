import { request } from 'node:https';
import { isIP } from 'node:net';
import { exactTunnelOrigin } from './safety.mjs';

export async function edgeProbe(origin, nonce) {
  exactTunnelOrigin(origin);
  const url = `${origin}/?__demo_gate_probe=${encodeURIComponent(nonce)}`;
  try { return { response: await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000) }), dnsFallback: false }; }
  catch (error) {
    if (!['ENOTFOUND', 'EAI_AGAIN'].includes(error.cause?.code)) throw error;
    // Per-probe fallback only. OS/browser DNS and TLS validation are unchanged.
    const dns = await fetch(`https://cloudflare-dns.com/dns-query?name=${new URL(origin).hostname}&type=A`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(8000) });
    const result = await dns.json(); let address = result.Answer?.find(item => item.type === 1 && isIP(item.data) === 4)?.data;
    if (!address && result.Status === 3) {
      // New host records can lag at recursive resolvers. Use the zone's
      // published Cloudflare edge, retaining the exact SNI/Host and normal TLS.
      const zone = await fetch('https://cloudflare-dns.com/dns-query?name=trycloudflare.com&type=A', { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(8000) });
      const value = await zone.json(); address = value.Answer?.find(item => item.type === 1 && isIP(item.data) === 4)?.data;
    }
    if (!address) throw new Error('Cloudflare DNS returned no tunnel address.', { cause: error });
    const response = await new Promise((accept, reject) => {
      const child = request(url, { lookup: (_hostname, options, callback) => options.all ? callback(null, [{ address, family: 4 }]) : callback(null, address, 4) }, incoming => {
        let size = 0; const chunks = [];
        incoming.on('data', chunk => { size += chunk.length; if (size > 262144) { child.destroy(new Error('Edge login response exceeded probe limit.')); } else chunks.push(chunk); });
        incoming.on('end', () => { const headers = new Headers(); for (const [key, value] of Object.entries(incoming.headers)) if (typeof value === 'string') headers.set(key, value); accept(new Response(Buffer.concat(chunks), { status: incoming.statusCode, headers })); });
      });
      child.setTimeout(10000, () => child.destroy(new Error('TLS edge probe timed out.'))); child.on('error', reject); child.end();
    });
    return { response, dnsFallback: true };
  }
}

export function authenticationRedirect(location, origin) {
  try {
    const target = new URL(location, origin);
    return target.protocol === 'https:' && !target.username && !target.password && !target.port
      && target.hostname === 'login.trycloudflare.com' && target.pathname === '/authorize';
  } catch { return false; }
}
