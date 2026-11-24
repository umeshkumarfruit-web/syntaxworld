import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { PageQueryDto } from '../common/pagination';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import { PrismaService } from '../database/prisma.service';
import { ApiError } from '../common/api-error';
import type { Prisma } from '../generated/prisma/client';
import { AssessmentsService } from './assessments.service';
import { AssignmentsService } from './assignments.service';
import { ContentService } from './content.service';
import { LecturesService } from './lectures.service';
import {
  AssessmentListQueryDto,
  AssignmentListQueryDto,
  CreateAssessmentDto,
  CreateAssignmentDto,
  CreateLectureDto,
  CreateLessonDto,
  CreateMaterialDto,
  CreateModuleDto,
  CreateQuestionDto,
  GradeAttemptDto,
  GradeSubmissionDto,
  IssueCertificateDto,
  LectureListQueryDto,
  LectureRecordingDto,
  MaterialListQueryDto,
  OrderDto,
  OutlineQueryDto,
  QuestionListQueryDto,
  ReportQueryDto,
  ReturnSubmissionDto,
  SetAssessmentQuestionsDto,
  StudentProgressQueryDto,
  UpdateAssessmentDto,
  UpdateAssignmentDto,
  UpdateCourseLmsDto,
  UpdateLectureDto,
  UpdateLessonDto,
  UpdateMaterialDto,
  UpdateModuleDto,
  UpdateQuestionDto,
} from './lms.dto';
import { ProgressService } from './progress.service';
import { QuestionsService } from './questions.service';
import { LmsReportsService } from './reports.service';

const uuid = () => new ParseUUIDPipe();
type Ctx = AccessContext;

