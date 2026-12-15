import { join } from 'node:path';
import { execute, http } from './common.mjs';

export async function tailscaleStatus() {
  const cli = join(process.env.ProgramFiles ?? 'C:/Program Files', 'Tailscale', 'tailscale.exe');
  try {
    const { stdout } = await execute(cli, ['serve', 'status', '--json'], { windowsHide: true, timeout: 7000 });
    const config = JSON.parse(stdout);
    const proxy = config.Web?.['javlonbee.tail410de4.ts.net:443']?.Handlers?.['/']?.Proxy;
    const funnel = Object.values(config.AllowFunnel ?? {}).some(Boolean);
    const ready = proxy === 'http://127.0.0.1:3000' && config.TCP?.['443']?.HTTPS === true && !funnel;
    if (ready && !await http('https://javlonbee.tail410de4.ts.net', async response => /<title[^>]*>HotelOS<\/title>/.test(await response.text()))) return { ready: false, detail: 'Private Serve configured; HTTPS HotelOS readiness failed (DNS, device authorization, TLS or web availability). Funnel disabled.' };
    return { ready, detail: funnel ? 'UNSAFE: Funnel enabled. Remote access is public; disable Funnel manually before normal use.' : ready ? 'Private HTTPS Serve -> 127.0.0.1:3000; Funnel disabled. Employee access still depends on tailnet policy.' : 'Serve configuration missing/mismatched. Expected private HTTPS javlonbee.tail410de4.ts.net -> 127.0.0.1:3000. Nothing was reset.' };
  } catch { return { ready: false, detail: 'Tailscale Serve unavailable. Check installation, login and the Tailscale service. Local HotelOS can still run.' }; }
}
