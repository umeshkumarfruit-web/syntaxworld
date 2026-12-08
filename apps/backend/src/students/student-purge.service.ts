import { BlobClient } from '../storage/blob.client';
import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { branchScopeDenied, inScope } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { hashPassword } from '../auth/password';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { STORAGE_DRIVER, type StorageDriver } from '../storage/storage.driver';

type Tx = Prisma.TransactionClient;

export const PURGED_NAME = 'Deleted student';

export type PurgeResult = {
  /** full = poora record DB se gaya; anonymized = payments bache, personal data mita */
  mode: 'full' | 'anonymized';
  studentCode: string;
};

/**
 * Student account permanent delete (SA: koi bhi, BA: sirf apni home branch).
 * Payments / receipts / gateway orders DB triggers ke wajah se kabhi delete nahi hote, isliye:
 *  - koi payment / online order nahi -> poora record hata do
 *  - payment history hai -> personal data + login + padhai ka data mita do,
 *    fee account / payments "Deleted student" naam se hisaab ke liye bache rahein
 */
@Injectable()
export class StudentPurgeService {
  private readonly log = new Logger('StudentPurge');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
    private readonly blob: BlobClient,
  ) {}

  async purge(
    ctx: AccessContext,
    id: string,
    confirmCode: string,
    requestId?: string,
  ): Promise<PurgeResult> {
    // Soft-deleted student bhi purge ho sakta hai, isliye deletedAt filter nahi
    const s = await this.prisma.studentProfile.findFirst({
      where: { userId: id, instituteId: ctx.instituteId },
      select: {
        userId: true,
        studentCode: true,
        fullName: true,
        homeBranchId: true,
        photoFileId: true,
        deletedAt: true,
      },
    });
    if (!s) throw ApiError.notFound('Student not found');
    if (!inScope(ctx, s.homeBranchId)) throw branchScopeDenied();
    if (s.deletedAt && s.fullName === PURGED_NAME) {
      throw ApiError.conflict('STUDENT_ALREADY_PURGED', 'This student account is already deleted');
    }
    if (confirmCode.trim().toUpperCase() !== s.studentCode.toUpperCase()) {
      throw ApiError.unprocessable(
        'CONFIRM_MISMATCH',
        `Type the student code ${s.studentCode} to confirm`,
      );
    }

    const [payments, orders] = await Promise.all([
      this.prisma.payment.count({ where: { studentId: id } }),
      this.prisma.gatewayOrder.count({ where: { studentId: id } }),
    ]);
    const mode: PurgeResult['mode'] = payments + orders > 0 ? 'anonymized' : 'full';

    // Student ki saari files: photo, documents, submissions, aur jo usne khud upload ki
    const [docs, subs, subFiles, own] = await Promise.all([
      this.prisma.studentDocument.findMany({ where: { studentId: id }, select: { fileId: true } }),
      this.prisma.assignmentSubmission.findMany({
        where: { studentId: id },
        select: { fileId: true },
      }),
      this.prisma.assignmentSubmissionFile.findMany({
        where: { submission: { studentId: id } },
        select: { fileId: true },
      }),
      this.prisma.file.findMany({ where: { uploadedById: id }, select: { id: true } }),
    ]);
    const fileIds = [
      ...new Set(
        [
          s.photoFileId,
          ...docs.map((d) => d.fileId),
          ...subs.map((x) => x.fileId),
          ...subFiles.map((x) => x.fileId),
          ...own.map((f) => f.id),
        ].filter((x): x is string => !!x),
      ),
    ];
    const files = await this.prisma.file.findMany({
      where: { id: { in: fileIds } },
      select: { id: true, storageKey: true, storageDriver: true },
    });
    const randomHash = await hashPassword(randomBytes(32).toString('hex'));

    const removedKeys = await this.prisma.$transaction(
      async (tx) => {
        await this.wipePersonalAndLearning(tx, id);
        const now = new Date();

        if (mode === 'full') {
          const accounts = await tx.studentFeeAccount.findMany({
            where: { enrollment: { studentId: id } },
            select: { id: true },
          });
          const accountIds = accounts.map((a) => a.id);
          await tx.discount.deleteMany({ where: { feeAccountId: { in: accountIds } } });
          await tx.feeInstallment.deleteMany({ where: { feeAccountId: { in: accountIds } } });
          await tx.studentFeeAccount.deleteMany({ where: { id: { in: accountIds } } });
          await tx.studentEnrollment.deleteMany({ where: { studentId: id } });
          await tx.studentProfile.delete({ where: { userId: id } });
        } else {
          await tx.studentEnrollment.updateMany({
            where: { studentId: id, status: 'active' },
            data: { status: 'dropped' },
          });
          await tx.studentProfile.update({
            where: { userId: id },
            data: {
              fullName: PURGED_NAME,
              dob: null,
              gender: null,
              address: null,
              photoFileId: null,
              deletedAt: s.deletedAt ?? now,
            },
          });
        }

        // Files: ab koi reference nahi bacha
        const keys: string[] = [];
        for (const f of files) {
          try {
            await tx.$executeRaw`SAVEPOINT purge_file`;
            await tx.file.delete({ where: { id: f.id } });
            await tx.$executeRaw`RELEASE SAVEPOINT purge_file`;
            keys.push(f.storageDriver === 'blob' ? `blob:${f.storageKey}` : f.storageKey);
          } catch {
            // Kahin aur use ho rahi hai (jaise course thumbnail) -> chhod do
            await tx.$executeRaw`ROLLBACK TO SAVEPOINT purge_file`;
          }
        }

        if (mode === 'full') {
          await tx.user.delete({ where: { id } });
        } else {
          await tx.user.update({
            where: { id },
            data: {
              email: null,
              phone: null,
              passwordHash: randomHash,
              status: 'blocked',
              deletedAt: now,
            },
          });
        }

        await this.audit.log(
          {
            action: 'student.purged',
            entityType: 'student',
            entityId: id,
            instituteId: ctx.instituteId,
            branchId: s.homeBranchId,
            actorUserId: ctx.userId,
            before: { studentCode: s.studentCode },
            after: { mode, filesRemoved: keys.length },
            requestId,
          },
          tx,
        );
        return keys;
      },
      { timeout: 30_000 },
    );

    // Storage objects transaction ke baad (DB commit ho gaya, ab file hatao)
    for (const key of removedKeys) {
      if (key.startsWith('blob:')) {
        await this.blob.remove(key.slice(5));
        continue;
      }
      await this.storage.delete(key).catch((e: unknown) => {
        this.log.warn(`Could not delete stored file ${key}: ${String(e)}`);
      });
    }
    return { mode, studentCode: s.studentCode };
  }

  /** Dono mode mein: personal, login, padhai ka data */
  private async wipePersonalAndLearning(tx: Tx, id: string) {
    await tx.studentGuardian.deleteMany({ where: { studentId: id } });
    await tx.studentDocument.deleteMany({ where: { studentId: id } });
    await tx.attendanceCorrectionRequest.deleteMany({ where: { studentId: id } });
    await tx.studentAttendance.deleteMany({ where: { studentId: id } });
    await tx.certificate.deleteMany({ where: { studentId: id } });
    await tx.courseCompletion.deleteMany({ where: { studentId: id } });
    await tx.materialProgress.deleteMany({ where: { studentId: id } });
    await tx.lessonProgress.deleteMany({ where: { studentId: id } });
    await tx.assessmentAttempt.deleteMany({ where: { studentId: id } });
    await tx.assignmentSubmission.deleteMany({ where: { studentId: id } });
    await tx.admissionRequest.deleteMany({ where: { studentId: id } });

    await tx.notification.deleteMany({ where: { userId: id } });
    await tx.notificationPreference.deleteMany({ where: { userId: id } });
    await tx.activityLog.deleteMany({ where: { userId: id } });
    // Refresh token chain (self reference) pehle todo, phir sessions
    await tx.refreshToken.updateMany({
      where: { session: { userId: id } },
      data: { replacedById: null },
    });
    await tx.refreshToken.deleteMany({ where: { session: { userId: id } } });
    await tx.authSession.deleteMany({ where: { userId: id } });
    await tx.device.deleteMany({ where: { userId: id } });
    await tx.userRole.deleteMany({ where: { userId: id } });
  }
}
