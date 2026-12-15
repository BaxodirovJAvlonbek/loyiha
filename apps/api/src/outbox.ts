import { Prisma } from '@prisma/client';

export async function enqueue(tx: Prisma.TransactionClient, user: { id: string; telegramVersion: number }, type: string, key: string, payload: Prisma.InputJsonObject, serviceDate?: Date, channel = 'TELEGRAM') {
  return tx.notification.upsert({ where: { deliveryKey: key }, update: {}, create: {
    userId: user.id, recipientVersion: user.telegramVersion, type, deliveryKey: key, payload, serviceDate, channel,
  } });
}
export async function managerAlert(tx: Prisma.TransactionClient, taskId: string, serviceDate: Date) {
  const managers = await tx.user.findMany({ where: { active: true, role: { in: ['ADMIN', 'RECEPTIONIST'] } }, select: { id: true, telegramVersion: true } });
  for (const user of managers) await enqueue(tx, user, 'UNASSIGNED_CLEANING_ALERT', `unassigned:${taskId}:${user.id}`, { taskId }, serviceDate, 'IN_APP');
}
// Transactional logical event. No network or Redis calls may happen here.
export async function cleaningNotification(tx: Prisma.TransactionClient, task: { id: string; assignedToId: string | null; serviceDate: Date; type: string }) {
  if (!task.assignedToId && process.env.HOUSEKEEPING_AUTO_ASSIGN_SINGLE === 'true') {
    const candidates = await tx.user.findMany({ where: { active: true, role: 'HOUSEKEEPER' }, select: { id: true }, take: 2 });
    if (candidates.length === 1) {
      task = { ...task, assignedToId: candidates[0]!.id };
      await tx.cleaningTask.update({ where: { id: task.id }, data: { assignedToId: task.assignedToId } });
      await tx.auditLog.create({ data: { action: 'CLEANING_ASSIGNED', entityType: 'CleaningTask', entityId: task.id, metadata: { assignedToId: task.assignedToId, previousAssignedToId: null, source: 'EXPLICIT_SINGLE_HOUSEKEEPER_POLICY' } } });
    }
  }
  if (!task.assignedToId) { await managerAlert(tx, task.id, task.serviceDate); return; }
  await tx.notification.updateMany({ where: { type: 'UNASSIGNED_CLEANING_ALERT', resolvedAt: null, payload: { path: ['taskId'], equals: task.id } }, data: { resolvedAt: new Date() } });
  const user = await tx.user.findUniqueOrThrow({ where: { id: task.assignedToId }, select: { id: true, telegramVersion: true, role: true, active: true } });
  if (user.role !== 'HOUSEKEEPER' || !user.active) return;
  const type = task.type === 'FULL_CLEANING' ? 'NEW_FULL_CLEANING' : 'TASK_ASSIGNED';
  await enqueue(tx, user, type, `${type}:${task.id}:${user.id}:v${user.telegramVersion}`, { taskId: task.id }, task.serviceDate);
}
