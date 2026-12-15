import { createApp } from './app';
import { exposeRuntime } from '../../../scripts/windows/runtime-control.mjs';
import { authInstance, recentAuthDiagnostics } from './auth-diagnostics';

async function main() {
  const app = await createApp();
  try {
    await app.listen(Number(process.env.API_PORT ?? 3001), process.env.API_HOST ?? '127.0.0.1');
    if (process.env.HOTELOS_LOCAL_CONTROL === '1') await exposeRuntime(process.env.HOTELOS_DEMO === '1' ? 'demo-api' : 'api', () => ({ state: 'running', port: Number(process.env.API_PORT ?? 3001), authInstance, authDiagnostics: recentAuthDiagnostics() }), () => app.close());
  } catch (error) { await app.close(); throw error; }
}
void main()
  .catch(() => { console.error('API ishga tushmadi'); process.exitCode = 1; });
