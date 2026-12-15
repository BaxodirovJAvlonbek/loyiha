import 'dotenv/config';
import { access, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { Database } from '../apps/api/src/database';
import { HousekeepingService } from '../apps/api/src/housekeeping';

// Deliberately scoped maintenance operation; no room reset, seed or bulk repair.
async function main() {
  const actorId = process.argv[2];
  const backup = resolve(process.argv[3] ?? '');
  if (!actorId || !backup.includes('before-workflow-v2')) throw new Error('Provide the authorized ADMIN ID and protected pre-repair backup');
  await access(backup); const data = await readFile(backup);
  if (data.subarray(0, 5).toString() !== 'PGDMP') throw new Error('Valid PostgreSQL custom backup required');
  const db = new Database();
  try {
    await db.user.findFirstOrThrow({ where: { id: actorId, role: 'ADMIN', active: true } });
    const counts = async () => ({ guests: await db.guest.count(), stays: await db.stay.count(), payments: await db.payment.count(), tasks: await db.cleaningTask.count(), documents: await db.document.count() });
    const before = await counts(); const service = new HousekeepingService(db);
    await service.setPolicy(false, actorId);
    const results = [];
    for (const number of [2, 8]) {
      const room = await db.room.findUniqueOrThrow({ where: { number } });
      try { const result = await service.reconcileRoom(room.id, actorId); results.push({ number, cleanliness: result.room.cleanliness, replayed: result.replayed, taskId: result.taskId }); }
      catch (error) { results.push({ number, blocked: error instanceof Error ? error.message : 'Correction blocked' }); }
    }
    const after = await counts();
    const report = { backup, backupSha256: createHash('sha256').update(data).digest('hex'), actorId, before, after, results };
    await writeFile(resolve('backups/workflow-v2-repair-result.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
    console.log(JSON.stringify(report, null, 2));
    if (JSON.stringify(before) !== JSON.stringify(after) || results.some(row => 'blocked' in row)) process.exitCode = 1;
  } finally { await db.$disconnect(); }
}
main().catch(() => { console.error('Scoped repair failed; existing records were not reset. Inspect guarded correction results.'); process.exitCode = 1; });
