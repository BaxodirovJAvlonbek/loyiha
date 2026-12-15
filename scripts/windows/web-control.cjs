// Next's actual HTTP child owns the shutdown hook. npm/tsc/CLI wrappers do not.
const entry = process.argv[1]?.replaceAll('\\', '/');
const productionServer = entry?.endsWith('/next/dist/bin/next') && process.argv[2] === 'start';
if (process.env.HOTELOS_LOCAL_CONTROL === '1' && (entry?.endsWith('/next/dist/server/lib/start-server.js') || productionServer)) {
  void import('./runtime-control.mjs').then(({ exposeRuntime }) => exposeRuntime('web', () => ({ state: 'running', host: '127.0.0.1', port: Number(process.argv[process.argv.indexOf('--port') + 1]) || 3000, mode: productionServer ? 'production' : 'development' }), () => {
    if (!process.listenerCount('SIGTERM')) throw new Error('Next shutdown handler is unavailable');
    process.emit('SIGTERM', 'SIGTERM');
  })).catch(() => { console.error('HotelOS web control could not start; refusing an unmanaged duplicate.'); process.exitCode = 1; if (process.listenerCount('SIGTERM')) process.emit('SIGTERM', 'SIGTERM'); else process.exit(1); });
}
