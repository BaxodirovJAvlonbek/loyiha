import { Client } from 'pg';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile, rename, unlink, readdir, stat, chmod, copyFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { pathToFileURL, URL } from 'node:url';
import process from 'node:process';
import console from 'node:console';

const run = promisify(execFile);
const tables = ['Room','User','Guest','Stay','StayGuest','Payment','CleaningTask','CheckoutReport','Document','AuditLog','Notification','BreakfastReportSnapshot'];
const checksum = bytes => createHash('sha256').update(bytes).digest('hex');
async function fileChecksum(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
function pgEnvironment(databaseUrl) {
  const url = new URL(databaseUrl);
  return { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGSSLMODE: url.searchParams.get('sslmode') ?? 'prefer' };
}
const binary = name => process.env.PG_BIN ? join(process.env.PG_BIN, `${name}${process.platform === 'win32' ? '.exe' : ''}`) : name;
export async function backupDatabase(databaseUrl, directory, options = {}) {
  const folder = resolve(directory);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await chmod(folder, 0o700);
  const base = `hotelos-${new Date().toISOString().replace(/[:.]/g,'-')}-${randomBytes(4).toString('hex')}`;
  const partial = join(folder, `${base}.dump.partial`);
  const archive = join(folder, `${base}.dump`);
  const client = new Client({ connectionString: databaseUrl }); await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshot = (await client.query('SELECT pg_export_snapshot() AS id')).rows[0].id;
    const counts = {};
    for (const table of tables) counts[table] = Number((await client.query(`SELECT count(*) AS total FROM "${table}"`)).rows[0].total);
    const documents = (await client.query('SELECT id,checksum FROM "Document" WHERE "pdfBytes" IS NOT NULL ORDER BY id')).rows;
    await run(binary('pg_dump'), ['--format=custom','--no-owner','--no-privileges',`--snapshot=${snapshot}`,`--file=${partial}`], { env: pgEnvironment(databaseUrl), windowsHide: true, maxBuffer: 1048576 });
    await client.query('COMMIT');
    await chmod(partial, 0o600); await rename(partial, archive);
    const manifest = { version: 1, createdAt: new Date().toISOString(), archiveChecksum: await fileChecksum(archive), counts, documents };
    let output = archive;
    if (options.recipient) {
      output = `${archive}.age`;
      try { await run(process.env.AGE_BIN ?? 'age', ['-r', options.recipient, '-o', output, archive], { windowsHide: true }); }
      catch (error) { await unlink(output).catch(() => {}); await unlink(archive).catch(() => {}); throw error; }
      await chmod(output, 0o600); await unlink(archive);
    }
    const manifestPath = `${output}.json`;
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
    if (options.copyDirectory) {
      if (!options.recipient) throw new Error('Off-host copies require encryption');
      const copyDirectory = resolve(options.copyDirectory); await mkdir(copyDirectory, { recursive: true, mode: 0o700 });
      await chmod(copyDirectory, 0o700);
      await copyFile(output, join(copyDirectory, `${base}.dump.age`)); await copyFile(manifestPath, join(copyDirectory, `${base}.dump.age.json`));
      await chmod(join(copyDirectory, `${base}.dump.age`), 0o600); await chmod(join(copyDirectory, `${base}.dump.age.json`), 0o600);
    }
    const retainDays = options.retainDays ?? 30;
    if (!Number.isInteger(retainDays) || retainDays < 7 || retainDays > 3650) throw new Error('Backup retention must be between 7 and 3650 days');
    for (const file of await readdir(folder)) if (/^hotelos-\d{4}-\d{2}-\d{2}T[\d-]+Z-[a-f0-9]{8}\.dump(?:\.age)?(?:\.json)?$/.test(file)) {
      const path = join(folder, file); const info = await stat(path);
      if (info.isFile() && info.mtimeMs < Date.now() - retainDays * 86400000) await unlink(path);
    }
    return { archive: output, manifestPath, manifest };
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); await unlink(partial).catch(() => {}); throw error; }
  finally { await client.end(); }
}
export async function verifyRestore(databaseUrl, archive, manifestPath) {
  // Always allocate a new random database. There is no option to overwrite a named target.
  const source = new URL(databaseUrl);
  const name = `hotelos_recovery_test_${randomBytes(12).toString('hex')}`;
  const admin = new Client({ connectionString: databaseUrl }); await admin.connect();
  const target = new URL(databaseUrl); target.pathname = `/${name}`;
  let created = false;
  try {
    if (!/^hotelos_recovery_test_[a-f0-9]{24}$/.test(name) || source.pathname === target.pathname) throw new Error('Unsafe recovery target');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (await fileChecksum(archive) !== manifest.archiveChecksum) throw new Error('Backup checksum mismatch; decrypt encrypted archives before verification');
    await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`); created = true;
    await run(binary('pg_restore'), ['--exit-on-error','--no-owner','--no-privileges',`--dbname=${name}`,resolve(archive)], { env: pgEnvironment(target.toString()), windowsHide: true, maxBuffer: 1048576 });
    const check = new Client({ connectionString: target.toString() }); await check.connect();
    try {
      for (const table of tables) if (Number((await check.query(`SELECT count(*) AS total FROM "${table}"`)).rows[0].total) !== manifest.counts[table]) throw new Error(`Recovery row count mismatch: ${table}`);
      const docs = (await check.query('SELECT id,checksum,"pdfBytes" FROM "Document" WHERE "pdfBytes" IS NOT NULL ORDER BY id')).rows;
      for (const doc of docs) if (checksum(doc.pdfBytes) !== doc.checksum || !manifest.documents.some(saved => saved.id === doc.id && saved.checksum === doc.checksum)) throw new Error('Recovered PDF checksum mismatch');
      const invalid = await check.query(`SELECT s.id FROM "Stay" s JOIN "Room" r ON r.id=s."roomId" LEFT JOIN "StayGuest" g ON g."stayId"=s.id WHERE s.status='ACTIVE' GROUP BY s.id,r.id HAVING NOT r.sellable OR r.number=9 OR r.occupancy<>'OCCUPIED' OR count(g."guestId")<1 OR count(g."guestId")>r.capacity OR count(*) FILTER(WHERE g."isPrimary")<>1`);
      if (invalid.rowCount) throw new Error('Recovered active-stay integrity check failed');
      return { verified: true, documents: docs.length, tables: tables.length };
    } finally { await check.end(); }
  } finally {
    if (created && /^hotelos_recovery_test_[a-f0-9]{24}$/.test(name)) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    await admin.end();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const databaseUrl = process.env.DATABASE_URL;
  const operation = process.argv[2] === 'verify' ? verifyRestore(databaseUrl, process.argv[3], process.argv[4]) :
    process.env.NODE_ENV === 'production' && !process.env.BACKUP_ENCRYPTION_RECIPIENT ? Promise.reject(new Error('Production backup encryption is required')) :
    backupDatabase(databaseUrl, process.env.BACKUP_DIR ?? './backups', { recipient: process.env.BACKUP_ENCRYPTION_RECIPIENT, copyDirectory: process.env.BACKUP_COPY_DIR || undefined, retainDays: Number(process.env.BACKUP_RETENTION_DAYS ?? 30) });
  operation.then(result => console.info(JSON.stringify('verified' in result ? result : { backupCreated: true }))).catch(() => { console.error('Database backup/recovery failed. No production restore was attempted; inspect protected service health and configuration.'); process.exitCode = 1; });
}
