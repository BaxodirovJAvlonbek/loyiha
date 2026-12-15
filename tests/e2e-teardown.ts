import { readFile } from 'node:fs/promises';
export default async function teardown() {
  const path = '.test-db/e2e-auth.json';
  let shutdownKey: string;
  try { shutdownKey = (JSON.parse(await readFile(path, 'utf8')) as { shutdownKey: string }).shutdownKey; }
  catch { return; }
  await fetch('http://127.0.0.1:3201/__test_shutdown', { method: 'POST', headers: { 'x-test-shutdown': shutdownKey } });
  const deadline = Date.now() + 15000;
  for (;;) {
    try { await readFile(path); } catch { return; }
    if (Date.now() > deadline) throw new Error('Browser test database did not finish cleanup');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
