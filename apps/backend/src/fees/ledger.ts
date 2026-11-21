import { ApiError } from '../common/api-error';
import type { InstallmentStatus, Prisma } from '../generated/prisma/client';
import { fmt, minMoney, type Money, ZERO } from './money';

type Tx = Prisma.TransactionClient;

/**
 * Fee account ka bahi-khata: paisa aana (allocate) aur wapas jaana (void / refund).
 * Har function transaction ke andar, account row lock ke baad hi chalna chahiye.
 */

export async function lockAccount(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM student_fee_accounts WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.studentFeeAccount.findUniqueOrThrow({
    where: { id },
    select: {
      id: true,
      instituteId: true,
      branchId: true,
      status: true,
      grossAmount: true,
      discountAmount: true,
      netAmount: true,
      paidAmount: true,
      balanceAmount: true,
      enrollment: { select: { status: true, studentId: true } },
    },
  });
}

function statusFor(amountDue: Money, amountPaid: Money, current: InstallmentStatus) {
  if (current === 'waived' && amountDue.eq(0)) return 'waived' as const;
  if (amountPaid.gt(0) && amountPaid.eq(amountDue)) return 'paid' as const;
  if (amountPaid.gt(0)) return 'partial' as const;
  return 'pending' as const;
}

/** Payment ko EMI mein baantna: sabse purani due EMI pehle (due date, phir seq) */
export async function allocate(tx: Tx, accountId: string, amount: Money) {
  const items = await tx.feeInstallment.findMany({
    where: { feeAccountId: accountId, status: { in: ['pending', 'partial', 'overdue'] } },
    orderBy: [{ dueDate: 'asc' }, { seq: 'asc' }],
    select: { id: true, amountDue: true, amountPaid: true, status: true },
  });
  const out: { installmentId: string; amount: Money }[] = [];
  let left = amount;
  for (const i of items) {
    if (left.lte(0)) break;
    const open = i.amountDue.sub(i.amountPaid);
    if (open.lte(0)) continue;
    const take = minMoney(open, left);
    const paid = i.amountPaid.add(take);
    await tx.feeInstallment.update({
      where: { id: i.id },
      data: { amountPaid: paid, status: statusFor(i.amountDue, paid, i.status) },
    });
    out.push({ installmentId: i.id, amount: take });
    left = left.sub(take);
  }
  if (left.gt(0)) {
    throw ApiError.unprocessable(
      'AMOUNT_EXCEEDS_BALANCE',
      `${fmt(left)} could not be placed in any installment`,
    );
  }
  return out;
}

/** Diye gaye EMI se paisa wapas nikaalna (void / refund). EMI phir se khul jaati hai. */
export async function unallocate(tx: Tx, parts: { installmentId: string; amount: Money }[]) {
  for (const p of parts) {
    if (p.amount.lte(0)) continue;
    const i = await tx.feeInstallment.findUniqueOrThrow({
      where: { id: p.installmentId },
      select: { amountDue: true, amountPaid: true, status: true },
    });
    const paid = i.amountPaid.sub(p.amount);
    if (paid.lt(0)) throw new Error('Installment paid amount would go below zero');
    await tx.feeInstallment.update({
      where: { id: p.installmentId },
      data: { amountPaid: paid, status: statusFor(i.amountDue, paid, i.status) },
    });
  }
}

/**
 * Account ke totals badalna. delta > 0 = paisa aaya, delta < 0 = paisa wapas gaya.
 * Status: balance 0 -> settled; warna open (ya closedStatus agar diya ho).
 */
export async function changePaid(
  tx: Tx,
  acc: { id: string; paidAmount: Money; balanceAmount: Money },
  delta: Money,
  closedStatus?: 'refunded',
) {
  const paid = acc.paidAmount.add(delta);
  const balance = acc.balanceAmount.sub(delta);
  if (paid.lt(0) || balance.lt(0)) throw new Error('Fee account would go negative');
  await tx.studentFeeAccount.update({
    where: { id: acc.id },
    data: {
      paidAmount: paid,
      balanceAmount: balance,
      status: closedStatus ?? (balance.eq(0) ? 'settled' : 'open'),
    },
  });
  return { paid, balance };
}

export const sumMoney = (xs: Money[]) => xs.reduce((s, x) => s.add(x), ZERO);
