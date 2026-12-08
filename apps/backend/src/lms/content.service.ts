import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { FilesService } from '../storage/files.service';
import type {
  CreateLessonDto,
  CreateMaterialDto,
  CreateModuleDto,
  LessonProgressDto,
  MaterialListQueryDto,
  OrderDto,
  UpdateLessonDto,
  UpdateMaterialDto,
  UpdateModuleDto,
} from './lms.dto';
import { LmsScope, type StudentBatch } from './lms-scope';

type Tx = Prisma.TransactionClient;

const LESSON_SELECT = {
  id: true,
  courseId: true,
  moduleId: true,
  batchId: true,
  title: true,
  description: true,
  lessonType: true,
  body: true,
  fileId: true,
  externalUrl: true,
  durationSec: true,
  estimatedMin: true,
  position: true,
  status: true,
  publishedAt: true,
  updatedAt: true,
} satisfies Prisma.LessonSelect;

const MATERIAL_SELECT = {
  id: true,
  courseId: true,
  moduleId: true,
  lessonId: true,
  batchId: true,
  kind: true,
  title: true,
  description: true,
  fileId: true,
  externalUrl: true,
  durationSec: true,
  downloadable: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  file: { select: { mimeType: true, sizeBytes: true, originalName: true } },
} satisfies Prisma.LearningMaterialSelect;

type MaterialRow = Prisma.LearningMaterialGetPayload<{ select: typeof MATERIAL_SELECT }>;
const materialView = ({ file, ...m }: MaterialRow) => ({
  ...m,
  file: file ? { ...file, sizeBytes: Number(file.sizeBytes) } : null,
});

/** Videos count as watched at 90% of their length */
export const VIDEO_COMPLETE_RATIO = 0.9;

