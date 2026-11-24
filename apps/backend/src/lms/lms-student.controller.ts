import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators';
import { AssessmentsService } from './assessments.service';
import { AssignmentsService } from './assignments.service';
import { ContentService } from './content.service';
import { LecturesService } from './lectures.service';
import {
  LessonProgressDto,
  MaterialListQueryDto,
  SaveAnswerDto,
  StudentAssessmentQueryDto,
  StudentAssignmentQueryDto,
  SubmitAssignmentDto,
} from './lms.dto';
import { ProgressService } from './progress.service';

const uuid = () => new ParseUUIDPipe();
type Ctx = AccessContext;

/** Phase 8 LMS - student side. Identity always from the token; enrollment re-checked on every call. */
@ApiTags('LMS (student)')
@ApiBearerAuth('access-token')
@Controller('lms/student')
export class LmsStudentController {
  constructor(
    private readonly content: ContentService,
    private readonly assessments: AssessmentsService,
    private readonly assignments: AssignmentsService,
    private readonly progress: ProgressService,
    private readonly lectures: LecturesService,
  ) {}

  @RequirePermissions('lectures.read')
  @Get('lectures')
  async lectureList(@CurrentUser() ctx: Ctx) {
    return { data: await this.lectures.studentList(ctx) };
  }

  @RequirePermissions('lessons.read')
  @Get('dashboard')
  @ApiOperation({ summary: 'My learning dashboard' })
  async dashboard(@CurrentUser() ctx: Ctx) {
    return { data: await this.progress.dashboard(ctx) };
  }

  @RequirePermissions('lessons.read')
  @Get('courses')
  async courses(@CurrentUser() ctx: Ctx) {
    return { data: await this.content.studentCourses(ctx) };
  }

  @RequirePermissions('lessons.read')
  @Get('courses/:courseId')
  async course(@CurrentUser() ctx: Ctx, @Param('courseId', uuid()) id: string) {
    return { data: await this.content.studentCourse(ctx, id) };
  }

  @RequirePermissions('lessons.read')
  @Get('courses/:courseId/completion')
  @ApiOperation({ summary: 'Completion requirements; records completion when all are met' })
  async completion(@CurrentUser() ctx: Ctx, @Param('courseId', uuid()) id: string) {
    return { data: await this.progress.evaluate(ctx, id) };
  }

  @RequirePermissions('certificates.read')
  @Post('courses/:courseId/certificate')
  @ApiOperation({ summary: 'Get my certificate (only after backend-verified completion)' })
  async certificate(@CurrentUser() ctx: Ctx, @Param('courseId', uuid()) id: string) {
    return { data: await this.progress.studentCertificate(ctx, id) };
  }

  @RequirePermissions('certificates.read')
  @Get('certificates')
  async certificates(@CurrentUser() ctx: Ctx) {
    return { data: await this.progress.myCertificates(ctx) };
  }

  @RequirePermissions('lessons.read')
  @Get('lessons/:id')
  async lesson(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.content.studentLesson(ctx, id) };
  }

  @RequirePermissions('lessons.read')
  @Put('lessons/:id/progress')
  async lessonProgress(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: LessonProgressDto,
  ) {
    return { data: await this.content.saveLessonProgress(ctx, id, dto) };
  }

  @RequirePermissions('materials.read')
  @Get('materials')
  async materials(@CurrentUser() ctx: Ctx, @Query() q: MaterialListQueryDto) {
    return this.content.studentMaterials(ctx, q);
  }

  @RequirePermissions('materials.read')
  @Post('materials/:id/viewed')
  async viewed(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.content.markMaterialViewed(ctx, id) };
  }

  // ---------- tests & quizzes ----------
  @RequirePermissions('assessments.read')
  @Get('assessments')
  async assessmentsList(@CurrentUser() ctx: Ctx, @Query() q: StudentAssessmentQueryDto) {
    return this.assessments.studentList(ctx, q);
  }

  @RequirePermissions('assessments.read')
  @Get('assessments/:id')
  async assessment(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.assessments.studentDetail(ctx, id) };
  }

  @RequirePermissions('assessments.read')
  @Post('assessments/:id/start')
  @ApiOperation({ summary: 'Start or resume an attempt (server sets the deadline)' })
  async start(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string, @Req() req: Request) {
    return { data: await this.assessments.start(ctx, id, req.requestId) };
  }

  @RequirePermissions('assessments.read')
  @Get('attempts/:id')
  async attempt(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.assessments.studentAttempt(ctx, id) };
  }

  @RequirePermissions('assessments.read')
  @Put('attempts/:id/answers')
  async answer(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: SaveAnswerDto,
  ) {
    return { data: await this.assessments.saveAnswer(ctx, id, dto) };
  }

  @RequirePermissions('assessments.read')
  @Post('attempts/:id/submit')
  @ApiOperation({ summary: 'Submit (idempotent - a second call returns the same result)' })
  async submit(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string, @Req() req: Request) {
    return { data: await this.assessments.submit(ctx, id, req.requestId) };
  }

  @RequirePermissions('assessments.read')
  @Get('attempts/:id/result')
  async result(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.assessments.studentResult(ctx, id) };
  }

  // ---------- assignments ----------
  @RequirePermissions('assignments.read')
  @Get('assignments')
  async assignmentsList(@CurrentUser() ctx: Ctx, @Query() q: StudentAssignmentQueryDto) {
    return this.assignments.studentList(ctx, q);
  }

  @RequirePermissions('assignments.read')
  @Get('assignments/:id')
  async assignment(@CurrentUser() ctx: Ctx, @Param('id', uuid()) id: string) {
    return { data: await this.assignments.studentDetail(ctx, id) };
  }

  @RequirePermissions('assignments.read', 'files.upload')
  @Post('assignments/:id/submit')
  async submitAssignment(
    @CurrentUser() ctx: Ctx,
    @Param('id', uuid()) id: string,
    @Body() dto: SubmitAssignmentDto,
    @Req() req: Request,
  ) {
    return { data: await this.assignments.submit(ctx, id, dto, req.requestId) };
  }
}

/** Public certificate verification (rate limited, minimal data) */
@ApiTags('LMS (public)')
@Controller('lms/certificates/verify')
export class CertificateVerifyController {
  constructor(private readonly progress: ProgressService) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get(':code')
  async verify(@Param('code') code: string) {
    return { data: await this.progress.verify(code.toUpperCase()) };
  }
}
