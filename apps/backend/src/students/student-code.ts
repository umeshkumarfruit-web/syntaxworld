import type { Prisma } from '../generated/prisma/client';

/**
 * STU-BR01-2026-00042: branch + year counter (row lock, race-safe).
 * Used by admin admission and student self-registration. Never generated on the client.
 */
export async function nextStudentCode(
  tx: Prisma.TransactionClient,
  branchId: string,
  branchCode: string,
): Promise<string> {
  const year = new Date().getFullYear();
  const rows = await tx.$queryRaw<{ last_value: number }[]>`
    INSERT INTO branch_counters (branch_id, counter_type, year, last_value)
    VALUES (${branchId}::uuid, 'student'::"CounterType", ${year}, 1)
    ON CONFLICT (branch_id, counter_type, year)
    DO UPDATE SET last_value = branch_counters.last_value + 1
    RETURNING last_value`;
  const n = rows[0].last_value;
  return `STU-${branchCode}-${year}-${String(n).padStart(5, '0')}`;
}
