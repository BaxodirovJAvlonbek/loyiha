import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { resolve, relative, isAbsolute } from 'node:path';
import { rm } from 'node:fs/promises';
import EmbeddedPostgres from 'embedded-postgres';

export async function nativePostgres() {
  const probe = createServer();
  await new Promise<void>(done => probe.listen(0, '127.0.0.1', done));
  const address = probe.address();
  if (!address || typeof address === 'string') throw new Error('Cannot allocate database port');
  const port = address.port;
  await new Promise<void>((done, reject) => probe.close(error => error ? reject(error) : done()));
  const password = randomBytes(24).toString('hex');
  const databaseDir = resolve('.test-db', randomBytes(12).toString('hex'));
  const server = new EmbeddedPostgres({ databaseDir, user: 'postgres', password, port, persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    authMethod: 'scram-sha-256', createPostgresUser: false, autoRehydrateSymlinks: true,
    postgresFlags: ['-h', '127.0.0.1'], onLog: () => {}, onError: () => {},
  });
  await server.initialise();
  await server.start();
  return { url: `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`, close: async () => {
    await server.stop();
    // Windows can retain a database handle briefly after postgres exits.
    const child = relative(resolve('.test-db'), databaseDir);
    if (!child || child.startsWith('..') || isAbsolute(child)) throw new Error('Unsafe test database cleanup path');
    await rm(databaseDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  } };
}
