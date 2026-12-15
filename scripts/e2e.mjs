import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { resolve } from 'node:path';

// Keep acceptance builds separate from a running local reception workspace.
const env = { ...process.env, HOTELOS_BUILD_DIR: '.next-e2e' };
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run this script through npm run test:e2e');
const build = spawnSync(process.execPath, [npm, 'run', 'build'], { env, stdio: 'inherit', windowsHide: true });
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);
const tests = spawnSync(process.execPath, [resolve('node_modules/@playwright/test/cli.js'), 'test', ...process.argv.slice(2)], { env, stdio: 'inherit', windowsHide: true });
if (tests.error) throw tests.error;
process.exit(tests.status ?? 1);
