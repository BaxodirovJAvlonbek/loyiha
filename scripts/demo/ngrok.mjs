import { readFile, writeFile, access } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { exactNgrokOrigin } from './safety.mjs';

export const ngrokRealm = 'HotelOS-DEMO';
export function validateNgrokConfiguration(value) {
  if (!value || value.version !== 1 || !isAbsolute(value.executable ?? '') || !/ngrok\.exe$/i.test(value.executable)
    || !/^[A-Za-z0-9_-]{20,200}$/.test(value.authtoken ?? '')
    || value.username !== 'demo_gate' || !/^Gate-[A-Za-z0-9_-]{32}$/.test(value.password ?? '')
    || !/^[a-f0-9]{64}$/.test(value.originSecret ?? '')) throw new Error('Private ngrok demo configuration is incomplete. Run SETUP-HOTELOS-DEMO-NGROK.bat.');
  exactNgrokOrigin(value.origin);
  return value;
}
export function ngrokPolicy(config) {
  validateNgrokConfiguration(config);
  return { on_http_request: [{ actions: [
    { type: 'basic-auth', config: { realm: ngrokRealm, credentials: [`${config.username}:${config.password}`], enforce: true } },
    { type: 'add-headers', config: { headers: { 'x-hotelos-demo-edge-key': config.originSecret } } },
  ] }] };
}
export function ngrokAgentConfiguration(config) {
  validateNgrokConfiguration(config);
  return { version: 3, agent: { authtoken: config.authtoken, web_addr: false, log: 'stdout', log_format: 'json', log_level: 'warn', update_check: false, remote_management: false } };
}
export async function readNgrokConfiguration(directory) {
  let config;
  try { config = validateNgrokConfiguration(JSON.parse(await readFile(join(directory, 'ngrok.json'), 'utf8'))); }
  catch { throw new Error('ngrok is not configured securely. Run SETUP-HOTELOS-DEMO-NGROK.bat first; no tunnel started.'); }
  return config;
}
export async function prepareNgrok(directory) {
  const config = await readNgrokConfiguration(directory);
  await access(config.executable);
  const privateAccess = await readFile(join(directory, 'DEMO-ACCESS.txt'), 'utf8');
  if (!privateAccess.includes(`Username: ${config.username}`) || !privateAccess.includes(`Password: ${config.password}`)) throw new Error('Protected access file is missing or inconsistent; no tunnel started.');
  const agentFile = join(directory, 'ngrok-agent.json'); const policyFile = join(directory, 'ngrok-policy.json');
  await writeFile(agentFile, JSON.stringify(ngrokAgentConfiguration(config)), { mode: 0o600 });
  await writeFile(policyFile, JSON.stringify(ngrokPolicy(config)), { mode: 0o600 });
  return { config, arguments: ['http', 'http://127.0.0.1:8089', '--url', config.origin, '--config', agentFile, '--traffic-policy-file', policyFile, '--inspect=false'] };
}
export async function ngrokRequest(origin, config, nonce, authenticated = false) {
  exactNgrokOrigin(origin);
  const headers = { 'user-agent': 'HotelOS-Demo-Readiness' };
  if (authenticated) headers.authorization = `Basic ${Buffer.from(`${config.username}:${config.password}`).toString('base64')}`;
  return fetch(`${origin}/?__demo_gate_probe=${encodeURIComponent(nonce)}`, { headers, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(8000) });
}
export function isNgrokChallenge(response) {
  return response.status === 401 && response.headers.get('www-authenticate')?.includes(`realm="${ngrokRealm}"`);
}
