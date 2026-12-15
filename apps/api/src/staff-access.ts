import { ForbiddenException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';

export const managerRoles: Role[] = ['ADMIN', 'RECEPTIONIST'];
export const housekeepingRoles: Role[] = [...managerRoles, 'HOUSEKEEPER'];
export async function staff(tx: Prisma.TransactionClient, id: string, roles: Role[], lock = false) {
  if (lock) await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id}::uuid FOR SHARE`;
  const user = await tx.user.findUnique({ where: { id }, select: { id: true, role: true, active: true } });
  if (!user?.active || !roles.includes(user.role)) throw new ForbiddenException('Bu amal uchun faol, vakolatli xodim talab qilinadi');
  return user;
}
