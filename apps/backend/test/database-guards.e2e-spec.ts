/**
 * Database-level suraksha ke tests (raw SQL migration: triggers, CHECKs, composite FKs, partial uniques).
 * Har test ek transaction mein chalta hai jo end mein ROLLBACK hota hai - test DB mein kuch nahi bachta.
 */
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string, max: 2 }),
});

class Rollback extends Error {}

/** fn chalao, phir sab kuch rollback (positive tests ke liye) */
async function inRollback(fn: (tx: Tx) => Promise<void>): Promise<void> {
  try {
    await prisma.$transaction(async (tx) => {
      await fn(tx);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
}

/** Ek poora chain: institute -> branch -> users -> student -> batch -> enrollment -> fee account -> payment */
async function seed(tx: Tx) {
  const tag = randomUUID().slice(0, 8);
  const institute = await tx.institute.create({ data: { name: `Test ${tag}`, slug: `t-${tag}` } });
  const branch = await tx.branch.create({
    data: { instituteId: institute.id, code: 'BR01', name: 'Main' },
  });
  const admin = await tx.user.create({
    data: { instituteId: institute.id, email: `a-${tag}@t.test`, passwordHash: 'x' },
  });
  const studentUser = await tx.user.create({
    data: { instituteId: institute.id, email: `s-${tag}@t.test`, passwordHash: 'x' },
  });
  await tx.studentProfile.create({
    data: {
      userId: studentUser.id,
      instituteId: institute.id,
      homeBranchId: branch.id,
      studentCode: `STU-${tag}`,
      fullName: 'Test Student',
    },
  });
  const batch = await tx.batch.create({
    data: {
      instituteId: institute.id,
      branchId: branch.id,
      code: 'B1',
      name: 'Batch 1',
      startDate: new Date('2026-12-01'),
    },
  });
  const enrollment = await tx.studentEnrollment.create({
    data: {
      instituteId: institute.id,
      branchId: branch.id,
      batchId: batch.id,
      studentId: studentUser.id,
    },
  });
  const account = await tx.studentFeeAccount.create({
    data: {
      instituteId: institute.id,
      branchId: branch.id,
      enrollmentId: enrollment.id,
      grossAmount: '10000.00',
      netAmount: '10000.00',
      balanceAmount: '10000.00',
    },
  });
  const installment = await tx.feeInstallment.create({
    data: {
      feeAccountId: account.id,
      seq: 1,
      dueDate: new Date('2026-12-05'),
      amountDue: '5000.00',
    },
  });
  const payment = await tx.payment.create({
    data: {
      instituteId: institute.id,
      branchId: branch.id,
      studentId: studentUser.id,
      feeAccountId: account.id,
      amount: '1500.00',
      mode: 'cash',
      status: 'success',
      collectedById: admin.id,
      idempotencyKey: `idem-${tag}`,
    },
  });
  return {
    institute,
    branch,
    admin,
    studentUser,
    batch,
    enrollment,
    account,
    installment,
    payment,
  };
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Database guards (raw SQL migration)', () => {
  it('fixture chain can be created (sanity)', async () => {
    await inRollback(async (tx) => {
      const s = await seed(tx);
      expect(s.payment.amount.toString()).toBe('1500');
    });
  });

  describe('payments are immutable', () => {
    it('rejects changing the amount', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const s = await seed(tx);
          await tx.payment.update({ where: { id: s.payment.id }, data: { amount: '1.00' } });
        }),
      ).rejects.toThrow(/PAYMENT_IMMUTABLE/);
    });

    it('rejects deleting a payment', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const s = await seed(tx);
          await tx.payment.delete({ where: { id: s.payment.id } });
        }),
      ).rejects.toThrow(/APPEND_ONLY/);
    });

    it('rejects TRUNCATE on payments', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`TRUNCATE payments CASCADE`;
        }),
      ).rejects.toThrow(/APPEND_ONLY/);
    });

    it('allows a single void with reason, then freezes the payment', async () => {
      await inRollback(async (tx) => {
        const s = await seed(tx);
        const voided = await tx.payment.update({
          where: { id: s.payment.id },
          data: {
            status: 'voided',
            voidedAt: new Date(),
            voidedById: s.admin.id,
            voidReason: 'wrong entry',
          },
        });
        expect(voided.status).toBe('voided');
      });
      await expect(
        prisma.$transaction(async (tx) => {
          const s = await seed(tx);
          await tx.payment.update({
            where: { id: s.payment.id },
            data: {
              status: 'voided',
              voidedAt: new Date(),
              voidedById: s.admin.id,
              voidReason: 'x',
            },
          });
          await tx.payment.update({ where: { id: s.payment.id }, data: { voidReason: 'changed' } });
        }),
      ).rejects.toThrow(/voided payment cannot change/);
    });
  });

  describe('append-only tables', () => {
    it('rejects updating a receipt', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const s = await seed(tx);
          const r = await tx.receipt.create({
            data: { paymentId: s.payment.id, branchId: s.branch.id, receiptNo: 'RCP-1' },
          });
          await tx.receipt.update({ where: { id: r.id }, data: { receiptNo: 'RCP-2' } });
        }),
      ).rejects.toThrow(/APPEND_ONLY/);
    });

    it('rejects deleting a payment allocation', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const s = await seed(tx);
          const a = await tx.paymentAllocation.create({
            data: { paymentId: s.payment.id, installmentId: s.installment.id, amount: '1500.00' },
          });
          await tx.paymentAllocation.delete({ where: { id: a.id } });
        }),
      ).rejects.toThrow(/APPEND_ONLY/);
    });

    it('rejects updating and deleting audit logs', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const log = await tx.auditLog.create({
            data: { action: 'test.event', entityType: 'test' },
          });
          await tx.auditLog.update({ where: { id: log.id }, data: { action: 'tampered' } });
        }),
      ).rejects.toThrow(/APPEND_ONLY/);
      await expect(
        prisma.$transaction(async (tx) => {
          const log = await tx.auditLog.create({
            data: { action: 'test.event', entityType: 'test' },
          });
          await tx.auditLog.delete({ where: { id: log.id } });
        }),
      ).rejects.toThrow(/APPEND_ONLY/);
    });
  });

  describe('CHECK constraints', () => {
    it('rejects a zero or negative payment', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const s = await seed(tx);
          await tx.payment.create({
            data: {
              instituteId: s.institute.id,
              branchId: s.branch.id,
              studentId: s.studentUser.id,
              feeAccountId: s.account.id,
              amount: '0.00',
              mode: 'upi',
              idempotencyKey: `zero-${randomUUID()}`,
            },
          });
        }),
      ).rejects.toThrow(/payments_amount_positive/);
    });

    it('rejects a cash payment without collector', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const s = await seed(tx);
          await tx.payment.create({
            data: {
              instituteId: s.institute.id,
              branchId: s.branch.id,
              studentId: s.studentUser.id,
              feeAccountId: s.account.id,
              amount: '100.00',
              mode: 'cash',
              idempotencyKey: `cash-${randomUUID()}`,
            },
          });
        }),
      ).rejects.toThrow(/payments_cash_needs_collector/);
    });

    it('rejects installment amount_paid greater than amount_due', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const s = await seed(tx);
          await tx.feeInstallment.update({
            where: { id: s.installment.id },
            data: { amountPaid: '5000.01' },
          });
        }),
      ).rejects.toThrow(/fee_installments_amount_paid_range/);
    });
  });

  describe('tenant isolation at database level', () => {
    it('rejects linking a batch of institute A to a branch of institute B (composite FK)', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const a = await seed(tx);
          const b = await seed(tx);
          await tx.batch.create({
            data: {
              instituteId: a.institute.id,
              branchId: b.branch.id, // doosre institute ki branch
              code: 'X',
              name: 'Cross tenant',
              startDate: new Date('2026-12-01'),
            },
          });
        }),
      ).rejects.toThrow(/foreign key|Foreign key/);
    });
  });

  describe('partial unique indexes', () => {
    it('rejects the same all-branches role twice for one user', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const s = await seed(tx);
          const role = await tx.role.create({
            data: { instituteId: s.institute.id, key: 'super_admin', name: 'Super Admin' },
          });
          const data = { instituteId: s.institute.id, userId: s.admin.id, roleId: role.id };
          await tx.userRole.create({ data });
          await tx.userRole.create({ data });
        }),
      ).rejects.toThrow(/Unique constraint|unique/i);
    });

    it('rejects duplicate system role keys (institute_id NULL)', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          const key = `sys_${randomUUID().slice(0, 8)}`;
          await tx.role.create({ data: { key, name: 'A', isSystem: true } });
          await tx.role.create({ data: { key, name: 'B', isSystem: true } });
        }),
      ).rejects.toThrow(/Unique constraint|unique/i);
    });
  });
});