/** Phase 8 LMS - trainer / branch admin / super admin side. Every route re-checks scope in the service. */
@ApiTags('LMS (staff)')
@ApiBearerAuth('access-token')
@Controller('lms')
export class LmsStaffController {
  constructor(
    private readonly content: ContentService,
    private readonly lectures: LecturesService,
    private readonly questions: QuestionsService,
    private readonly assessments: AssessmentsService,
    private readonly assignments: AssignmentsService,
    private readonly progress: ProgressService,
    private readonly reports: LmsReportsService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------- courses / outline ----------
  @RequirePermissions('lessons.manage')
  @Get('courses')
  @ApiOperation({ summary: 'Courses I can manage, with my batches' })
  async courses(@CurrentUser() ctx: Ctx) {
    return { data: await this.content.staffCourses(ctx) };
  }

  @RequirePermissions('lessons.manage')
  @Get('courses/:courseId/outline')
  @ApiOperation({ summary: 'Modules + lessons (incl. drafts) I can see' })
  async outline(
    @CurrentUser() ctx: Ctx,
    @Param('courseId', uuid()) id: string,
    @Query() q: OutlineQueryDto,
  ) {
    return { data: await this.content.staffOutline(ctx, id, q.batchId) };
  }

  @RequirePermissions('courses.update')
  @Patch('courses/:courseId/settings')
  @ApiOperation({ summary: 'Course level, objectives and completion rules (Super Admin)' })
  async courseSettings(
    @CurrentUser() ctx: Ctx,
    @Param('courseId', uuid()) id: string,
    @Body() dto: UpdateCourseLmsDto,
    @Req() req: Request,
  ) {
    const c = await this.prisma.course.findFirst({
      where: { id, instituteId: ctx.instituteId, deletedAt: null },
      select: { id: true, level: true, objectives: true, completionRules: true },
    });
    if (!c) throw ApiError.notFound('Course not found');
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.course.update({
        where: { id },
        data: {
          level: dto.level,
          objectives: dto.objectives,
          completionRules: dto.completionRules as Prisma.InputJsonValue | undefined,
        },
        select: { id: true, level: true, objectives: true, completionRules: true },
      });
      await this.audit.log(
        {
          action: 'lms.course.settings_updated',
          entityType: 'course',
          entityId: id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          before: c,
          after: u,
          requestId: req.requestId,
        },
        tx,
      );
      return u;
    });
    return { data: updated };
  }

  // ---------- modules ----------
  @RequirePermissions('lessons.manage')
  @Post('courses/:courseId/modules')
  async createModule(
    @CurrentUser() ctx: Ctx,
    @Param('courseId', uuid()) id: string,
    @Body() dto: CreateModuleDto,
    @Req() req: Request,
  ) {
    return { data: await this.content.createModule(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('lessons.manage')
  @Patch('modules/:id')
  async updateModule(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateModuleDto,
    @Req() req: Request,
  ) {
    return { data: await this.content.updateModule(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('lessons.manage')
  @Delete('modules/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteModule(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    await this.content.deleteModule(ctx, id, req.requestId);
  }

  // ---------- lessons ----------
  @RequirePermissions('lessons.manage')
  @Post('modules/:moduleId/lessons')
  async createLesson(
    @CurrentUser() ctx: Ctx,
    @Param('moduleId', uuid()) id: string,
    @Body() dto: CreateLessonDto,
    @Req() req: Request,
  ) {
    return { data: await this.content.createLesson(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('lessons.manage')
  @Put('modules/:moduleId/lessons/order')
  async orderLessons(
    @CurrentUser() ctx: Ctx,
    @Param('moduleId', uuid()) id: string,
    @Body() dto: OrderDto,
    @Req() req: Request,
  ) {
    return { data: await this.content.reorderLessons(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('lessons.manage')
  @Patch('lessons/:id')
  async updateLesson(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateLessonDto,
    @Req() req: Request,
  ) {
    return { data: await this.content.updateLesson(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('lessons.manage')
  @Post('lessons/:id/publish')
  async publishLesson(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.content.setLessonStatus(ctx, id, true, req.requestId) };
  }

  @RequirePermissions('lessons.manage')
  @Post('lessons/:id/unpublish')
  async unpublishLesson(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.content.setLessonStatus(ctx, id, false, req.requestId) };
  }

  @RequirePermissions('lessons.manage')
  @Delete('lessons/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteLesson(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    await this.content.deleteLesson(ctx, id, req.requestId);
  }

  @RequirePermissions('lessons.read')
  @Get('lessons/:id/media')
  @ApiOperation({
    summary: 'Signed, expiring link for the lesson video / PDF (staff or enrolled student)',
  })
  async lessonMedia(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.content.lessonMedia(ctx, id) };
  }

  // ---------- lectures (batch class + recording) ----------
  @RequirePermissions('lectures.manage')
  @Get('lectures')
  async lectureList(@CurrentUser() ctx: Ctx, @Query() q: LectureListQueryDto) {
    return { data: await this.lectures.list(ctx, q) };
  }

  @RequirePermissions('lectures.manage')
  @Post('lectures')
  async createLecture(@CurrentUser() ctx: Ctx, @Body() dto: CreateLectureDto, @Req() req: Request) {
    return { data: await this.lectures.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('lectures.manage')
  @Patch('lectures/:id')
  async updateLecture(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateLectureDto,
    @Req() req: Request,
  ) {
    return { data: await this.lectures.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('lectures.manage')
  @Delete('lectures/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteLecture(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    await this.lectures.remove(ctx, id, req.requestId);
  }

  @RequirePermissions('lectures.manage')
  @Put('lectures/:id/recording')
  async setLectureRecording(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: LectureRecordingDto,
    @Req() req: Request,
  ) {
    return { data: await this.lectures.setRecording(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('lectures.manage')
  @Delete('lectures/:id/recording')
  async removeLectureRecording(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.lectures.removeRecording(ctx, id, req.requestId) };
  }

  // ---------- materials ----------
  @RequirePermissions('materials.create')
  @Get('materials')
  async materials(@CurrentUser() ctx: Ctx, @Query() q: MaterialListQueryDto) {
    return this.content.listMaterials(ctx, q);
  }

  @RequirePermissions('materials.create')
  @Post('materials')
  async createMaterial(
    @CurrentUser() ctx: Ctx,
    @Body() dto: CreateMaterialDto,
    @Req() req: Request,
  ) {
    return { data: await this.content.createMaterial(ctx, dto, req.requestId) };
  }

  @RequirePermissions('materials.update')
  @Patch('materials/:id')
  async updateMaterial(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateMaterialDto,
    @Req() req: Request,
  ) {
    return { data: await this.content.updateMaterial(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('materials.update')
  @Post('materials/:id/publish')
  async publishMaterial(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.content.setMaterialStatus(ctx, id, true, req.requestId) };
  }

  @RequirePermissions('materials.update')
  @Post('materials/:id/unpublish')
  async unpublishMaterial(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.content.setMaterialStatus(ctx, id, false, req.requestId) };
  }

  @RequirePermissions('materials.delete')
  @Delete('materials/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteMaterial(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    await this.content.deleteMaterial(ctx, id, req.requestId);
  }

  @RequirePermissions('materials.read')
  @Get('materials/:id/media')
  async materialMedia(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.content.materialMedia(ctx, id) };
  }

  // ---------- question bank ----------
  @RequirePermissions('questions.manage')
  @Get('questions')
  async listQuestions(@CurrentUser() ctx: Ctx, @Query() q: QuestionListQueryDto) {
    return this.questions.list(ctx, q);
  }

  @RequirePermissions('questions.manage')
  @Get('courses/:courseId/topics')
  async topics(@CurrentUser() ctx: Ctx, @Param('courseId', uuid()) id: string) {
    return { data: await this.questions.topics(ctx, id) };
  }

  @RequirePermissions('questions.manage')
  @Post('questions')
  async createQuestion(
    @CurrentUser() ctx: Ctx,
    @Body() dto: CreateQuestionDto,
    @Req() req: Request,
  ) {
    return { data: await this.questions.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('questions.manage')
  @Get('questions/:id')
  async question(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.questions.get(ctx, id) };
  }

  @RequirePermissions('questions.manage')
  @Patch('questions/:id')
  async updateQuestion(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateQuestionDto,
    @Req() req: Request,
  ) {
    return { data: await this.questions.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('questions.manage')
  @Post('questions/:id/archive')
  async archiveQuestion(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.questions.setArchived(ctx, id, true, req.requestId) };
  }

  @RequirePermissions('questions.manage')
  @Post('questions/:id/restore')
  async restoreQuestion(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.questions.setArchived(ctx, id, false, req.requestId) };
  }

  // ---------- tests & quizzes ----------
  @RequirePermissions('assessments.update')
  @Get('assessments')
  async listAssessments(@CurrentUser() ctx: Ctx, @Query() q: AssessmentListQueryDto) {
    return this.assessments.list(ctx, q);
  }

  @RequirePermissions('assessments.create')
  @Post('assessments')
  async createAssessment(
    @CurrentUser() ctx: Ctx,
    @Body() dto: CreateAssessmentDto,
    @Req() req: Request,
  ) {
    return { data: await this.assessments.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('assessments.update')
  @Get('assessments/:id')
  @ApiOperation({ summary: 'Staff view incl. answer key' })
  async assessment(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.assessments.get(ctx, id) };
  }

  @RequirePermissions('assessments.update')
  @Patch('assessments/:id')
  async updateAssessment(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateAssessmentDto,
    @Req() req: Request,
  ) {
    return { data: await this.assessments.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('assessments.update')
  @Put('assessments/:id/questions')
  async setQuestions(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: SetAssessmentQuestionsDto,
    @Req() req: Request,
  ) {
    return { data: await this.assessments.setQuestions(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('assessments.publish')
  @Post('assessments/:id/publish')
  async publishAssessment(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.assessments.publish(ctx, id, req.requestId) };
  }

  @RequirePermissions('assessments.publish')
  @Post('assessments/:id/close')
  async closeAssessment(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.assessments.setStatus(ctx, id, 'closed', req.requestId) };
  }

  @RequirePermissions('assessments.update')
  @Post('assessments/:id/archive')
  async archiveAssessment(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.assessments.setStatus(ctx, id, 'archived', req.requestId) };
  }

  @RequirePermissions('assessments.results.read')
  @Get('assessments/:id/attempts')
  async attempts(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Query() q: PageQueryDto,
  ) {
    return this.assessments.attempts(ctx, id, q);
  }

  @RequirePermissions('assessments.results.read')
  @Get('attempts/:id')
  async attempt(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.assessments.attemptForReview(ctx, id) };
  }

  @RequirePermissions('assessments.update')
  @Post('attempts/:id/grade')
  @ApiOperation({ summary: 'Manual marks + feedback for short / long answers' })
  async gradeAttempt(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: GradeAttemptDto,
    @Req() req: Request,
  ) {
    return { data: await this.assessments.grade(ctx, id, dto, req.requestId) };
  }

  // ---------- assignments ----------
  @RequirePermissions('assignments.create')
  @Get('assignments')
  async listAssignments(@CurrentUser() ctx: Ctx, @Query() q: AssignmentListQueryDto) {
    return this.assignments.list(ctx, q);
  }

  @RequirePermissions('assignments.create')
  @Post('assignments')
  async createAssignment(
    @CurrentUser() ctx: Ctx,
    @Body() dto: CreateAssignmentDto,
    @Req() req: Request,
  ) {
    return { data: await this.assignments.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('assignments.create')
  @Get('assignments/:id')
  async assignment(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.assignments.get(ctx, id) };
  }

  @RequirePermissions('assignments.create')
  @Patch('assignments/:id')
  async updateAssignment(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateAssignmentDto,
    @Req() req: Request,
  ) {
    return { data: await this.assignments.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('assignments.create')
  @Post('assignments/:id/publish')
  async publishAssignment(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.assignments.publish(ctx, id, req.requestId) };
  }

  @RequirePermissions('assignments.create')
  @Delete('assignments/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteAssignment(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    await this.assignments.remove(ctx, id, req.requestId);
  }

  @RequirePermissions('assignments.grade')
  @Get('assignments/:id/submissions')
  async submissions(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Query() q: PageQueryDto,
  ) {
    return this.assignments.submissions(ctx, id, q);
  }

  @RequirePermissions('assignments.read')
  @Get('assignments/:id/attachments/:fileId/url')
  async attachmentUrl(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Param('fileId', uuid()) fileId: string,
  ) {
    return { data: await this.assignments.fileUrl(ctx, 'attachment', id, fileId) };
  }

  @RequirePermissions('assignments.grade')
  @Get('submissions/:id')
  async submission(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.assignments.submission(ctx, id) };
  }

  @RequirePermissions('assignments.read')
  @Get('submissions/:id/files/:fileId/url')
  async submissionFileUrl(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Param('fileId', uuid()) fileId: string,
  ) {
    return { data: await this.assignments.fileUrl(ctx, 'submission', id, fileId) };
  }

  @RequirePermissions('assignments.grade')
  @Post('submissions/:id/review')
  async review(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string, @Req() req: Request) {
    return { data: await this.assignments.markUnderReview(ctx, id, req.requestId) };
  }

  @RequirePermissions('assignments.grade')
  @Post('submissions/:id/grade')
  async gradeSubmission(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: GradeSubmissionDto,
    @Req() req: Request,
  ) {
    return { data: await this.assignments.grade(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('assignments.grade')
  @Post('submissions/:id/return')
  async returnSubmission(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: ReturnSubmissionDto,
    @Req() req: Request,
  ) {
    return { data: await this.assignments.returnForCorrection(ctx, id, dto, req.requestId) };
  }

  // ---------- progress, certificates, reports ----------
  @RequirePermissions('lessons.manage')
  @Get('progress/students')
  @ApiOperation({ summary: 'Per-student progress for a course in my batches' })
  async studentsProgress(@CurrentUser() ctx: Ctx, @Query() q: StudentProgressQueryDto) {
    return this.progress.studentsProgress(ctx, q);
  }

  @RequirePermissions('certificates.issue')
  @Post('certificates')
  async issue(@CurrentUser() ctx: Ctx, @Body() dto: IssueCertificateDto) {
    return { data: await this.progress.adminIssue(ctx, dto.completionId) };
  }

  @RequirePermissions('certificates.read')
  @Get('certificates/:id')
  async certificate(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.progress.certificate(ctx, id) };
  }

  @RequirePermissions('certificates.read')
  @Get('certificates/:id/pdf')
  async certificatePdf(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { pdf, fileName } = await this.progress.certificatePdf(ctx, id);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="${fileName}"`,
      length: pdf.length,
    });
  }

  @RequirePermissions('lms.reports.read')
  @Get('reports/summary')
  async reportSummary(@CurrentUser() ctx: Ctx, @Query() q: ReportQueryDto) {
    return { data: await this.reports.summary(ctx, q) };
  }

  @RequirePermissions('lms.reports.read')
  @Get('reports/courses')
  async reportCourses(@CurrentUser() ctx: Ctx, @Query() q: ReportQueryDto) {
    return { data: await this.reports.courses(ctx, q) };
  }
}
