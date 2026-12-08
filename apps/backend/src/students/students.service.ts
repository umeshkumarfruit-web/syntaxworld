import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope, branchIdsWhere } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { activeAssignmentWhere } from '../batches/batch-scope';
import { normalizePhone } from '../auth/auth.service';
import { generatePassword, hashPassword } from '../auth/password';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { nextStudentCode } from './student-code';
import type {
  AddDocumentDto,
  AddMyDocumentDto,
  CreateStudentDto,
  GuardianDto,
  StudentListQueryDto,
  UpdateMyProfileDto,
  UpdateStudentDto,
  VerifyDocumentDto,
} from './students.dto';

type Tx = Prisma.TransactionClient;

const DOC_SELECT = {
  id: true,
  fileId: true,
  docType: true,
  verifyStatus: true,
  verifyNote: true,
  verifiedAt: true,
  verifiedBy: { select: { id: true, email: true, staffProfile: { select: { fullName: true } } } },
  createdAt: true,
  file: { select: { originalName: true, mimeType: true } },
} satisfies Prisma.StudentDocumentSelect;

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
    select: DOC_SELECT,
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
    if (q.trainerId)
      filters.push({
        enrollments: {
          some: {
            status: 'active',
            batch: { trainerAssignments: { some: activeAssignmentWhere(q.trainerId) } },
          },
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
  private nextStudentCode(tx: Tx, branchId: string, branchCode: string): Promise<string> {
    return nextStudentCode(tx, branchId, branchCode);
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
    if (dto.photoFileId) {
      // Photo isi institute ki ho, isi staff ne upload ki ho (ya admin), aur image ho
      const isAdmin = ctx.roles.some((r) => r.key === 'super_admin' || r.key === 'branch_admin');
      const photo = await this.prisma.file.findFirst({
        where: { id: dto.photoFileId, instituteId: ctx.instituteId, deletedAt: null },
        select: { mimeType: true, uploadedById: true },
      });
      if (!photo || (photo.uploadedById !== ctx.userId && !isAdmin)) {
        throw ApiError.notFound('Photo not found');
      }
      if (!photo.mimeType.startsWith('image/')) {
        throw ApiError.unprocessable('FILE_TYPE_NOT_ALLOWED', 'Photo must be an image');
      }
    }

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
        photoFileId: dto.photoFileId ?? null,
      },
    });
    if (dto.photoFileId) {
      // Documents list mein bhi dikhe (baaki photo uploads jaisa)
      await tx.studentDocument.create({
        data: { studentId: userId, fileId: dto.photoFileId, docType: 'photo' },
      });
    }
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
        after: {
          studentCode,
          fullName: dto.fullName,
          fromRegistration: Boolean(existing),
          photoFileId: dto.photoFileId ?? null,
        },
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
        select: DOC_SELECT,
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

  private async findDoc(ctx: AccessContext, studentId: string, docId: string) {
    const s = await this.findScoped(ctx, studentId);
    const doc = await this.prisma.studentDocument.findFirst({
      where: { id: docId, studentId },
      select: { id: true, fileId: true, docType: true, verifyStatus: true, verifyNote: true },
    });
    if (!doc) throw ApiError.notFound('Document not found');
    return { s, doc };
  }

  /** Office ne asli document dekh kar verify / reject kiya (kisne, kab, kyun - audit mein bhi) */
  async verifyDocument(
    ctx: AccessContext,
    studentId: string,
    docId: string,
    dto: VerifyDocumentDto,
    requestId?: string,
  ) {
    const { s, doc } = await this.findDoc(ctx, studentId, docId);
    const note = dto.note?.trim() || null;
    if (dto.status === 'rejected' && (!note || note.length < 3)) {
      throw ApiError.unprocessable('NOTE_REQUIRED', 'Write why the document is rejected');
    }
    const decided = dto.status !== 'pending';
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.studentDocument.update({
        where: { id: doc.id },
        data: {
          verifyStatus: dto.status,
          verifyNote: note,
          verifiedById: decided ? ctx.userId : null,
          verifiedAt: decided ? new Date() : null,
        },
        select: DOC_SELECT,
      });
      await this.audit.log(
        {
          action: 'student.document_verified',
          entityType: 'student',
          entityId: studentId,
          instituteId: ctx.instituteId,
          branchId: s.homeBranch.id,
          actorUserId: ctx.userId,
          before: {
            documentId: doc.id,
            verifyStatus: doc.verifyStatus,
            verifyNote: doc.verifyNote,
          },
          after: { documentId: doc.id, verifyStatus: dto.status, verifyNote: note },
          requestId,
        },
        tx,
      );
      return updated;
    });
  }

  /** Galat upload hatao. File storage mein rehti hai (audit); photo thi toh profile photo bhi badalti hai. */
  async removeDocument(ctx: AccessContext, studentId: string, docId: string, requestId?: string) {
    const { s, doc } = await this.findDoc(ctx, studentId, docId);
    await this.prisma.$transaction(async (tx) => {
      await tx.studentDocument.delete({ where: { id: doc.id } });
      if (s.photoFileId === doc.fileId) {
        // Koi aur photo document ho toh wahi profile photo bane
        const prev = await tx.studentDocument.findFirst({
          where: { studentId, docType: 'photo' },
          orderBy: { createdAt: 'desc' },
          select: { fileId: true },
        });
        await tx.studentProfile.update({
          where: { userId: studentId },
          data: { photoFileId: prev?.fileId ?? null },
        });
      }
      await this.audit.log(
        {
          action: 'student.document_removed',
          entityType: 'student',
          entityId: studentId,
          instituteId: ctx.instituteId,
          branchId: s.homeBranch.id,
          actorUserId: ctx.userId,
          before: {
            documentId: doc.id,
            docType: doc.docType,
            fileId: doc.fileId,
            verifyStatus: doc.verifyStatus,
          },
          requestId,
        },
        tx,
      );
    });
  }

  /**
   * Office se password reset. SMS/email provider abhi juda nahi, isliye app ka "forgot password"
   * student tak code nahi pahuncha sakta. Naya temporary password sirf is response mein, ek baar.
   * Saare app sessions band; login lock hat jaata hai.
   */
  async resetPassword(ctx: AccessContext, studentId: string, requestId?: string) {
    const s = await this.findScoped(ctx, studentId);
    if (s.user.status !== 'active') {
      throw ApiError.conflict(
        'ACCOUNT_NOT_ACTIVE',
        'Activate the student account before resetting the password',
      );
    }
    const temporaryPassword = generatePassword(12);
    const passwordHash = await hashPassword(temporaryPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: studentId },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      });
      await tx.authSession.updateMany({
        where: { userId: studentId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.log(
        {
          action: 'student.password_reset_by_staff',
          entityType: 'student',
          entityId: studentId,
          instituteId: ctx.instituteId,
          branchId: s.homeBranch.id,
          actorUserId: ctx.userId,
          requestId,
        },
        tx,
      );
    });
    return { temporaryPassword, loginWith: s.user.phone ?? s.user.email };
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

  // ------------------------------------------------------- student self: documents
  private static readonly MY_DOC_SELECT = {
    id: true,
    fileId: true,
    docType: true,
    verifyStatus: true,
    verifyNote: true,
    verifiedAt: true,
    createdAt: true,
    file: { select: { originalName: true, mimeType: true, uploadedById: true } },
  } satisfies Prisma.StudentDocumentSelect;

  private static readonly MAX_SELF_DOCS = 30;

  async myDocuments(ctx: AccessContext) {
    const s = await this.myRow(ctx);
    const docs = await this.prisma.studentDocument.findMany({
      where: { studentId: s.userId },
      orderBy: { createdAt: 'desc' },
      select: StudentsService.MY_DOC_SELECT,
    });
    // File sirf uploader (ya admin) download kar sakta hai, isliye app ko batao kaunsi khul sakti hai
    return docs.map(({ file, ...d }) => ({
      ...d,
      file: { originalName: file.originalName, mimeType: file.mimeType },
      canView: file.uploadedById === ctx.userId,
    }));
  }

  /** Student khud document upload kare; status pending rehta hai, office asli dekh kar verify karta hai */
  async addMyDocument(ctx: AccessContext, dto: AddMyDocumentDto, requestId?: string) {
    const s = await this.myRow(ctx);
    const file = await this.prisma.file.findFirst({
      where: {
        id: dto.fileId,
        instituteId: ctx.instituteId,
        uploadedById: ctx.userId,
        deletedAt: null,
      },
      select: { id: true, mimeType: true },
    });
    if (!file) throw ApiError.notFound('File not found');
    if (!file.mimeType.startsWith('image/') && file.mimeType !== 'application/pdf') {
      throw ApiError.unprocessable(
        'FILE_TYPE_NOT_ALLOWED',
        'Upload a photo (JPG/PNG/WEBP) or a PDF',
      );
    }
    return this.prisma.$transaction(async (tx) => {
      // Ek student ki do uploads ek saath aayein toh bhi limit paar na ho (count + insert atomic)
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`student-docs:${s.userId}`}))::text`;
      const [count, reused] = await Promise.all([
        tx.studentDocument.count({ where: { studentId: s.userId } }),
        tx.studentDocument.count({ where: { fileId: file.id } }),
      ]);
      if (reused > 0) throw ApiError.conflict('DUPLICATE', 'This file is already attached');
      if (count >= StudentsService.MAX_SELF_DOCS) {
        throw ApiError.unprocessable(
          'TOO_MANY_DOCUMENTS',
          'Too many documents. Remove an old one first',
        );
      }
      const doc = await tx.studentDocument.create({
        data: { studentId: s.userId, fileId: file.id, docType: dto.docType },
        select: StudentsService.MY_DOC_SELECT,
      });
      await this.audit.log(
        {
          action: 'student.document_added',
          entityType: 'student',
          entityId: s.userId,
          instituteId: ctx.instituteId,
          branchId: s.homeBranch.id,
          actorUserId: ctx.userId,
          after: {
            documentId: doc.id,
            docType: doc.docType,
            fileId: file.id,
            source: 'student_app',
          },
          requestId,
        },
        tx,
      );
      const { file: f, ...rest } = doc;
      return {
        ...rest,
        file: { originalName: f.originalName, mimeType: f.mimeType },
        canView: true,
      };
    });
  }

  /** Verified document student nahi hata sakta (office hi hatayega) */
  async removeMyDocument(ctx: AccessContext, docId: string, requestId?: string) {
    const s = await this.myRow(ctx);
    const doc = await this.prisma.studentDocument.findFirst({
      where: { id: docId, studentId: s.userId },
      select: { id: true, fileId: true, docType: true, verifyStatus: true },
    });
    if (!doc) throw ApiError.notFound('Document not found');
    if (doc.verifyStatus === 'verified') {
      throw ApiError.unprocessable(
        'DOCUMENT_VERIFIED',
        'A verified document can only be removed by your branch office',
      );
    }
    if (doc.docType === 'photo') {
      throw ApiError.unprocessable('PHOTO_DOCUMENT', 'Change your photo from the profile instead');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.studentDocument.delete({ where: { id: doc.id } });
      await this.audit.log(
        {
          action: 'student.document_removed',
          entityType: 'student',
          entityId: s.userId,
          instituteId: ctx.instituteId,
          branchId: s.homeBranch.id,
          actorUserId: ctx.userId,
          before: {
            documentId: doc.id,
            docType: doc.docType,
            fileId: doc.fileId,
            verifyStatus: doc.verifyStatus,
            source: 'student_app',
          },
          requestId,
        },
        tx,
      );
    });
  }
}
