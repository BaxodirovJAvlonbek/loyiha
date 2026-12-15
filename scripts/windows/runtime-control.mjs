import net from 'node:net';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const rootKey = createHash('sha256').update(projectRoot.toLowerCase()).digest('hex').slice(0, 24);
export const stateDirectory = join(projectRoot, '.hotelos', 'state');
export const pipeName = name => process.platform === 'win32' ? `\\\\.\\pipe\\hotelos-${name}` : join(process.env.TMPDIR || '/tmp', `hotelos-${name}.sock`);
export const runtimePath = role => join(stateDirectory, `${role}.json`);

export async function exclusivePipe(name) {
  const server = net.createServer(socket => socket.end());
  await new Promise((accept, reject) => { server.once('error', reject); server.listen(pipeName(name), accept); });
  server.unref();
  return () => new Promise(accept => server.close(accept));
}
export async function runtimeRequest(role, operation = 'status', timeout = 2500) {
  let record;
  try { record = JSON.parse(await readFile(runtimePath(role), 'utf8')); } catch { return null; }
  if (record.projectRoot !== projectRoot || record.role !== role || !/^[a-f0-9]{64}$/.test(record.token) || record.pipe !== pipeName(`${rootKey}-${role}`)) return null;
  return new Promise(accept => {
    const socket = net.createConnection(record.pipe); let text = ''; let done = false;
    const finish = result => { if (done) return; done = true; socket.destroy(); accept(result); };
    socket.setTimeout(timeout, () => finish(null)); socket.on('error', () => finish(null));
    socket.on('connect', () => socket.write(JSON.stringify({ operation, token: record.token }) + '\n'));
    socket.on('data', data => {
      text += data.toString(); if (text.length > 32768) return finish(null);
      if (!text.includes('\n')) return;
      try { const reply = JSON.parse(text.split('\n')[0]); finish(reply.id === record.id && reply.pid === record.pid && reply.projectRoot === projectRoot && reply.role === role ? reply : null); } catch { finish(null); }
    });
    socket.on('end', () => finish(null));
  });
}

// A live authenticated pipe, not a PID alone, proves ownership. No endpoint is public.
export async function exposeRuntime(role, health, stop, options = {}) {
  const record = { projectRoot, role, pid: process.pid, startedAt: new Date().toISOString(), id: randomBytes(16).toString('hex'), token: randomBytes(32).toString('hex'), pipe: pipeName(`${rootKey}-${role}`) };
  let stopping = false; const sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket); socket.once('close', () => sockets.delete(socket)); socket.setTimeout(3000, () => socket.destroy()); let input = '';
    socket.on('error', () => {});
    socket.on('data', bytes => {
      input += bytes.toString(); if (input.length > 4096) return socket.destroy(); if (!input.includes('\n')) return;
      let request; try { request = JSON.parse(input.split('\n')[0]); } catch { return socket.destroy(); }
      if (request.token !== record.token || !['status', 'stop'].includes(request.operation)) return socket.destroy();
      const reply = { projectRoot, role, pid: record.pid, startedAt: record.startedAt, id: record.id, stopping, ...health() };
      socket.end(JSON.stringify(reply) + '\n');
      if (request.operation === 'stop' && !stopping) {
        stopping = true;
        setImmediate(() => { void (async () => { await close(); try { await stop(); } catch { console.error(`HotelOS ${role} graceful shutdown failed; manual intervention required.`); } })(); });
      }
    });
  });
  await new Promise((accept, reject) => { server.once('error', reject); server.listen(record.pipe, accept); });
  server.unref();
  await mkdir(stateDirectory, { recursive: true, mode: 0o700 });
  const temporary = runtimePath(`${role}-${record.id}.tmp`);
  await writeFile(temporary, JSON.stringify(record), { mode: 0o600 }); await rename(temporary, runtimePath(role));
  let closed = false;
  async function close() {
    if (closed) return; closed = true;
    for (const socket of sockets) socket.end();
    await new Promise(accept => server.close(accept));
    try { const saved = JSON.parse(await readFile(runtimePath(role), 'utf8')); if (saved.id === record.id) await unlink(runtimePath(role)); } catch { /* stale records are never used to kill a PID */ }
  }
  if (options.onExit !== false) process.once('exit', () => { if (server.listening) server.close(); });
  return { close, record };
}
