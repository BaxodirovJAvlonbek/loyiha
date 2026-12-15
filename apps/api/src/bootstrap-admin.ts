import 'dotenv/config';
import { Database } from './database';
import { hashPassword, passwordSchema, usernameSchema } from './auth';
import { parse } from './validation';

export async function bootstrapAdmin(db: Database, username: string, password: string) {
  const normalized = parse(usernameSchema, username);
  const passwordHash = await hashPassword(parse(passwordSchema, password));
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(650022)::text`;
    if (await tx.user.count({ where: { role: 'ADMIN' } })) throw new Error('Administrator already exists; use account management.');
    const user = await tx.user.create({ data: { username: normalized, passwordHash, role: 'ADMIN', employeeProfile: { create: { displayName: normalized } } } });
    await tx.auditLog.create({ data: { actorId: user.id, action: 'ADMIN_BOOTSTRAPPED', entityType: 'User', entityId: user.id } });
    return { id: user.id, username: user.username };
  });
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/bootstrap-admin.ts')) {
  const db = new Database();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!password) throw new Error('Set BOOTSTRAP_ADMIN_PASSWORD in the current process environment.');
  bootstrapAdmin(db, process.env.BOOTSTRAP_ADMIN_USERNAME ?? 'admin', password)
    .then(() => console.info('Administrator created. Clear the bootstrap environment variable.'))
    .catch(() => { console.error('Administrator creation failed: check credentials and existing accounts.'); process.exitCode = 1; })
    .finally(() => db.$disconnect());
}

