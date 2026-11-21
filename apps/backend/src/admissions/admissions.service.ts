import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import { localYmd } from '../fees/local-time';
import { parseYmd } from '../fees/money';
import { PaymentsService } from '../fees/payments.service';
import { Prisma } from '../generated/prisma/client';
import { normalizePhone } from '../auth/auth.service';
import { StudentsService } from '../students/students.service';
import type { CreateAdmissionDto } from './admissions.dto';

const IDEMPOTENCY_RE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Offline admission - EK transaction: student + Student ID + enrollment + fee account
 * + discount + pehli payment + receipt. Beech mein kuch fail = kuch bhi save nahi.
 * Branch hamesha batch ki branch (client ka branchId nahi).
 */
@Injectable()
export class AdmissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly students: StudentsService,
    private readonly enrollments: EnrollmentsService,
    private readonly payments: PaymentsService,
  ) {}

  async create(ctx: AccessContext, dto: CreateAdmissionDto, key: string | undefined, rid?: string) {
    if (!ctx.permissions.has('students.create') || !ctx.permissions.has('enrollments.create')) {
      throw ApiError.forbidden();
    }
    if (dto.payment) {
      if (!ctx.permissions.has('fees.collect')) throw ApiError.forbidden('You cannot collect fees');
      if (!dto.feePlanId) {
        throw ApiError.unprocessable('FEE_PLAN_REQUIRED', 'A payment needs a fee plan');
      }
      if (!key || !IDEMPOTENCY_RE.test(key)) {
        throw ApiError.unprocessable(
          'IDEMPOTENCY_KEY_REQUIRED',
          'Idempotency-Key header (8-64 chars) is required when a payment is included',
        );
      }
      // Same key dobara (double click / network retry): pehli admission lautao
      const prior = await this.prisma.payment.findUnique({
        where: { idempotencyKey: key },
        select: { instituteId: true, studentId: true, feeAccountId: true },
      });
      if (prior) {
        if (prior.instituteId !== ctx.instituteId) {
          throw ApiError.conflict(
            'IDEMPOTENCY_KEY_REUSED',
            'This Idempotency-Key was already used',
          );
        }
        return { ...(await this.result(ctx, prior.studentId, prior.feeAccountId)), replayed: true };
      }
    }

    const batch = await this.enrollments.prepareCreate(ctx, {
      batchId: dto.batchId,
      feePlanId: dto.feePlanId,
      discount: dto.discount,
    });
    const tz =
      (
        await this.prisma.instituteSettings.findUnique({
          where: { instituteId: ctx.instituteId },
          select: { timezone: true },
        })
      )?.timezone ?? 'Asia/Kolkata';
    const now = new Date();
    const today = localYmd(tz, now);
    const admissionDate = dto.admissionDate ?? today;
    if (admissionDate > today) {
      throw ApiError.unprocessable('FUTURE_DATE', 'Admission date cannot be in the future');
    }
    if (Date.parse(today) - Date.parse(admissionDate) > 60 * 86_400_000) {
      throw ApiError.unprocessable('TOO_OLD', 'Admission date can be at most 60 days back');
    }

    // Duplicate check: same email/phone = pakka duplicate; same naam + DOB = shayad duplicate
    const s = dto.student;
    const phone = s.phone ? normalizePhone(s.phone) : null;
    if (s.email || phone) {
      const dup = await this.prisma.user.findFirst({
        where: {
          deletedAt: null,
          OR: [
            ...(s.email ? [{ email: s.email.toLowerCase() }, { email: s.email }] : []),
            ...(phone ? [{ phone }] : []),
          ],
        },
        select: { id: true },
      });
      if (dup)
        throw ApiError.conflict('ACCOUNT_EXISTS', 'A user with this email or phone already exists');
    }
    if (!dto.confirmDuplicate) {
      const maybe = await this.prisma.studentProfile.findFirst({
        where: {
          instituteId: ctx.instituteId,
          homeBranchId: batch.branchId,
          deletedAt: null,
          fullName: { equals: s.fullName.trim(), mode: 'insensitive' },
          ...(s.dob ? { dob: parseYmd(s.dob) } : {}),
        },
        select: { userId: true, studentCode: true },
      });
      if (maybe) {
        throw ApiError.conflict(
          'POSSIBLE_DUPLICATE',
          `A student with the same name${s.dob ? ' and date of birth' : ''} exists (${maybe.studentCode}). Send confirmDuplicate=true to continue.`,
        );
      }
    }

    const studentDto = { ...s, branchId: batch.branchId };
    const prep = await this.students.prepareCreate(ctx, studentDto);
    let out: { studentId: string; feeAccountId: string | null; paymentId: string | null };
    try {
      out = await this.prisma.$transaction(
        async (tx) => {
          const studentId = await this.students.createInTx(tx, ctx, prep, studentDto, rid);
          const enrollmentId = await this.enrollments.createInTx(
            tx,
            ctx,
            batch,
            studentId,
            { batchId: dto.batchId, feePlanId: dto.feePlanId, discount: dto.discount },
            rid,
            admissionDate,
          );
          const acc = dto.feePlanId
            ? await tx.studentFeeAccount.findFirst({
                where: { enrollmentId },
                select: { id: true },
              })
            : null;
          let paymentId: string | null = null;
          if (dto.payment && acc) {
            paymentId = await this.payments.collectInTx(
              tx,
              ctx,
              { ...dto.payment, feeAccountId: acc.id },
              key as string,
              now,
              today,
              rid,
            );
          }
          await this.audit.log(
            {
              action: 'admission.completed',
              entityType: 'student',
              entityId: studentId,
              instituteId: ctx.instituteId,
              branchId: batch.branchId,
              actorUserId: ctx.userId,
              after: {
                batchId: dto.batchId,
                feePlanId: dto.feePlanId ?? null,
                admissionDate,
                discount: dto.discount ? `${dto.discount.kind}:${dto.discount.value}` : null,
                paymentId,
              },
              requestId: rid,
            },
            tx,
          );
          return { studentId, feeAccountId: acc?.id ?? null, paymentId };
        },
        { timeout: 20_000 },
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict(
          'DUPLICATE',
          'Duplicate record (email/phone, UPI reference or a repeated request). Nothing was saved.',
        );
      }
      throw e;
    }
    return {
      ...(await this.result(ctx, out.studentId, out.feeAccountId)),
      temporaryPassword: prep.temporaryPassword,
      replayed: false,
    };
  }

  private async result(ctx: AccessContext, studentId: string, feeAccountId: string | null) {
    const student = await this.students.get(ctx, studentId);
    const payment = feeAccountId
      ? await this.prisma.payment.findFirst({
          where: { feeAccountId, status: 'success' },
          select: { id: true, amount: true, mode: true, receipt: { select: { receiptNo: true } } },
          orderBy: { receivedAt: 'asc' },
        })
      : null;
    return {
      student,
      feeAccountId,
      payment: payment
        ? {
            id: payment.id,
            amount: payment.amount.toFixed(2),
            mode: payment.mode,
            receiptNo: payment.receipt?.receiptNo ?? null,
          }
        : null,
    };
  }
}
