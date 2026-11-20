import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type {
  AddModuleDto,
  CourseListQueryDto,
  CreateCourseDto,
  ReorderModulesDto,
  UpdateCourseDto,
} from './courses.dto';

const COURSE_SELECT = {
  id: true,
  code: true,
  title: true,
  description: true,
  baseFee: true,
  durationDays: true,
  sellableOnline: true,
  status: true,
  thumbnailId: true,
  createdAt: true,
  updatedAt: true,
  modules: { select: { id: true, title: true, position: true }, orderBy: { position: 'asc' } },
} satisfies Prisma.CourseSelect;

type CourseRow = Prisma.CourseGetPayload<{ select: typeof COURSE_SELECT }>;

const view = (c: CourseRow) => ({ ...c, baseFee: c.baseFee.toFixed(2) });

/** Course institute-level hai (sab branches ka ek catalog). Sirf SA badal sakta hai. */
@Injectable()
export class CoursesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Jo course edit nahi kar sakta (BA, trainer, student) use sirf published dikhte hain */
  private visibleWhere(ctx: AccessContext): Prisma.CourseWhereInput {
    return {
      instituteId: ctx.instituteId,
      deletedAt: null,
      ...(ctx.permissions.has('courses.update') ? {} : { status: 'published' }),
    };
  }

  private async assertThumbnail(ctx: AccessContext, fileId: string | undefined) {
    if (!fileId) return;
    const f = await this.prisma.file.findFirst({
      where: { id: fileId, instituteId: ctx.instituteId, deletedAt: null },
      select: { mimeType: true },
    });
    if (!f) throw ApiError.notFound('File not found');
    if (!f.mimeType.startsWith('image/')) {
      throw ApiError.unprocessable('FILE_TYPE_NOT_ALLOWED', 'Thumbnail must be an image');
    }
  }

  async list(ctx: AccessContext, q: CourseListQueryDto) {
    const where: Prisma.CourseWhereInput = {
      AND: [
        this.visibleWhere(ctx),
        q.status ? { status: q.status } : {},
        q.sellableOnline === undefined ? {} : { sellableOnline: q.sellableOnline },
        q.q
          ? {
              OR: [
                { title: { contains: q.q, mode: 'insensitive' } },
                { code: { contains: q.q, mode: 'insensitive' } },
              ],
            }
          : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.course.findMany({
        where,
        select: COURSE_SELECT,
        orderBy: { title: 'asc' },
        ...skipTake(q),
      }),
      this.prisma.course.count({ where }),
    ]);
    return paged(rows.map(view), total, q);
  }

  async get(ctx: AccessContext, id: string) {
    const c = await this.prisma.course.findFirst({
      where: { AND: [this.visibleWhere(ctx), { id }] },
      select: COURSE_SELECT,
    });
    if (!c) throw ApiError.notFound('Course not found');
    return view(c);
  }

  async create(ctx: AccessContext, dto: CreateCourseDto, requestId?: string) {
    await this.assertThumbnail(ctx, dto.thumbnailId);
    try {
      const c = await this.prisma.$transaction(async (tx) => {
        const created = await tx.course.create({
          data: {
            instituteId: ctx.instituteId,
            code: dto.code,
            title: dto.title,
            description: dto.description,
            baseFee: dto.baseFee.toFixed(2),
            durationDays: dto.durationDays,
            sellableOnline: dto.sellableOnline ?? false,
            status: dto.status ?? 'draft',
            thumbnailId: dto.thumbnailId,
          },
          select: COURSE_SELECT,
        });
        await this.audit.log(
          {
            action: 'course.created',
            entityType: 'course',
            entityId: created.id,
            instituteId: ctx.instituteId,
            actorUserId: ctx.userId,
            after: { code: created.code, title: created.title, baseFee: dto.baseFee.toFixed(2) },
            requestId,
          },
          tx,
        );
        return created;
      });
      return view(c);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('COURSE_CODE_TAKEN', `Course code ${dto.code} already exists`);
      }
      throw e;
    }
  }

  async update(ctx: AccessContext, id: string, dto: UpdateCourseDto, requestId?: string) {
    const before = await this.get(ctx, id);
    await this.assertThumbnail(ctx, dto.thumbnailId);
    await this.prisma.$transaction(async (tx) => {
      await tx.course.update({
        where: { id },
        data: {
          title: dto.title,
          description: dto.description,
          baseFee: dto.baseFee === undefined ? undefined : dto.baseFee.toFixed(2),
          durationDays: dto.durationDays,
          sellableOnline: dto.sellableOnline,
          status: dto.status,
          thumbnailId: dto.thumbnailId,
        },
      });
      await this.audit.log(
        {
          action: dto.baseFee !== undefined ? 'course.fee_changed' : 'course.updated',
          entityType: 'course',
          entityId: id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          before: {
            title: before.title,
            baseFee: before.baseFee,
            status: before.status,
            sellableOnline: before.sellableOnline,
          },
          after: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
          requestId,
        },
        tx,
      );
    });
    return this.get(ctx, id);
  }

  /** Archive + soft delete. Chalte/aane wale batch mein laga ho toh 409. */
  async remove(ctx: AccessContext, id: string, requestId?: string): Promise<void> {
    const c = await this.get(ctx, id);
    const live = await this.prisma.batchCourse.count({
      where: {
        courseId: id,
        batch: { deletedAt: null, status: { in: ['upcoming', 'running'] } },
      },
    });
    if (live > 0) {
      throw ApiError.conflict('COURSE_IN_USE', `Course is used by ${live} active batch(es)`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.course.update({
        where: { id },
        data: { status: 'archived', deletedAt: new Date() },
      });
      await this.audit.log(
        {
          action: 'course.deleted',
          entityType: 'course',
          entityId: id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          before: { code: c.code, title: c.title },
          requestId,
        },
        tx,
      );
    });
  }

  async addModule(ctx: AccessContext, id: string, dto: AddModuleDto, requestId?: string) {
    await this.get(ctx, id);
    return this.prisma.$transaction(async (tx) => {
      // Course row lock: do log ek saath chapter jodein toh position takraaye nahi
      await tx.$queryRaw`SELECT id FROM courses WHERE id = ${id}::uuid FOR UPDATE`;
      const last = await tx.courseModule.aggregate({
        where: { courseId: id },
        _max: { position: true },
      });
      const m = await tx.courseModule.create({
        data: { courseId: id, title: dto.title, position: (last._max.position ?? 0) + 1 },
        select: { id: true, title: true, position: true },
      });
      await this.audit.log(
        {
          action: 'course.module_added',
          entityType: 'course',
          entityId: id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          after: { moduleId: m.id, title: m.title, position: m.position },
          requestId,
        },
        tx,
      );
      return m;
    });
  }

  async reorderModules(ctx: AccessContext, id: string, dto: ReorderModulesDto, requestId?: string) {
    const c = await this.get(ctx, id);
    const current = c.modules.map((m) => m.id);
    const asked = dto.moduleIds;
    if (
      new Set(asked).size !== asked.length ||
      asked.length !== current.length ||
      !asked.every((m) => current.includes(m))
    ) {
      throw ApiError.unprocessable(
        'INVALID_MODULE_ORDER',
        'moduleIds must list every module of this course exactly once',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM courses WHERE id = ${id}::uuid FOR UPDATE`;
      // (course_id, position) unique hai: pehle sab ko negative, phir final position
      for (const [i, mid] of asked.entries()) {
        await tx.courseModule.update({ where: { id: mid }, data: { position: -(i + 1) } });
      }
      for (const [i, mid] of asked.entries()) {
        await tx.courseModule.update({ where: { id: mid }, data: { position: i + 1 } });
      }
      await this.audit.log(
        {
          action: 'course.modules_reordered',
          entityType: 'course',
          entityId: id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          before: { order: current },
          after: { order: asked },
          requestId,
        },
        tx,
      );
    });
    return this.get(ctx, id);
  }
}
