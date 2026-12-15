import { readFile, mkdir, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parse } from 'dotenv';
import { projectRoot } from './runtime-control.mjs';

export const execute = promisify(execFile);
export async function configuration(root = projectRoot, inherited = process.env) {
  const file = parse(await readFile(join(root, '.env')));
  const env = { ...file, ...inherited };
  // Explicit local launcher settings do not rewrite .env or the normal commands.
  const malformedToken = Boolean(env.TELEGRAM_BOT_TOKEN && !/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(env.TELEGRAM_BOT_TOKEN));
  const malformedSecret = Boolean(env.INTERNAL_WORKER_SECRET && env.INTERNAL_WORKER_SECRET.length < 32);
  return { env, botConfigurationError: malformedToken || malformedSecret, botConfigured: Boolean(env.TELEGRAM_BOT_TOKEN && env.INTERNAL_WORKER_SECRET?.length >= 32 && !malformedToken) };
}
export function sanitizer(env) {
  const values = [];
  for (const [key, value] of Object.entries(env)) {
    if (value && /password|secret|token|credential|database_url|redis_url/i.test(key)) values.push(String(value), encodeURIComponent(String(value)));
    if (typeof value === 'string' && /^(?:postgres(?:ql)?|rediss?):\/\//.test(value)) {
      try { const url = new URL(value); if (url.password) values.push(url.password, decodeURIComponent(url.password)); } catch { /* malformed configuration is never echoed */ }
    }
  }
  const secrets = [...new Set(values)].sort((a, b) => b.length - a.length);
  return input => {
    // eslint-disable-next-line no-control-regex -- Strip terminal escapes/control characters from untrusted service output.
    let text = String(input).replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
    for (const value of secrets) text = text.split(value).join('[REDACTED]');
    return text.replace(/\b\d{5,}:[A-Za-z0-9_-]{20,}\b/g, '[TELEGRAM_TOKEN]').replace(/(Bearer\s+)\S+/gi, '$1[REDACTED]').replace(/\b(postgres(?:ql)?|rediss?):\/\/[^\s]+/gi, '$1://[REDACTED]').replace(/("[A-Za-z_]*(?:password|token|secret|authorization)[A-Za-z_]*"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, '$1"[REDACTED]"').replace(/((?:password|token|secret)\s*[=:]\s*)[^\s,;]+/gi, '$1[REDACTED]').slice(0, 8192);
  };
}
export async function logger(service, env, root = projectRoot, terminal = false) {
  const folder = join(root, 'logs'); await mkdir(folder, { recursive: true }); const clean = sanitizer(env);
  let pending = Promise.resolve();
  const write = text => {
    const safe = clean(text); if (terminal) console.log(safe);
    pending = pending.then(() => appendFile(join(folder, `${service}-${new Date().toISOString().slice(0, 10)}.log`), `${new Date().toISOString()} ${safe}\n`, { mode: 0o600 }));
  };
  return { write, flush: () => pending };
}
export function logStream(stream, log, prefix) {
  const decoder = new TextDecoder(); let buffer = ''; let discarding = false;
  stream.on('data', bytes => {
    buffer += decoder.decode(bytes, { stream: true });
    if (discarding) { const newline = buffer.indexOf('\n'); if (newline < 0) { buffer = ''; return; } buffer = buffer.slice(newline + 1); discarding = false; }
    const lines = buffer.split(/\r?\n/); buffer = lines.pop() ?? '';
    for (const line of lines) if (line.trim()) log.write(`${prefix} ${line}`);
    if (buffer.length > 16384) { log.write(`${prefix} Oversized log line suppressed.`); buffer = ''; discarding = true; }
  });
  stream.on('end', () => { buffer += decoder.decode(); if (!discarding && buffer.trim()) log.write(`${prefix} ${buffer}`); buffer = ''; });
}
export async function waitFor(label, probe, timeout = 90000, interval = 1000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await probe()) return; await new Promise(accept => setTimeout(accept, Math.min(interval, Math.max(0, deadline - Date.now())))); }
  throw new Error(`${label}: readiness timeout (${Math.round(timeout / 1000)}s). Check STATUS-HOTELOS.bat and logs.`);
}
export async function http(url, expected) {
  try { const response = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: 'error', cache: 'no-store' }); return response.ok && await expected(response); } catch { return false; }
}
export function hiddenDetached(file, args, options = {}) {
  const child = spawn(file, args, { ...options, detached: true, windowsHide: true, stdio: 'ignore' });
  child.on('error', () => {}); child.unref(); return child;
}
