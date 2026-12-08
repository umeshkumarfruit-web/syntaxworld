import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { FilesService } from '../storage/files.service';
import type {
  CreateLectureDto,
  LectureListQueryDto,
  LectureRecordingDto,
  UpdateLectureDto,
} from './lms.dto';
import { LmsScope } from './lms-scope';

type Tx = Prisma.TransactionClient;

const LECTURE_SELECT = {
  id: true,
  batchId: true,
  title: true,
  scheduledAt: true,
  durationMin: true,
  recordingMaterialId: true,
  createdAt: true,
  batch: { select: { code: true, name: true } },
  trainer: { select: { userId: true, fullName: true } },
  recording: {
    select: {
      id: true,
      title: true,
      fileId: true,
      externalUrl: true,
      durationSec: true,
      status: true,
      deletedAt: true,
    },
  },
} satisfies Prisma.LectureSelect;

type LectureRow = Prisma.LectureGetPayload<{ select: typeof LECTURE_SELECT }>;

function lectureView(l: LectureRow) {
  const rec = l.recording && !l.recording.deletedAt ? l.recording : null;
  return {
    id: l.id,
    batchId: l.batchId,
    batch: l.batch,
    title: l.title,
    scheduledAt: l.scheduledAt.toISOString(),
    durationMin: l.durationMin,
    trainer: { id: l.trainer.userId, fullName: l.trainer.fullName },
    recording: rec
      ? {
          materialId: rec.id,
          title: rec.title,
          hasFile: !!rec.fileId,
          externalUrl: rec.externalUrl,
          durationSec: rec.durationSec,
          published: rec.status === 'published',
        }
      : null,
  };
}

const when = (d: Date) =>
  d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

/**
 * Lectures: a class of a batch (title + time) and, later, its recording.
 * Trainer: only batches with an ACTIVE assignment. Branch Admin: batches in their branches.
 * Super Admin: all. Students: lectures of batches they are actively enrolled in.
 * The recording is stored as a published video LearningMaterial of the batch, so the existing
 * student video player / media links / progress work unchanged.
 */
