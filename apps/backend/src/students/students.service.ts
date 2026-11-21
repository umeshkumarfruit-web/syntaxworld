import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope, branchIdsWhere } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { normalizePhone } from '../auth/auth.service';
import { generatePassword, hashPassword } from '../auth/password';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type {
  AddDocumentDto,
  CreateStudentDto,
  GuardianDto,
  StudentListQueryDto,
  UpdateMyProfileDto,
  UpdateStudentDto,
} from './students.dto';

type Tx = Prisma.TransactionClient;

const STUDENT_SELECT = {
  userId: true,
  studentCode: true,
  fullName: true,
  dob: true,
  gender: true,
  address: true,
  photoFileId: true,
  createdAt: true,
  updatedAt: true,
  homeBranch: { select: { id: true, code: true, name: true } },
  user: { select: { email: true, phone: true, status: true, lastLoginAt: true } },
  guardians: {
    select: { id: true, name: true, phone: true, relation: true, isPrimary: true },
    orderBy: { createdAt: 'asc' },
  },
  documents: {
    select: { id: true, fileId: true, docType: true, verifyStatus: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  },
  enrollments: {
    where: { status: 'active' },
    select: {
      id: true,
      status: true,
      enrolledOn: true,
      batch: { select: { id: true, code: true, name: true } },
    },
  },
} satisfies Prisma.StudentProfileSelect;

type StudentRow = Prisma.StudentProfileGetPayload<{ select: typeof STUDENT_SELECT }>;

const dateOnly = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

function phoneOrThrow(raw: string): string {
  const p = normalizePhone(raw);
  if (!p) throw new ApiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Invalid phone number');
  return p;
}

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Trainer ko sirf padhai ke liye zaroori fields (docs/07: phone/address nahi) */
  private isTrainerOnly(ctx: AccessContext): boolean {
    return !ctx.permissions.has('students.update');
  }

  private view(ctx: AccessContext, s: StudentRow) {
    const base = {
      id: s.userId,
      studentCode: s.studentCode,
      fullName: s.fullName,
      photoFileId: s.photoFileId,
      homeBranch: s.homeBranch,
      batches: s.enrollments.map((e) => ({ ...e.batch, enrollmentId: e.id })),
    };
    if (this.isTrainerOnly(ctx)) return base;
    return {
      ...base,
      email: s.user.email,
      phone: s.user.phone,
      status: s.user.status,
      lastLoginAt: s.user.lastLoginAt,
      dob: dateOnly(s.dob),
      gender: s.gender,
      address: s.address,
      guardians: s.guardians,
      documents: s.documents,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  }

  /**
   * Kaun se students dikhenge:
   *  SA: institute ke saare · BA: home branch ya active enrollment apni branch mein
   *  Trainer: sirf un batches ke students jahan woh abhi assigned hai
   */
  private scopeWhere(ctx: AccessContext): Prisma.StudentProfileWhereInput {
    const base: Prisma.StudentProfileWhereInput = { instituteId: ctx.instituteId, deletedAt: null };
    if (this.isTrainerOnly(ctx)) {
      const today = new Date(new Date().toISOString().slice(0, 10));
      return {
        ...base,
        enrollments: {
          some: {
            status: 'active',
            batch: {
              deletedAt: null,
              trainerAssignments: {
                some: {
                  trainerId: ctx.userId,
                  fromDate: { lte: today },
                  OR: [{ toDate: null }, { toDate: { gte: today } }],
                },
              },
            },
          },
        },
      };
    }
    const ids = branchIdsWhere(ctx);
    if (!ids) return base;
    return {
      ...base,
      OR: [{ homeBranchId: ids }, { enrollments: { some: { status: 'active', branchId: ids } } }],
    };
  }

  private async findScoped(ctx: AccessContext, id: string): Promise<StudentRow> {
    const s = await this.prisma.studentProfile.findFirst({
      where: { AND: [this.scopeWhere(ctx), { userId: id }] },
      select: STUDENT_SELECT,
    });
    if (!s) throw ApiError.notFound('Student not found');
    return s;
  }

  async list(ctx: AccessContext, q: StudentListQueryDto) {
    if (q.branchId) {
      const b = await this.prisma.branch.findFirst({ where: { id: q.branchId, deletedAt: null } });
      assertBranchInScope(ctx, b);
    }
    const filters: Prisma.StudentProfileWhereInput[] = [this.scopeWhere(ctx)];
    if (q.branchId) filters.push({ homeBranchId: q.branchId });
    if (q.batchId)
      filters.push({ enrollments: { some: { batchId: q.batchId, status: 'active' } } });
    if (q.courseId)
      filters.push({
        enrollments: {
          some: { status: 'active', batch: { courses: { some: { courseId: q.courseId } } } },
        },
      });
    if (q.status === 'active') filters.push({ enrollments: { some: { status: 'active' } } });
    if (q.status === 'inactive') filters.push({ enrollments: { none: { status: 'active' } } });
    // Admission date (UTC din; report ke liye kaafi)
    if (q.from) filters.push({ createdAt: { gte: new Date(`${q.from}T00:00:00+05:30`) } });
    if (q.to)
      filters.push({
        createdAt: { lt: new Date(new Date(`${q.to}T00:00:00+05:30`).getTime() + 86_400_000) },
      });
    if (q.q) {
      filters.push({
        OR: [
          { fullName: { contains: q.q, mode: 'insensitive' } },
          { studentCode: { contains: q.q, mode: 'insensitive' } },
          ...(this.isTrainerOnly(ctx)
            ? []
            : [
                { user: { phone: { contains: q.q } } },
                { guardians: { some: { phone: { contains: q.q } } } },
              ]),
        ],
      });
    }
    const where: Prisma.StudentProfileWhereInput = { AND: filters };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.studentProfile.findMany({
        where,
        select: STUDENT_SELECT,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.studentProfile.count({ where }),
    ]);
    return paged(
      rows.map((r) => this.view(ctx, r)),
      total,
      q,
    );
  }

  async get(ctx: AccessContext, id: string) {
    return this.view(ctx, await this.findScoped(ctx, id));
  }

  /** STU-BR01-2026-00042: branch + saal ka counter, row lock ke saath (race-safe) */
  private async nextStudentCode(tx: Tx, branchId: string, branchCode: string): Promise<string> {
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

  private async setPrimaryGuardian(tx: Tx, studentId: string, g: GuardianDto) {
    if (g.isPrimary) {
      await tx.studentGuardian.updateMany({ where: { studentId }, data: { isPrimary: false } });
    }
    return tx.studentGuardian.create({
      data: {
        studentId,
        name: g.name,
        phone: phoneOrThrow(g.phone),
        relation: g.relation,
        isPrimary: g.isPrimary ?? false,
      },
      select: { id: true, name: true, phone: true, relation: true, isPrimary: true },
    });
  }

  /** Transaction se pehle ki saari jaanch (admission flow bhi yahi use karta hai) */
  async prepareCreate(ctx: AccessContext, dto: CreateStudentDto) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, deletedAt: null, isActive: true },
      select: { id: true, instituteId: true, code: true },
    });
    assertBranchInScope(ctx, branch);

    let temporaryPassword: string | undefined;
    let existing: { id: string } | null = null;
    if (dto.existingUserId) {
      // Khud register kiya hua student: wahi account, sirf profile + Student ID
      existing = await this.prisma.user.findFirst({
        where: {
          id: dto.existingUserId,
          instituteId: ctx.instituteId,
          deletedAt: null,
          studentProfile: { is: null },
          staffProfile: { is: null },
          roles: { some: { role: { key: 'student' } } },
        },
        select: { id: true },
      });
      if (!existing) {
        throw ApiError.notFound('Registered student account not found (or already admitted)');
      }
    } else if (!dto.email && !dto.phone) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Email or phone is required');
    }
    const phone = dto.phone ? phoneOrThrow(dto.phone) : null;
    if (dto.guardian) phoneOrThrow(dto.guardian.phone); // transaction se pehle hi galti pakdo

    let passwordHash: string | undefined;
    if (!existing) {
      temporaryPassword = generatePassword(12);
      passwordHash = await hashPassword(temporaryPassword);
    }
    const studentRole = await this.prisma.role.findFirstOrThrow({
      where: { instituteId: null, key: 'student' },
    });

    return {
      branch,
      existing,
      phone,
      passwordHash,
      temporaryPassword,
      studentRoleId: studentRole.id,
    };
  }

  /** Student user + profile + guardian + audit; caller ka transaction */
  async createInTx(
    tx: Tx,
    ctx: AccessContext,
    prep: Awaited<ReturnType<StudentsService['prepareCreate']>>,
    dto: CreateStudentDto,
    requestId?: string,
  ): Promise<string> {
    const { branch, existing, phone, passwordHash } = prep;
    let userId: string;
    if (existing) {
      userId = existing.id;
    } else {
      const u = await tx.user.create({
        data: {
          instituteId: ctx.instituteId,
          email: dto.email ?? null,
          phone,
          passwordHash: passwordHash as string,
          status: 'active',
        },
        select: { id: true },
      });
      userId = u.id;
      await tx.userRole.create({
        data: {
          instituteId: ctx.instituteId,
          userId,
          roleId: prep.studentRoleId,
          branchId: null,
          grantedById: ctx.userId,
        },
      });
    }
    const studentCode = await this.nextStudentCode(tx, branch.id, branch.code);
    await tx.studentProfile.create({
      data: {
        userId,
        instituteId: ctx.instituteId,
        homeBranchId: branch.id,
        studentCode,
        fullName: dto.fullName,
        dob: dto.dob ? new Date(dto.dob) : null,
        gender: dto.gender ?? null,
        address: dto.address ?? null,
      },
    });
    if (dto.guardian) {
      await this.setPrimaryGuardian(tx, userId, { ...dto.guardian, isPrimary: true });
    }
    await this.audit.log(
      {
        action: 'student.admitted',
        entityType: 'student',
        entityId: userId,
        instituteId: ctx.instituteId,
        branchId: branch.id,
        actorUserId: ctx.userId,
        after: { studentCode, fullName: dto.fullName, fromRegistration: Boolean(existing) },
        requestId,
      },
      tx,
    );
    return userId;
  }

  async create(ctx: AccessContext, dto: CreateStudentDto, requestId?: string) {
    const prep = await this.prepareCreate(ctx, dto);
    try {
      const studentId = await this.prisma.$transaction((tx) =>
        this.createInTx(tx, ctx, prep, dto, requestId),
      );
      return { student: await this.get(ctx, studentId), temporaryPassword: prep.temporaryPassword };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('ACCOUNT_EXISTS', 'A user with this email or phone already exists');
      }
      throw e;
    }
  }

  async update(ctx: AccessContext, id: string, dto: UpdateStudentDto, requestId?: string) {
    const before = await this.findScoped(ctx, id);
    let homeBranchId: string | undefined;
    if (dto.branchId && dto.branchId !== before.homeBranch.id) {
      const b = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, deletedAt: null, isActive: true },
      });
      assertBranchInScope(ctx, b);
      homeBranchId = b.id;
    }
    const phone = dto.phone ? phoneOrThrow(dto.phone) : undefined;
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.studentProfile.update({
          where: { userId: id },
          data: {
            fullName: dto.fullName,
            dob: dto.dob ? new Date(dto.dob) : undefined,
            gender: dto.gender,
            address: dto.address,
            homeBranchId,
          },
        });
        if (phone || dto.email) {
          await tx.user.update({ where: { id }, data: { phone, email: dto.email } });
        }
        await this.audit.log(
          {
            action: homeBranchId ? 'student.transferred' : 'student.updated',
            entityType: 'student',
            entityId: id,
            instituteId: ctx.instituteId,
            branchId: homeBranchId ?? before.homeBranch.id,
            actorUserId: ctx.userId,
            before: {
              fullName: before.fullName,
              phone: before.user.phone,
              email: before.user.email,
              dob: dateOnly(before.dob),
              gender: before.gender,
              address: before.address,
              homeBranchId: before.homeBranch.id,
            },
            after: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
            requestId,
          },
          tx,
        );
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('ACCOUNT_EXISTS', 'This email or phone is already used');
      }
      throw e;
    }
    return this.get(ctx, id);
  }

  /** Soft delete: login band, profile chhup jaata hai. Payments/receipts kabhi delete nahi. */
  async remove(ctx: AccessContext, id: string, requestId?: string): Promise<void> {
    const s = await this.findScoped(ctx, id);
    const dues = await this.prisma.studentFeeAccount.count({
      where: {
        instituteId: ctx.instituteId,
        enrollment: { studentId: id },
        status: 'open',
        balanceAmount: { gt: 0 },
      },
    });
    if (dues > 0) {
      throw ApiError.conflict(
        'STUDENT_HAS_DUES',
        'Student has pending fee dues; settle or cancel them first',
      );
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.studentProfile.update({ where: { userId: id }, data: { deletedAt: now } });
      await tx.studentEnrollment.updateMany({
        where: { studentId: id, status: 'active' },
        data: { status: 'dropped' },
      });
      await tx.user.update({ where: { id }, data: { status: 'blocked', deletedAt: now } });
      await tx.authSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.log(
        {
          action: 'student.deleted',
          entityType: 'student',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: s.homeBranch.id,
          actorUserId: ctx.userId,
          before: { studentCode: s.studentCode, fullName: s.fullName },
          requestId,
        },
        tx,
      );
    });
  }

  async addGuardian(ctx: AccessContext, id: string, dto: GuardianDto, requestId?: string) {
    const s = await this.findScoped(ctx, id);
    return this.prisma.$transaction(async (tx) => {
      const g = await this.setPrimaryGuardian(tx, id, dto);
      await this.audit.log(
        {
          action: 'student.guardian_added',
          entityType: 'student',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: s.homeBranch.id,
          actorUserId: ctx.userId,
          after: { guardianId: g.id, relation: g.relation, isPrimary: g.isPrimary },
          requestId,
        },
        tx,
      );
      return g;
    });
  }

  async addDocument(ctx: AccessContext, id: string, dto: AddDocumentDto, requestId?: string) {
    const s = await this.findScoped(ctx, id);
    const file = await this.prisma.file.findFirst({
      where: { id: dto.fileId, instituteId: ctx.instituteId, deletedAt: null },
      select: { id: true, mimeType: true },
    });
    if (!file) throw ApiError.notFound('File not found');
    if (dto.docType === 'photo' && !file.mimeType.startsWith('image/')) {
      throw ApiError.unprocessable('FILE_TYPE_NOT_ALLOWED', 'Photo must be an image');
    }
    return this.prisma.$transaction(async (tx) => {
      const doc = await tx.studentDocument.create({
        data: { studentId: id, fileId: file.id, docType: dto.docType },
        select: { id: true, fileId: true, docType: true, verifyStatus: true, createdAt: true },
      });
      if (dto.docType === 'photo') {
        await tx.studentProfile.update({ where: { userId: id }, data: { photoFileId: file.id } });
      }
      await this.audit.log(
        {
          action: 'student.document_added',
          entityType: 'student',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: s.homeBranch.id,
          actorUserId: ctx.userId,
          after: { documentId: doc.id, docType: doc.docType, fileId: file.id },
          requestId,
        },
        tx,
      );
      return doc;
    });
  }

  // ------------------------------------------------------------ student self
  private async myRow(ctx: AccessContext) {
    const s = await this.prisma.studentProfile.findFirst({
      where: { userId: ctx.userId, instituteId: ctx.instituteId, deletedAt: null },
      select: STUDENT_SELECT,
    });
    if (!s) throw ApiError.notFound('Student profile not found (admission pending)');
    return s;
  }

  async myProfile(ctx: AccessContext) {
    const s = await this.myRow(ctx);
    return {
      id: s.userId,
      studentCode: s.studentCode,
      fullName: s.fullName,
      email: s.user.email,
      phone: s.user.phone,
      dob: dateOnly(s.dob),
      gender: s.gender,
      address: s.address,
      photoFileId: s.photoFileId,
      homeBranch: s.homeBranch,
      batches: s.enrollments.map((e) => e.batch),
      guardians: s.guardians,
    };
  }

  /** Student sirf photo aur address badal sakta hai (docs/07) */
  async updateMyProfile(ctx: AccessContext, dto: UpdateMyProfileDto, requestId?: string) {
    const s = await this.myRow(ctx);
    if (dto.photoFileId) {
      const f = await this.prisma.file.findFirst({
        where: {
          id: dto.photoFileId,
          instituteId: ctx.instituteId,
          uploadedById: ctx.userId,
          deletedAt: null,
        },
        select: { mimeType: true },
      });
      if (!f) throw ApiError.notFound('File not found');
      if (!f.mimeType.startsWith('image/')) {
        throw ApiError.unprocessable('FILE_TYPE_NOT_ALLOWED', 'Photo must be an image');
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.studentProfile.update({
        where: { userId: ctx.userId },
        data: { photoFileId: dto.photoFileId, address: dto.address },
      });
      await this.audit.log(
        {
          action: 'student.self_updated',
          entityType: 'student',
          entityId: ctx.userId,
          instituteId: ctx.instituteId,
          branchId: s.homeBranch.id,
          actorUserId: ctx.userId,
          before: { photoFileId: s.photoFileId, address: s.address },
          after: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
          requestId,
        },
        tx,
      );
    });
    return this.myProfile(ctx);
  }
}
