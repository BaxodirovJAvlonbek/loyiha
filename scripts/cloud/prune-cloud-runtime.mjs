// Build-time packaging only. No database, credentials, application data or volumes.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const root = fs.realpathSync(process.cwd());
if (process.platform !== 'linux' || root !== '/app') throw Error('Isolated Linux cloud build workspace required');
const remove = ['node_modules/prisma', 'node_modules/@prisma/engines', 'node_modules/@prisma/studio-core',
  'node_modules/@prisma/dev', 'node_modules/.cache', 'apps/web/.next-production/cache', 'apps/web/.next-typegen'];
for (const relative of remove) {
  const target = path.resolve(root, relative);
  if (!target.startsWith(root + '/') || !relative.startsWith('node_modules/') && !relative.startsWith('apps/web/.next-')) throw Error('Unsafe cloud build cleanup path');
  // Remove only known generated dependency/cache entries; never traverse a symlink target.
  fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
}
const require = createRequire(path.join(root, 'package.json'));
require('reflect-metadata');
for (const dependency of ['@nestjs/core', '@prisma/client', '@prisma/adapter-pg', 'grammy', 'typescript']) require.resolve(dependency);
require(path.join(root, 'apps/api/dist/app.js'));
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
