import type { Prisma } from '../generated/prisma/client';

/**
 * Auto batch code: <COURSE-CODE>-01, -02, ... per branch (first linked course).
 * No course -> BATCH-01. Max 20 chars (prefix trimmed). Race: unique(branchId, code)
 * catches it and the caller retries.
 */
export async function nextBatchCode(
  tx: Prisma.TransactionClient,
  branchId: string,
  courseCode: string | null,
): Promise<string> {
  const prefix = (courseCode ?? 'BATCH').toUpperCase().slice(0, 16).replace(/-+$/, '') || 'BATCH';
  // Deleted rows too: unique index covers them
  const rows = await tx.batch.findMany({
    where: { branchId, code: { startsWith: `${prefix}-` } },
    select: { code: true },
  });
  let max = 0;
  for (const r of rows) {
    const tail = r.code.slice(prefix.length + 1);
    if (/^\d+$/.test(tail)) max = Math.max(max, Number(tail));
  }
  const n = String(max + 1).padStart(2, '0');
  return `${prefix}-${n}`.slice(0, 20);
}