@Injectable()
export class LecturesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: LmsScope,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
  ) {}

  private log(
    ctx: AccessContext,
    tx: Tx,
    action: string,
    entityId: string,
    after?: object,
    requestId?: string,
  ) {
    return this.audit.log(
      {
        action,
        entityType: 'lecture',
        entityId,
        instituteId: ctx.instituteId,
        actorUserId: ctx.userId,
        after,
        requestId,
      },
      tx,
    );
  }

  /** Caller may manage this batch. Returns the batch and the course ids the caller may use in it. */
  private async managedBatch(ctx: AccessContext, batchId: string) {
    const batch = await this.prisma.batch.findFirst({
      where: { id: batchId, instituteId: ctx.instituteId, deletedAt: null },
      select: { id: true, branchId: true, courses: { select: { courseId: true } } },
    });
    if (!batch) throw ApiError.notFound('Batch not found');
    const batchCourses = batch.courses.map((c) => c.courseId);
    const managed = await this.scope.managedBatches(ctx);
    if (managed === 'all') return { batch, courseIds: batchCourses };
    const mb = managed.find((b) => b.batchId === batchId);
    if (!mb) throw ApiError.forbidden('You are not assigned to this batch');
    return {
      batch,
      courseIds:
        mb.courseIds === null
          ? batchCourses
          : batchCourses.filter((c) => mb.courseIds!.includes(c)),
    };
  }

  /** Trainer of the lecture: the caller when they have a staff profile, else the batch's trainer */
  private async trainerFor(ctx: AccessContext, batchId: string): Promise<string> {
    const me = await this.prisma.staffProfile.findFirst({
      where: { userId: ctx.userId, instituteId: ctx.instituteId, deletedAt: null },
      select: { userId: true },
    });
    if (me) return me.userId;
    const a = await this.prisma.trainerAssignment.findFirst({
      where: { batchId, OR: [{ toDate: null }, { toDate: { gte: new Date() } }] },
      orderBy: { fromDate: 'desc' },
      select: { trainerId: true },
    });
    if (!a) {
      throw ApiError.unprocessable('NO_TRAINER', 'Assign a trainer to this batch first');
    }
    return a.trainerId;
  }

  private async lectureForWrite(ctx: AccessContext, id: string) {
    const l = await this.prisma.lecture.findFirst({
      where: { id, batch: { instituteId: ctx.instituteId, deletedAt: null } },
      select: LECTURE_SELECT,
    });
    if (!l) throw ApiError.notFound('Lecture not found');
    const m = await this.managedBatch(ctx, l.batchId);
    return { lecture: l, ...m };
  }

  // ---------------------------------------------------------------- staff
  async list(ctx: AccessContext, q: LectureListQueryDto) {
    const managed = await this.scope.managedBatches(ctx);
    if (q.batchId) await this.managedBatch(ctx, q.batchId);
    const where: Prisma.LectureWhereInput = {
      batch: { instituteId: ctx.instituteId, deletedAt: null },
      ...(q.batchId
        ? { batchId: q.batchId }
        : managed === 'all'
          ? {}
          : { batchId: { in: managed.map((b) => b.batchId) } }),
    };
    const rows = await this.prisma.lecture.findMany({
      where,
      orderBy: { scheduledAt: 'desc' },
      take: 200,
      select: LECTURE_SELECT,
    });
    return rows.map(lectureView);
  }

  async create(ctx: AccessContext, dto: CreateLectureDto, requestId?: string) {
    const { batch } = await this.managedBatch(ctx, dto.batchId);
    const trainerId = await this.trainerFor(ctx, dto.batchId);
    const scheduledAt = new Date(dto.scheduledAt);
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.lecture.create({
        data: {
          batchId: batch.id,
          trainerId,
          title: dto.title,
          scheduledAt,
          durationMin: dto.durationMin,
        },
        select: LECTURE_SELECT,
      });
      await this.log(
        ctx,
        tx,
        'lms.lecture.created',
        l.id,
        { batchId: batch.id, title: l.title, scheduledAt: l.scheduledAt },
        requestId,
      );
      if (scheduledAt > new Date()) {
        await this.notifications.send(tx, {
          template: 'class.scheduled',
          vars: { title: l.title, when: when(scheduledAt) },
          instituteId: ctx.instituteId,
          ...(await this.scope.audience(ctx, '', batch.id)),
          data: { kind: 'lecture', lectureId: l.id, batchId: batch.id },
        });
      }
      return lectureView(l);
    });
  }

  async update(ctx: AccessContext, id: string, dto: UpdateLectureDto, requestId?: string) {
    await this.lectureForWrite(ctx, id);
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.lecture.update({
        where: { id },
        data: {
          title: dto.title,
          scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : undefined,
          durationMin: dto.durationMin,
        },
        select: LECTURE_SELECT,
      });
      await this.log(ctx, tx, 'lms.lecture.updated', id, dto, requestId);
      return lectureView(l);
    });
  }

  /** File of the lecture's current recording (to free its storage after delete / replace) */
  private async recordingFileId(materialId: string | null) {
    if (!materialId) return null;
    const m = await this.prisma.learningMaterial.findUnique({
      where: { id: materialId },
      select: { fileId: true },
    });
    return m?.fileId ?? null;
  }

  async remove(ctx: AccessContext, id: string, requestId?: string) {
    const { lecture } = await this.lectureForWrite(ctx, id);
    const oldFile = await this.recordingFileId(lecture.recordingMaterialId);
    await this.prisma.$transaction(async (tx) => {
      await tx.lecture.delete({ where: { id } });
      if (lecture.recordingMaterialId) {
        await tx.learningMaterial.update({
          where: { id: lecture.recordingMaterialId },
          data: { deletedAt: new Date(), status: 'draft' },
        });
      }
      await this.log(ctx, tx, 'lms.lecture.deleted', id, { title: lecture.title }, requestId);
    });
    await this.files.releaseIfUnused([oldFile]);
  }

  /** Add or replace the recording. It is published to the batch's students right away. */
  async setRecording(ctx: AccessContext, id: string, dto: LectureRecordingDto, requestId?: string) {
    const { lecture, courseIds } = await this.lectureForWrite(ctx, id);
    if (!dto.fileId && !dto.externalUrl) {
      throw ApiError.unprocessable('INVALID_RECORDING', 'Upload an MP4 file or give a video link');
    }
    if (dto.fileId) {
      const f = await this.files.assertOwnUpload(ctx, dto.fileId);
      if (f.mimeType !== 'video/mp4') {
        throw ApiError.unprocessable('INVALID_RECORDING', 'Recordings must be MP4 files');
      }
    }
    const existing =
      lecture.recording && !lecture.recording.deletedAt ? lecture.recording.id : null;

    let courseId: string | undefined;
    if (!existing) {
      courseId = dto.courseId;
      if (!courseId) {
        if (courseIds.length !== 1) {
          throw ApiError.unprocessable(
            'COURSE_REQUIRED',
            'This batch has more than one course. Choose the course for this recording.',
          );
        }
        courseId = courseIds[0];
      }
      if (!courseIds.includes(courseId)) {
        throw ApiError.forbidden('You cannot add content for this course in this batch');
      }
      await this.scope.assertCanManage(ctx, courseId, lecture.batchId);
    }

    const media = {
      fileId: dto.fileId ?? null,
      externalUrl: dto.fileId ? null : (dto.externalUrl ?? null),
      durationSec: dto.durationSec ?? (lecture.durationMin ? lecture.durationMin * 60 : undefined),
    };

    const replacedFile = existing ? await this.recordingFileId(existing) : null;
    const result = await this.prisma.$transaction(async (tx) => {
      let materialId = existing;
      if (materialId) {
        await tx.learningMaterial.update({
          where: { id: materialId },
          data: { ...media, status: 'published' },
        });
      } else {
        const m = await tx.learningMaterial.create({
          data: {
            instituteId: ctx.instituteId,
            courseId: courseId!,
            batchId: lecture.batchId,
            kind: 'video',
            title: `Recording: ${lecture.title}`.slice(0, 200),
            ...media,
            status: 'published',
            createdById: ctx.userId,
          },
          select: { id: true },
        });
        materialId = m.id;
        await tx.lecture.update({ where: { id }, data: { recordingMaterialId: m.id } });
        await this.notifications.send(tx, {
          template: 'class.recording',
          vars: { title: lecture.title },
          instituteId: ctx.instituteId,
          ...(await this.scope.audience(ctx, courseId!, lecture.batchId)),
          data: { kind: 'material', materialId: m.id, courseId: courseId!, lectureId: id },
        });
      }
      await this.log(
        ctx,
        tx,
        existing ? 'lms.lecture.recording_replaced' : 'lms.lecture.recording_added',
        id,
        { materialId, file: !!dto.fileId },
        requestId,
      );
      const l = await tx.lecture.findUniqueOrThrow({ where: { id }, select: LECTURE_SELECT });
      return lectureView(l);
    });
    // Replaced video: free the old file (unless it is the same file)
    if (replacedFile && replacedFile !== dto.fileId)
      await this.files.releaseIfUnused([replacedFile]);
    return result;
  }

  async removeRecording(ctx: AccessContext, id: string, requestId?: string) {
    const { lecture } = await this.lectureForWrite(ctx, id);
    if (!lecture.recordingMaterialId) return lectureView(lecture);
    const oldFile = await this.recordingFileId(lecture.recordingMaterialId);
    const view = await this.prisma.$transaction(async (tx) => {
      await tx.learningMaterial.update({
        where: { id: lecture.recordingMaterialId! },
        data: { deletedAt: new Date(), status: 'draft' },
      });
      const l = await tx.lecture.update({
        where: { id },
        data: { recordingMaterialId: null },
        select: LECTURE_SELECT,
      });
      await this.log(ctx, tx, 'lms.lecture.recording_removed', id, undefined, requestId);
      return lectureView(l);
    });
    await this.files.releaseIfUnused([oldFile]);
    return view;
  }

  // -------------------------------------------------------------- student
  async studentList(ctx: AccessContext) {
    const sb = await this.scope.studentBatches(ctx);
    if (!sb.length) return [];
    const rows = await this.prisma.lecture.findMany({
      where: { batchId: { in: sb.map((b) => b.batchId) }, batch: { deletedAt: null } },
      orderBy: { scheduledAt: 'desc' },
      take: 200,
      select: LECTURE_SELECT,
    });
    // Students only see a published, not-deleted recording
    return rows.map((r) => {
      const v = lectureView(r);
      return { ...v, recording: v.recording?.published ? v.recording : null };
    });
  }
}
