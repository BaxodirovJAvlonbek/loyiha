// Build-time packaging only. No database, credentials, application data or volumes.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const root = fs.realpathSync(process.cwd());
if (process.platform !== 'linux' || !['/app', '/app/applet'].includes(root)) throw Error('Isolated Linux cloud build workspace required');
const remove = ['node_modules/prisma', 'node_modules/@prisma/engines', 'node_modules/@prisma/studio-core',
  'node_modules/@prisma/dev', 'node_modules/.cache', 'apps/web/.next-production/cache', 'apps/web/.next-typegen'];
for (const relative of remove) {
  const target = path.resolve(root, relative);
  if (!target.startsWith(root + '/') || !relative.startsWith('node_modules/') && !relative.startsWith('apps/web/.next-')) throw Error('Unsafe cloud build cleanup path');
  // Bun stores packages behind links. Resolve only these known build-only package
  // targets and verify containment before removing their actual bytes.
  if (relative.startsWith('node_modules/') && fs.existsSync(target)) {
    const actual = fs.realpathSync(target);
    if (!actual.startsWith(path.join(root, 'node_modules') + '/')) throw Error('Cloud dependency target escaped workspace');
    if (actual !== target) fs.rmSync(actual, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
  fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
}
const require = createRequire(path.join(root, 'package.json'));
const apiRequire = createRequire(path.join(root, 'apps/api/package.json'));
apiRequire('reflect-metadata');
for (const dependency of ['@nestjs/core', '@prisma/client', '@prisma/adapter-pg', 'grammy']) apiRequire.resolve(dependency);
require.resolve('typescript');
apiRequire(path.join(root, 'apps/api/dist/app.js'));
const webRequire = createRequire(path.join(root, 'apps/web/package.json'));
webRequire.resolve('next');
let bytes = 0;
function size(directory) {
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, item.name);
    if (item.isSymbolicLink()) continue;
    if (item.isDirectory()) size(target);
    else if (item.isFile()) bytes += fs.statSync(target).size;
  }
}
size(root);
console.info(`Cloud runtime packaging: Prisma CLI/build engines removed after generation; dependency imports passed; regular files ${Math.ceil(bytes / 1048576)} MiB.`);