@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: LmsScope,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
  ) {}

  private log(
    ctx: AccessContext,
    tx: Tx,
    action: string,
    entityType: string,
    entityId: string,
    after?: object,
    requestId?: string,
  ) {
    return this.audit.log(
      {
        action,
        entityType,
        entityId,
        instituteId: ctx.instituteId,
        actorUserId: ctx.userId,
        after,
        requestId,
      },
      tx,
    );
  }

  // ================= Staff: courses & outline =================

  async staffCourses(ctx: AccessContext) {
    const managed = await this.scope.managedBatches(ctx);
    const courseIds = await this.scope.managedCourseIds(ctx);
    const courses = await this.prisma.course.findMany({
      where: {
        instituteId: ctx.instituteId,
        deletedAt: null,
        ...(courseIds === 'all' ? {} : { id: { in: courseIds } }),
      },
      orderBy: { title: 'asc' },
      select: {
        id: true,
        code: true,
        title: true,
        description: true,
        status: true,
        level: true,
        thumbnailId: true,
        durationDays: true,
        batchCourses: {
          where: {
            batch: {
              deletedAt: null,
              ...(managed === 'all' ? {} : { id: { in: managed.map((b) => b.batchId) } }),
            },
          },
          select: {
            batch: { select: { id: true, code: true, name: true, branchId: true, status: true } },
          },
        },
        _count: { select: { lessons: { where: { deletedAt: null } } } },
      },
    });
    return courses.map(({ batchCourses, _count, ...c }) => ({
      ...c,
      lessonCount: _count.lessons,
      batches: batchCourses
        .map((b) => b.batch)
        .filter((b) => {
          if (managed === 'all') return true;
          const mb = managed.find((x) => x.batchId === b.id);
          return !!mb && (mb.courseIds === null || mb.courseIds.includes(c.id));
        }),
    }));
  }

  private async assertStaffCourse(ctx: AccessContext, courseId: string) {
    const ids = await this.scope.managedCourseIds(ctx);
    if (ids !== 'all' && !ids.includes(courseId)) throw ApiError.notFound('Course not found');
    return this.scope.course(ctx, courseId);
  }

  private async staffBatchFilter(ctx: AccessContext, batchId?: string) {
    const managed = await this.scope.managedBatches(ctx);
    if (batchId) {
      if (managed !== 'all' && !managed.some((b) => b.batchId === batchId)) {
        throw ApiError.notFound('Batch not found');
      }
      return { OR: [{ batchId: null }, { batchId }] };
    }
    return managed === 'all'
      ? {}
      : { OR: [{ batchId: null }, { batchId: { in: managed.map((b) => b.batchId) } }] };
  }

  async staffOutline(ctx: AccessContext, courseId: string, batchId?: string) {
    const course = await this.assertStaffCourse(ctx, courseId);
    const bf = await this.staffBatchFilter(ctx, batchId);
    const modules = await this.prisma.courseModule.findMany({
      where: { courseId, deletedAt: null, ...bf },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        title: true,
        description: true,
        objectives: true,
        position: true,
        batchId: true,
        status: true,
        lessons: {
          where: { deletedAt: null, ...bf },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          select: LESSON_SELECT,
        },
      },
    });
    return { course, modules };
  }

  // ================= Modules =================

  async createModule(
    ctx: AccessContext,
    courseId: string,
    dto: CreateModuleDto,
    requestId?: string,
  ) {
    await this.scope.assertCanManage(ctx, courseId, dto.batchId ?? null);
    return this.prisma.$transaction(async (tx) => {
      // Lock course row so two concurrent adds do not collide on (courseId, position)
      await tx.$executeRaw`SELECT id FROM courses WHERE id = ${courseId}::uuid FOR UPDATE`;
      const last = await tx.courseModule.aggregate({
        where: { courseId },
        _max: { position: true },
      });
      const m = await tx.courseModule.create({
        data: {
          courseId,
          batchId: dto.batchId ?? null,
          title: dto.title,
          description: dto.description,
          objectives: dto.objectives,
          position: (last._max.position ?? 0) + 1,
        },
      });
      await this.log(
        ctx,
        tx,
        'lms.module.created',
        'course_module',
        m.id,
        { courseId, batchId: m.batchId, title: m.title },
        requestId,
      );
      return m;
    });
  }

  private async moduleForWrite(ctx: AccessContext, id: string) {
    const m = await this.prisma.courseModule.findFirst({
      where: { id, deletedAt: null, course: { instituteId: ctx.instituteId } },
      select: { id: true, courseId: true, batchId: true },
    });
    if (!m) throw ApiError.notFound('Module not found');
    await this.scope.assertCanManage(ctx, m.courseId, m.batchId);
    return m;
  }

  async updateModule(ctx: AccessContext, id: string, dto: UpdateModuleDto, requestId?: string) {
    await this.moduleForWrite(ctx, id);
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.courseModule.update({ where: { id }, data: dto });
      await this.log(ctx, tx, 'lms.module.updated', 'course_module', id, dto, requestId);
      return m;
    });
  }

  async deleteModule(ctx: AccessContext, id: string, requestId?: string) {
    await this.moduleForWrite(ctx, id);
    const lessons = await this.prisma.lesson.count({ where: { moduleId: id, deletedAt: null } });
    if (lessons)
      throw ApiError.conflict(
        'MODULE_NOT_EMPTY',
        'Delete or move the lessons of this module first',
      );
    await this.prisma.$transaction(async (tx) => {
      await tx.courseModule.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.log(ctx, tx, 'lms.module.deleted', 'course_module', id, undefined, requestId);
    });
  }

  // ================= Lessons =================

  private async validateLessonContent(
    ctx: AccessContext,
    type: string,
    c: { body?: string | null; fileId?: string | null; externalUrl?: string | null },
  ) {
    let mime: string | null = null;
    if (c.fileId) mime = (await this.files.assertOwnUpload(ctx, c.fileId)).mimeType;
    const bad = (msg: string) => ApiError.unprocessable('INVALID_LESSON_CONTENT', msg);
    if (type === 'video') {
      if (!c.fileId && !c.externalUrl)
        throw bad('A video lesson needs an MP4 file or a video link');
      if (mime && mime !== 'video/mp4') throw bad('Video lessons accept MP4 files only');
    } else if (type === 'pdf') {
      if (!c.fileId) throw bad('A PDF lesson needs a PDF file');
      if (mime !== 'application/pdf') throw bad('PDF lessons accept PDF files only');
    } else if (type === 'text') {
      if (!c.body?.trim()) throw bad('A text lesson needs content');
    } else if (type === 'link') {
      if (!c.externalUrl) throw bad('A link lesson needs a link');
    }
  }

  async createLesson(
    ctx: AccessContext,
    moduleId: string,
    dto: CreateLessonDto,
    requestId?: string,
  ) {
    const mod = await this.prisma.courseModule.findFirst({
      where: { id: moduleId, deletedAt: null, course: { instituteId: ctx.instituteId } },
      select: { id: true, courseId: true, batchId: true },
    });
    if (!mod) throw ApiError.notFound('Module not found');
    const batchId = dto.batchId ?? mod.batchId;
    if (mod.batchId && batchId !== mod.batchId) {
      throw ApiError.unprocessable('BATCH_MISMATCH', 'This module belongs to another batch');
    }
    await this.scope.assertCanManage(ctx, mod.courseId, batchId);
    await this.validateLessonContent(ctx, dto.lessonType, dto);
    return this.prisma.$transaction(async (tx) => {
      const last = await tx.lesson.aggregate({ where: { moduleId }, _max: { position: true } });
      const l = await tx.lesson.create({
        data: {
          instituteId: ctx.instituteId,
          courseId: mod.courseId,
          moduleId,
          batchId,
          title: dto.title,
          description: dto.description,
          lessonType: dto.lessonType,
          body: dto.body,
          fileId: dto.fileId,
          externalUrl: dto.externalUrl,
          durationSec: dto.durationSec,
          estimatedMin: dto.estimatedMin,
          position: (last._max.position ?? 0) + 1,
          createdById: ctx.userId,
        },
        select: LESSON_SELECT,
      });
      await this.log(
        ctx,
        tx,
        'lms.lesson.created',
        'lesson',
        l.id,
        { moduleId, batchId, title: l.title, type: l.lessonType },
        requestId,
      );
      return l;
    });
  }

  private async lessonForWrite(ctx: AccessContext, id: string) {
    const l = await this.prisma.lesson.findFirst({
      where: { id, instituteId: ctx.instituteId, deletedAt: null },
      select: { ...LESSON_SELECT, course: { select: { title: true } } },
    });
    if (!l) throw ApiError.notFound('Lesson not found');
    await this.scope.assertCanManage(ctx, l.courseId, l.batchId);
    return l;
  }

  async updateLesson(ctx: AccessContext, id: string, dto: UpdateLessonDto, requestId?: string) {
    const cur = await this.lessonForWrite(ctx, id);
    const merged = {
      body: dto.body ?? cur.body,
      fileId: dto.fileId ?? cur.fileId,
      externalUrl: dto.externalUrl ?? cur.externalUrl,
    };
    await this.validateLessonContent(ctx, cur.lessonType, merged);
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.lesson.update({ where: { id }, data: dto, select: LESSON_SELECT });
      await this.log(ctx, tx, 'lms.lesson.updated', 'lesson', id, dto, requestId);
      return l;
    });
  }

  async setLessonStatus(ctx: AccessContext, id: string, publish: boolean, requestId?: string) {
    const cur = await this.lessonForWrite(ctx, id);
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.lesson.update({
        where: { id },
        data: {
          status: publish ? 'published' : 'draft',
          ...(publish && !cur.publishedAt ? { publishedAt: new Date() } : {}),
        },
        select: LESSON_SELECT,
      });
      await this.log(
        ctx,
        tx,
        publish ? 'lms.lesson.published' : 'lms.lesson.unpublished',
        'lesson',
        id,
        undefined,
        requestId,
      );
      // Notify only on the first publish (no duplicate notifications on re-publish)
      if (publish && !cur.publishedAt) {
        await this.notifications.send(tx, {
          template: cur.lessonType === 'video' ? 'lesson.new_video' : 'lesson.new',
          vars: { title: cur.title, course: cur.course.title },
          instituteId: ctx.instituteId,
          ...(await this.scope.audience(ctx, cur.courseId, cur.batchId)),
          data: { kind: 'lesson', lessonId: id, courseId: cur.courseId },
        });
      }
      return l;
    });
  }

  async deleteLesson(ctx: AccessContext, id: string, requestId?: string) {
    const l = await this.lessonForWrite(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.lesson.update({ where: { id }, data: { deletedAt: new Date(), status: 'draft' } });
      await this.log(ctx, tx, 'lms.lesson.deleted', 'lesson', id, undefined, requestId);
    });
    // lesson video bytes go too (materials of the lesson stay until deleted themselves)
    await this.files.releaseIfUnused([l.fileId]);
  }

  async reorderLessons(ctx: AccessContext, moduleId: string, dto: OrderDto, requestId?: string) {
    const lessons = await this.prisma.lesson.findMany({
      where: { id: { in: dto.ids }, moduleId, instituteId: ctx.instituteId, deletedAt: null },
      select: { id: true, courseId: true, batchId: true },
    });
    if (lessons.length !== new Set(dto.ids).size)
      throw ApiError.unprocessable('INVALID_ORDER', 'Every id must be a lesson of this module');
    for (const key of new Set(lessons.map((l) => `${l.courseId}|${l.batchId ?? ''}`))) {
      const [courseId, batchId] = key.split('|');
      await this.scope.assertCanManage(ctx, courseId, batchId || null);
    }
    await this.prisma.$transaction(async (tx) => {
      for (const [i, id] of dto.ids.entries())
        await tx.lesson.update({ where: { id }, data: { position: i + 1 } });
      await this.log(
        ctx,
        tx,
        'lms.lesson.reordered',
        'course_module',
        moduleId,
        { ids: dto.ids },
        requestId,
      );
    });
    return { ok: true };
  }

  // ================= Materials =================

  async listMaterials(ctx: AccessContext, q: MaterialListQueryDto) {
    const where: Prisma.LearningMaterialWhereInput = {
      AND: [
        { instituteId: ctx.instituteId, deletedAt: null },
        await this.scope.staffContentWhere(ctx),
        q.courseId ? { courseId: q.courseId } : {},
        q.moduleId ? { moduleId: q.moduleId } : {},
        q.lessonId ? { lessonId: q.lessonId } : {},
        q.batchId ? { batchId: q.batchId } : {},
        q.kind ? { kind: q.kind as 'pdf' } : {},
        q.q ? { title: { contains: q.q, mode: 'insensitive' } } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.learningMaterial.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: MATERIAL_SELECT,
        ...skipTake(q),
      }),
      this.prisma.learningMaterial.count({ where }),
    ]);
    return paged(rows.map(materialView), total, q);
  }

  private async validateMaterialLinks(
    ctx: AccessContext,
    courseId: string,
    moduleId?: string | null,
    lessonId?: string | null,
  ) {
    if (moduleId) {
      const m = await this.prisma.courseModule.count({
        where: { id: moduleId, courseId, deletedAt: null },
      });
      if (!m)
        throw ApiError.unprocessable('INVALID_MODULE', 'Module does not belong to this course');
    }
    if (lessonId) {
      const l = await this.prisma.lesson.count({
        where: {
          id: lessonId,
          courseId,
          instituteId: ctx.instituteId,
          deletedAt: null,
          ...(moduleId ? { moduleId } : {}),
        },
      });
      if (!l)
        throw ApiError.unprocessable(
          'INVALID_LESSON',
          'Lesson does not belong to this course/module',
        );
    }
  }

  async createMaterial(ctx: AccessContext, dto: CreateMaterialDto, requestId?: string) {
    await this.scope.assertCanManage(ctx, dto.courseId, dto.batchId ?? null);
    await this.validateMaterialLinks(ctx, dto.courseId, dto.moduleId, dto.lessonId);
    const bad = (msg: string) => ApiError.unprocessable('INVALID_MATERIAL', msg);
    const mime = dto.fileId ? (await this.files.assertOwnUpload(ctx, dto.fileId)).mimeType : null;
    if (dto.kind === 'link' && !dto.externalUrl) throw bad('A link is required');
    if (dto.kind !== 'link' && !dto.fileId && !(dto.kind === 'video' && dto.externalUrl))
      throw bad('A file is required');
    if (dto.kind === 'video' && mime && mime !== 'video/mp4') throw bad('Videos must be MP4 files');
    if (dto.kind === 'pdf' && mime && mime !== 'application/pdf') throw bad('Upload a PDF file');
    if (dto.kind === 'note' && mime === 'video/mp4')
      throw bad('Use the video type for video files');
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.learningMaterial.create({
        data: {
          instituteId: ctx.instituteId,
          courseId: dto.courseId,
          moduleId: dto.moduleId,
          lessonId: dto.lessonId,
          batchId: dto.batchId,
          kind: dto.kind,
          title: dto.title,
          description: dto.description,
          fileId: dto.fileId,
          externalUrl: dto.externalUrl,
          durationSec: dto.durationSec,
          downloadable: dto.downloadable ?? false,
          createdById: ctx.userId,
        },
        select: MATERIAL_SELECT,
      });
      await this.log(
        ctx,
        tx,
        'lms.material.created',
        'learning_material',
        m.id,
        { courseId: m.courseId, batchId: m.batchId, kind: m.kind, title: m.title },
        requestId,
      );
      return materialView(m);
    });
  }

  private async materialForWrite(ctx: AccessContext, id: string) {
    const m = await this.prisma.learningMaterial.findFirst({
      where: { id, instituteId: ctx.instituteId, deletedAt: null },
      select: { ...MATERIAL_SELECT, course: { select: { title: true } } },
    });
    if (!m) throw ApiError.notFound('Material not found');
    await this.scope.assertCanManage(ctx, m.courseId, m.batchId);
    return m;
  }

  async updateMaterial(ctx: AccessContext, id: string, dto: UpdateMaterialDto, requestId?: string) {
    const cur = await this.materialForWrite(ctx, id);
    await this.validateMaterialLinks(ctx, cur.courseId, dto.moduleId ?? cur.moduleId, dto.lessonId);
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.learningMaterial.update({
        where: { id },
        data: dto,
        select: MATERIAL_SELECT,
      });
      await this.log(ctx, tx, 'lms.material.updated', 'learning_material', id, dto, requestId);
      return materialView(m);
    });
  }

  async setMaterialStatus(ctx: AccessContext, id: string, publish: boolean, requestId?: string) {
    const cur = await this.materialForWrite(ctx, id);
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.learningMaterial.update({
        where: { id },
        data: { status: publish ? 'published' : 'draft' },
        select: MATERIAL_SELECT,
      });
      await this.log(
        ctx,
        tx,
        publish ? 'lms.material.published' : 'lms.material.unpublished',
        'learning_material',
        id,
        undefined,
        requestId,
      );
      if (publish && cur.status !== 'published') {
        const seen = await tx.notification.count({
          where: { data: { path: ['materialId'], equals: id } },
        });
        if (!seen) {
          await this.notifications.send(tx, {
            template: cur.kind === 'video' ? 'material.new_video' : 'material.new',
            vars: { title: cur.title, course: cur.course.title },
            instituteId: ctx.instituteId,
            ...(await this.scope.audience(ctx, cur.courseId, cur.batchId)),
            data: { kind: 'material', materialId: id, courseId: cur.courseId },
          });
        }
      }
      return materialView(m);
    });
  }

  async deleteMaterial(ctx: AccessContext, id: string, requestId?: string) {
    const m = await this.materialForWrite(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.learningMaterial.update({
        where: { id },
        data: { deletedAt: new Date(), status: 'draft' },
      });
      await this.log(
        ctx,
        tx,
        'lms.material.deleted',
        'learning_material',
        id,
        undefined,
        requestId,
      );
    });
    // Video / PDF bytes go too (unless something else still uses the file)
    await this.files.releaseIfUnused([m.fileId]);
  }

  // ================= Media links (staff or student) =================

  private async canStaffSee(ctx: AccessContext, courseId: string, batchId: string | null) {
    const managed = await this.scope.managedBatches(ctx);
    if (managed === 'all') return true;
    const courseIds = await this.scope.managedCourseIds(ctx);
    if (!(courseIds as string[]).includes(courseId)) return false;
    return batchId === null || managed.some((b) => b.batchId === batchId);
  }

  private async assertCanView(
    ctx: AccessContext,
    row: { courseId: string; batchId: string | null; status: string },
  ) {
    if (row.status === 'published') {
      const sb = await this.scope.studentBatches(ctx);
      if (this.scope.studentCanSee(sb, row.courseId, row.batchId)) return;
    }
    if (await this.canStaffSee(ctx, row.courseId, row.batchId)) return;
    throw ApiError.notFound('Content not found');
  }

  async lessonMedia(ctx: AccessContext, id: string) {
    const l = await this.prisma.lesson.findFirst({
      where: { id, instituteId: ctx.instituteId, deletedAt: null },
      select: {
        courseId: true,
        batchId: true,
        status: true,
        fileId: true,
        externalUrl: true,
        file: { select: { mimeType: true } },
      },
    });
    if (!l) throw ApiError.notFound('Lesson not found');
    await this.assertCanView(ctx, l);
    if (!l.fileId)
      return { url: null, externalUrl: l.externalUrl, mimeType: null, expiresAt: null };
    return {
      ...this.files.signMediaUrl(ctx, l.fileId),
      externalUrl: null,
      mimeType: l.file?.mimeType ?? null,
    };
  }

  async materialMedia(ctx: AccessContext, id: string) {
    const m = await this.prisma.learningMaterial.findFirst({
      where: { id, instituteId: ctx.instituteId, deletedAt: null },
      select: {
        courseId: true,
        batchId: true,
        status: true,
        fileId: true,
        externalUrl: true,
        downloadable: true,
        file: { select: { mimeType: true, originalName: true } },
      },
    });
    if (!m) throw ApiError.notFound('Material not found');
    await this.assertCanView(ctx, m);
    if (!m.fileId)
      return {
        url: null,
        externalUrl: m.externalUrl,
        mimeType: null,
        expiresAt: null,
        downloadable: false,
      };
    return {
      ...this.files.signMediaUrl(ctx, m.fileId),
      externalUrl: null,
      mimeType: m.file?.mimeType ?? null,
      fileName: m.file?.originalName ?? null,
      downloadable: m.downloadable,
    };
  }

  // ================= Student =================

  /** Published, visible lessons of a course for the student's batches */
  lessonWhereForStudent(sb: StudentBatch[], courseId?: string): Prisma.LessonWhereInput {
    return {
      deletedAt: null,
      status: 'published',
      module: { deletedAt: null, status: 'published' },
      OR: this.scope.studentContentOr(sb),
      ...(courseId ? { courseId } : {}),
    };
  }

  async studentCourses(ctx: AccessContext) {
    const sb = await this.scope.studentBatches(ctx);
    const courseIds = [...new Set(sb.flatMap((b) => b.courseIds))];
    if (!courseIds.length) return [];
    const [courses, totals, done, completions, batches] = await Promise.all([
      this.prisma.course.findMany({
        where: { id: { in: courseIds }, instituteId: ctx.instituteId, deletedAt: null },
        select: {
          id: true,
          code: true,
          title: true,
          description: true,
          level: true,
          thumbnailId: true,
          durationDays: true,
        },
        orderBy: { title: 'asc' },
      }),
      this.prisma.lesson.groupBy({
        by: ['courseId'],
        where: this.lessonWhereForStudent(sb),
        _count: { _all: true },
      }),
      this.prisma.lessonProgress.findMany({
        where: { studentId: ctx.userId, completed: true, lesson: this.lessonWhereForStudent(sb) },
        select: { lesson: { select: { courseId: true } } },
      }),
      this.prisma.courseCompletion.findMany({
        where: { studentId: ctx.userId },
        select: { courseId: true, completedAt: true },
      }),
      this.prisma.batch.findMany({
        where: { id: { in: sb.map((b) => b.batchId) } },
        select: { id: true, code: true, name: true },
      }),
    ]);
    return courses.map((c) => {
      const total = totals.find((t) => t.courseId === c.id)?._count._all ?? 0;
      const completed = done.filter((d) => d.lesson.courseId === c.id).length;
      const b = sb.find((x) => x.courseIds.includes(c.id));
      return {
        ...c,
        batch: batches.find((x) => x.id === b?.batchId) ?? null,
        totalLessons: total,
        completedLessons: completed,
        progressPercent: total ? Math.floor((completed * 100) / total) : 0,
        completedAt: completions.find((x) => x.courseId === c.id)?.completedAt ?? null,
      };
    });
  }

  async studentCourse(ctx: AccessContext, courseId: string) {
    const sb = await this.scope.studentBatches(ctx);
    const batch = sb.find((b) => b.courseIds.includes(courseId));
    if (!batch) throw ApiError.notFound('Course not found');
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, instituteId: ctx.instituteId, deletedAt: null },
      select: {
        id: true,
        code: true,
        title: true,
        description: true,
        objectives: true,
        level: true,
        durationDays: true,
        thumbnailId: true,
      },
    });
    if (!course) throw ApiError.notFound('Course not found');
    const modules = await this.prisma.courseModule.findMany({
      where: {
        courseId,
        deletedAt: null,
        status: 'published',
        OR: [{ batchId: null }, { batchId: { in: sb.map((b) => b.batchId) } }],
      },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        title: true,
        description: true,
        objectives: true,
        position: true,
        lessons: {
          where: this.lessonWhereForStudent(sb, courseId),
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            title: true,
            lessonType: true,
            durationSec: true,
            estimatedMin: true,
            position: true,
            progress: {
              where: { studentId: ctx.userId },
              select: { completed: true, positionSec: true },
            },
          },
        },
      },
    });
    const materials = await this.prisma.learningMaterial.count({
      where: {
        courseId,
        deletedAt: null,
        status: 'published',
        OR: this.scope.studentContentOr(sb),
      },
    });
    let total = 0;
    let done = 0;
    const outline = modules.map((m) => ({
      ...m,
      lessons: m.lessons.map(({ progress, ...l }) => {
        total++;
        if (progress[0]?.completed) done++;
        return {
          ...l,
          completed: progress[0]?.completed ?? false,
          positionSec: progress[0]?.positionSec ?? 0,
        };
      }),
    }));
    return {
      course,
      batchId: batch.batchId,
      modules: outline,
      materialCount: materials,
      totalLessons: total,
      completedLessons: done,
      progressPercent: total ? Math.floor((done * 100) / total) : 0,
    };
  }

  async studentLesson(ctx: AccessContext, id: string) {
    const sb = await this.scope.studentBatches(ctx);
    const l = await this.prisma.lesson.findFirst({
      where: { id, instituteId: ctx.instituteId, ...this.lessonWhereForStudent(sb) },
      select: {
        ...LESSON_SELECT,
        module: { select: { title: true } },
        course: { select: { title: true, code: true } },
        progress: {
          where: { studentId: ctx.userId },
          select: { completed: true, positionSec: true, watchedSec: true, completedAt: true },
        },
        materials: {
          where: { deletedAt: null, status: 'published', OR: this.scope.studentContentOr(sb) },
          select: MATERIAL_SELECT,
        },
      },
    });
    if (!l) throw ApiError.notFound('Lesson not found');
    // prev / next in outline order (module position, lesson position)
    const all = await this.prisma.lesson.findMany({
      where: this.lessonWhereForStudent(sb, l.courseId),
      orderBy: [{ module: { position: 'asc' } }, { position: 'asc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    const i = all.findIndex((x) => x.id === id);
    const { progress, materials, ...rest } = l;
    return {
      ...rest,
      progress: progress[0] ?? {
        completed: false,
        positionSec: 0,
        watchedSec: 0,
        completedAt: null,
      },
      materials: materials.map(materialView),
      previousLessonId: i > 0 ? all[i - 1].id : null,
      nextLessonId: i >= 0 && i < all.length - 1 ? all[i + 1].id : null,
    };
  }

  async saveLessonProgress(ctx: AccessContext, id: string, dto: LessonProgressDto) {
    const sb = await this.scope.studentBatches(ctx);
    const l = await this.prisma.lesson.findFirst({
      where: { id, instituteId: ctx.instituteId, ...this.lessonWhereForStudent(sb) },
      select: { id: true, lessonType: true, durationSec: true },
    });
    if (!l) throw ApiError.notFound('Lesson not found');
    const cur = await this.prisma.lessonProgress.findUnique({
      where: { studentId_lessonId: { studentId: ctx.userId, lessonId: id } },
    });
    const cap = (v: number) => (l.durationSec ? Math.min(v, l.durationSec) : v);
    const watched = Math.max(cur?.watchedSec ?? 0, cap(dto.watchedSec ?? 0));
    const positionSec =
      dto.positionSec === undefined ? (cur?.positionSec ?? 0) : cap(dto.positionSec);
    let completed = cur?.completed ?? false;
    if (!completed) {
      const videoWatched =
        l.lessonType === 'video' &&
        !!l.durationSec &&
        watched >= l.durationSec * VIDEO_COMPLETE_RATIO;
      if (dto.completed) {
        if (l.lessonType === 'video' && l.durationSec && !videoWatched) {
          throw ApiError.unprocessable(
            'VIDEO_NOT_WATCHED',
            'Watch at least 90% of the video to complete this lesson',
          );
        }
        completed = true;
      } else if (videoWatched) {
        completed = true;
      }
    }
    return this.prisma.lessonProgress.upsert({
      where: { studentId_lessonId: { studentId: ctx.userId, lessonId: id } },
      create: {
        studentId: ctx.userId,
        lessonId: id,
        positionSec,
        watchedSec: watched,
        completed,
        completedAt: completed ? new Date() : null,
      },
      update: {
        positionSec,
        watchedSec: watched,
        completed,
        ...(completed && !cur?.completed ? { completedAt: new Date() } : {}),
      },
      select: {
        lessonId: true,
        positionSec: true,
        watchedSec: true,
        completed: true,
        completedAt: true,
      },
    });
  }

  async studentMaterials(ctx: AccessContext, q: MaterialListQueryDto) {
    const sb = await this.scope.studentBatches(ctx);
    const where: Prisma.LearningMaterialWhereInput = {
      instituteId: ctx.instituteId,
      deletedAt: null,
      status: 'published',
      OR: this.scope.studentContentOr(sb),
      ...(q.courseId ? { courseId: q.courseId } : {}),
      ...(q.moduleId ? { moduleId: q.moduleId } : {}),
      ...(q.lessonId ? { lessonId: q.lessonId } : {}),
      ...(q.kind ? { kind: q.kind as 'pdf' } : {}),
      ...(q.q ? { title: { contains: q.q, mode: 'insensitive' as const } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.learningMaterial.findMany({
        where,
        orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
        select: {
          ...MATERIAL_SELECT,
          progress: { where: { studentId: ctx.userId }, select: { completed: true } },
        },
        ...skipTake(q),
      }),
      this.prisma.learningMaterial.count({ where }),
    ]);
    return paged(
      rows.map(({ progress, ...m }) => ({
        ...materialView(m),
        viewed: progress[0]?.completed ?? false,
      })),
      total,
      q,
    );
  }

  async markMaterialViewed(ctx: AccessContext, id: string) {
    const sb = await this.scope.studentBatches(ctx);
    const m = await this.prisma.learningMaterial.findFirst({
      where: {
        id,
        instituteId: ctx.instituteId,
        deletedAt: null,
        status: 'published',
        OR: this.scope.studentContentOr(sb),
      },
      select: { id: true },
    });
    if (!m) throw ApiError.notFound('Material not found');
    await this.prisma.materialProgress.upsert({
      where: { studentId_materialId: { studentId: ctx.userId, materialId: id } },
      create: { studentId: ctx.userId, materialId: id, completed: true },
      update: { completed: true },
    });
    return { ok: true };
  }
}
