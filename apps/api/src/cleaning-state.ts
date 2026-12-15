import { Prisma } from '@prisma/client';

export const unfinished = ['PENDING', 'IN_PROGRESS'] as const;
export async function cleaningAudit(tx: Prisma.TransactionClient, actorId: string | null, action: string, id: string, metadata?: Prisma.InputJsonObject) {
  await tx.auditLog.create({ data: { actorId, action, entityType: 'CleaningTask', entityId: id, metadata } });
}
// Caller holds the room lock. Cancellation, room repair and audit are part of its transaction.
export async function cancelRoomLights(tx: Prisma.TransactionClient, roomId: string, date: Date, reason: string, actorId: string | null, restoreRoom = false) {
  const tasks = await tx.cleaningTask.findMany({ where: { roomId, serviceDate: { lte: date }, type: 'LIGHT_CLEANING', status: { in: [...unfinished] } } });
  for (const task of tasks) {
    await tx.cleaningTask.update({ where: { id: task.id }, data: { status: 'CANCELLED', cancellationReason: reason } });
    await cleaningAudit(tx, actorId, 'CLEANING_CANCELLED', task.id, { previousStatus: task.status, reason });
    if (restoreRoom && task.status === 'IN_PROGRESS') {
      const room = await tx.room.findUniqueOrThrow({ where: { id: roomId } });
      if (room.cleanliness === 'CLEANING' && !await tx.cleaningTask.count({ where: { roomId, type: 'FULL_CLEANING', status: { in: [...unfinished] } } })) {
        await tx.room.update({ where: { id: roomId }, data: { cleanliness: task.previousCleanliness ?? 'DIRTY', version: { increment: 1 } } });
      }
    }
  }
}
