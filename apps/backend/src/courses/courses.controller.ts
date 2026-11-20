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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import {
  AddModuleDto,
  CourseListQueryDto,
  CreateCourseDto,
  ReorderModulesDto,
  UpdateCourseDto,
} from './courses.dto';
import { CoursesService } from './courses.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Courses')
@ApiBearerAuth('access-token')
@Controller('courses')
export class CoursesController {
  constructor(private readonly courses: CoursesService) {}

  @RequirePermissions('courses.read')
  @Get()
  @ApiOperation({ summary: 'Course catalog. SA ke alawa sabko sirf published' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: CourseListQueryDto) {
    return this.courses.list(ctx, q);
  }

  @RequirePermissions('courses.create')
  @Post()
  @ApiOperation({ summary: 'Naya course (SA)' })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateCourseDto,
    @Req() req: Request,
  ) {
    return { data: await this.courses.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('courses.read')
  @Get(':id')
  @ApiOperation({ summary: 'Course + modules (chapters)' })
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.courses.get(ctx, id) };
  }

  @RequirePermissions('courses.update')
  @Patch(':id')
  @ApiOperation({ summary: 'Course edit (SA). Fee change audit mein' })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateCourseDto,
    @Req() req: Request,
  ) {
    return { data: await this.courses.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('courses.delete')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Archive (SA). Active batch mein laga ho toh 409' })
  async remove(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.courses.remove(ctx, id, req.requestId);
  }

  @RequirePermissions('courses.update')
  @Post(':id/modules')
  @ApiOperation({ summary: 'Chapter jodna (aakhir mein)' })
  async addModule(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: AddModuleDto,
    @Req() req: Request,
  ) {
    return { data: await this.courses.addModule(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('courses.update')
  @Put(':id/modules/order')
  @ApiOperation({ summary: 'Chapters ka order (saare ids, naye order mein)' })
  async reorder(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: ReorderModulesDto,
    @Req() req: Request,
  ) {
    return { data: await this.courses.reorderModules(ctx, id, dto, req.requestId) };
  }
}
