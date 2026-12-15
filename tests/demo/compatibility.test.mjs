import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { projectRoot } from '../../scripts/windows/runtime-control.mjs';
import { systemEnvironment } from '../../scripts/demo/safety.mjs';
const require = createRequire(import.meta.url);

test('classic client parses as ES2018 and avoids known unsupported modern CSS/API dependencies', async () => {
  const js = await readFile(join(projectRoot, 'apps/demo-web/demo.js'), 'utf8');
  const css = await readFile(join(projectRoot, 'apps/demo-web/demo.css'), 'utf8');
  require('acorn').parse(js, { ecmaVersion: 2018, sourceType: 'script' });
  require('acorn').parse(await readFile(join(projectRoot, 'apps/demo-web/demo-api.js'), 'utf8'), { ecmaVersion: 2018, sourceType: 'script' });
  assert.ok(!/toSorted|toReversed|Object\.groupBy|Promise\.withResolvers|\.replaceAll\(|\.at\(/.test(js));
  assert.ok(!/color-mix\(|oklch\(|@property|@layer|:has\(|@starting-style|text-wrap:\s*balance/.test(css));
  const html = await readFile(join(projectRoot, 'apps/demo-web/index.html'), 'utf8');
  assert.ok(!/type="module"|https?:\/\//.test(html)); assert.ok(html.includes('defer src="/demo.js"'));
});
test('demo mode refuses to start any bot/worker before polling or scheduling', { timeout: 10000 }, async () => {
  const child = spawn(process.execPath, ['--import', 'tsx', 'apps/bot/src/main.ts'], { cwd: projectRoot, env: { ...systemEnvironment(), HOTELOS_DEMO: '1', TELEGRAM_BOT_TOKEN: '99999999:' + 'x'.repeat(35) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let text = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { text += bytes.toString(); });
  const code = await new Promise(accept => child.on('exit', accept)); assert.equal(code, 1); assert.ok(!text.includes('x'.repeat(35))); assert.ok(text.includes('startup failed'));
});
