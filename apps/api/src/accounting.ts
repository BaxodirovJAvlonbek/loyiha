import { Prisma, type PaymentStatus } from '@prisma/client';

export function billing(totalAmount: bigint, payments: { amount: bigint; status: PaymentStatus }[]) {
  const paidAmount = payments.reduce((sum, payment) => payment.status === 'COMPLETED' ? sum + payment.amount : sum, 0n);
  return balance(totalAmount, paidAmount);
}
export function balance(totalAmount: bigint, paidAmount: bigint) {
  return { totalAmount, paidAmount,
    remainingBalance: totalAmount > paidAmount ? totalAmount - paidAmount : 0n,
    creditAmount: paidAmount > totalAmount ? paidAmount - totalAmount : 0n,
    paymentStatus: paidAmount >= totalAmount ? 'PAID' as const : paidAmount > 0n ? 'PARTIAL' as const : 'UNPAID' as const,
  };
}
export const withBilling = <T extends { totalAmount: bigint; payments: { amount: bigint; status: PaymentStatus }[] }>(stay: T) => ({ ...stay, ...billing(stay.totalAmount, stay.payments) });
export async function billingForStay(tx: Prisma.TransactionClient, stayId: string, total: bigint) {
  const result = await tx.payment.aggregate({ where: { stayId, status: 'COMPLETED' }, _sum: { amount: true } });
  return balance(total, result._sum.amount ?? 0n);
}
// Reused by summary, alerts and payment filtering. Numeric sums stay BIGINT.
export const balancesCte = Prisma.sql`WITH paid AS (
  SELECT "stayId", SUM(amount)::bigint AS amount FROM "Payment" WHERE status = 'COMPLETED' GROUP BY "stayId"
), balances AS (
  SELECT s.*, COALESCE(paid.amount, 0)::bigint AS "paidAmount",
    GREATEST(s."totalAmount" - COALESCE(paid.amount, 0), 0)::bigint AS "remainingBalance",
    CASE WHEN COALESCE(paid.amount,0) >= s."totalAmount" THEN 'PAID' WHEN COALESCE(paid.amount,0) > 0 THEN 'PARTIAL' ELSE 'UNPAID' END AS "paymentStatus"
  FROM "Stay" s LEFT JOIN paid ON paid."stayId" = s.id
)`;
