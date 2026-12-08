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
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { AnyAuthenticated, CurrentUser, RequirePermissions } from '../common/decorators';
import {
  AddDocumentDto,
  AddMyDocumentDto,
  CreateStudentDto,
  GuardianDto,
  PurgeStudentDto,
  StudentListQueryDto,
  UpdateMyProfileDto,
  UpdateStudentDto,
  VerifyDocumentDto,
} from './students.dto';
import { StudentPurgeService } from './student-purge.service';
import { StudentsService } from './students.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Students')
@ApiBearerAuth('access-token')
@Controller('students')
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly purger: StudentPurgeService,
  ) {}

  @RequirePermissions('students.read')
  @Get()
  @ApiOperation({ summary: 'Students. SA: sab, BA: apni branch, Trainer: sirf apne batches ke' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: StudentListQueryDto) {
    return this.students.list(ctx, q);
  }

  @RequirePermissions('students.create')
  @Post()
  @ApiOperation({
    summary:
      'Admission. Student ID (STU-BR01-2026-00042) banti hai; naye account ka password ek baar',
  })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateStudentDto,
    @Req() req: Request,
  ) {
    return { data: await this.students.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('students.read')
  @Get(':id')
  @ApiOperation({ summary: 'Ek student. Trainer ko limited fields (phone/address nahi)' })
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.students.get(ctx, id) };
  }

  @RequirePermissions('students.update')
  @Patch(':id')
  @ApiOperation({ summary: 'Profile edit / branch transfer (audit before/after)' })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateStudentDto,
    @Req() req: Request,
  ) {
    return { data: await this.students.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('students.delete')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Soft delete (SA). Pending dues ho toh 409. Payments kabhi delete nahi',
  })
  async remove(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.students.remove(ctx, id, req.requestId);
  }

  @RequirePermissions('students.purge')
  @Post(':id/purge')
  @ApiOperation({
    summary:
      'Permanent delete (SA: koi bhi, BA: apni branch). Payment history ho toh personal data mitta hai, payments bache rehte hain',
  })
  async purge(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: PurgeStudentDto,
    @Req() req: Request,
  ) {
    return { data: await this.purger.purge(ctx, id, dto.confirmCode, req.requestId) };
  }

  @RequirePermissions('students.update')
  @Post(':id/guardians')
  @ApiOperation({ summary: 'Parent / guardian jodna' })
  async addGuardian(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: GuardianDto,
    @Req() req: Request,
  ) {
    return { data: await this.students.addGuardian(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('students.documents')
  @Post(':id/documents')
  @ApiOperation({ summary: 'Document jodna (pehle POST /files)' })
  async addDocument(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: AddDocumentDto,
    @Req() req: Request,
  ) {
    return { data: await this.students.addDocument(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('students.documents')
  @Patch(':id/documents/:docId')
  @ApiOperation({ summary: 'Document verify / reject (reject par note zaroori). Audit hota hai' })
  async verifyDocument(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Param('docId', uuid()) docId: string,
    @Body() dto: VerifyDocumentDto,
    @Req() req: Request,
  ) {
    return { data: await this.students.verifyDocument(ctx, id, docId, dto, req.requestId) };
  }

  @RequirePermissions('students.documents')
  @Delete(':id/documents/:docId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Galat upload hatana (file audit ke liye rehti hai)' })
  async removeDocument(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Param('docId', uuid()) docId: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.students.removeDocument(ctx, id, docId, req.requestId);
  }

  @RequirePermissions('students.update')
  @Post(':id/password-reset')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Office se password reset: naya temporary password ek baar dikhta hai, saare sessions band',
  })
  async resetPassword(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.students.resetPassword(ctx, id, req.requestId) };
  }
}

@ApiTags('Students')
@ApiBearerAuth('access-token')
@Controller('me/profile')
export class MyProfileController {
  constructor(private readonly students: StudentsService) {}

  @AnyAuthenticated()
  @Get()
  @ApiOperation({ summary: 'Student: apni profile' })
  async get(@CurrentUser() ctx: AccessContext) {
    return { data: await this.students.myProfile(ctx) };
  }

  @AnyAuthenticated()
  @Patch()
  @ApiOperation({ summary: 'Student: sirf photo aur address' })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: UpdateMyProfileDto,
    @Req() req: Request,
  ) {
    return { data: await this.students.updateMyProfile(ctx, dto, req.requestId) };
  }

  @AnyAuthenticated()
  @Get('documents')
  @ApiOperation({ summary: 'Student: apne documents + verification status' })
  async documents(@CurrentUser() ctx: AccessContext) {
    return { data: await this.students.myDocuments(ctx) };
  }

  @AnyAuthenticated()
  @Throttle({ default: { limit: 20, ttl: 600_000 } })
  @Post('documents')
  @ApiOperation({
    summary: 'Student: document upload (pehle POST /files). Office verify karta hai',
  })
  async addDocument(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: AddMyDocumentDto,
    @Req() req: Request,
  ) {
    return { data: await this.students.addMyDocument(ctx, dto, req.requestId) };
  }

  @AnyAuthenticated()
  @Delete('documents/:docId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Student: apna pending / rejected document hatana (verified nahi)' })
  async removeDocument(
    @CurrentUser() ctx: AccessContext,
    @Param('docId', uuid()) docId: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.students.removeMyDocument(ctx, docId, req.requestId);
  }
}
