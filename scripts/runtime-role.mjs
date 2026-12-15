import { Client } from 'pg';
import { pathToFileURL } from 'node:url';
import process from 'node:process';
import console from 'node:console';

export async function provisionRuntimeRole(databaseUrl, username, password) {
  if (!/^hotelos_app[a-z0-9_]{0,30}$/.test(username ?? '') || (password?.length ?? 0) < 24) throw new Error('Runtime role requires a hotelos_app-prefixed name and a 24+ character password');
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  const quote = value => `'${value.replace(/'/g, "''")}'`;
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=$1', [username]);
    if (existing.rows[0] && Object.values(existing.rows[0]).some(Boolean)) throw new Error('Refusing to alter a privileged existing role');
    if ((await client.query('SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname=$1', [username])).rowCount) throw new Error('Runtime role must not inherit other roles');
    if ((await client.query('SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid=d.datdba WHERE r.rolname=$1', [username])).rowCount) throw new Error('Runtime role must not own databases');
    if (!existing.rowCount) await client.query(`CREATE ROLE "${username}" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION`);
    await client.query(`ALTER ROLE "${username}" PASSWORD ${quote(password)}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO "${username}"`);
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await client.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO "${username}"`);
    await client.query(`GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO "${username}"`);
    await client.query(`REVOKE UPDATE,DELETE ON "AuditLog" FROM "${username}"`);
    await client.query(`REVOKE UPDATE,DELETE ON "Document" FROM "${username}"`);
    await client.query(`GRANT UPDATE(status) ON "Document" TO "${username}"`);
    await client.query(`REVOKE ALL ON "_prisma_migrations" FROM "${username}"`);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { await client.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  provisionRuntimeRole(process.env.DATABASE_URL, process.env.RUNTIME_DB_USER, process.env.RUNTIME_DB_PASSWORD)
    .then(() => console.info('Runtime database permissions configured.'))
    .catch(() => { console.error('Runtime database provisioning failed; check protected configuration and migration permissions.'); process.exitCode = 1; });
}
