import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AccessContext } from '../access/access-context';
import { AnyAuthenticated, CurrentUser, RequirePermissions } from '../common/decorators';
import { FilesService, type UploadedBlob } from './files.service';
import { DirectUploadCompleteDto, DirectUploadStartDto } from './files.dto';
import { UploadGuard } from './upload-guard';

/** Multer hard cap (video max). Per-type limits (UPLOAD_MAX_MB / VIDEO_UPLOAD_MAX_MB) are enforced in FilesService. */
const HARD_LIMIT_BYTES = 200 * 1024 * 1024;

@ApiTags('Files')
@ApiBearerAuth('access-token')
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @RequirePermissions('files.upload')
  @Post()
  @UseGuards(UploadGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: HARD_LIMIT_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } },
  })
  @ApiOperation({ summary: 'Upload: JPG/PNG/WEBP/PDF/MP4/DOCX/PPTX/XLSX (real type is checked)' })
  async upload(
    @CurrentUser() ctx: AccessContext,
    @UploadedFile() file: UploadedBlob | undefined,
    @Req() req: Request,
  ) {
    return { data: await this.files.upload(ctx, file, req.requestId) };
  }

  @RequirePermissions('files.upload')
  @Post('direct')
  @ApiOperation({
    summary:
      'Big file (over 4 MB): get a presigned URL, PUT the bytes there, then call /files/direct/complete',
  })
  async directStart(@CurrentUser() ctx: AccessContext, @Body() dto: DirectUploadStartDto) {
    return { data: await this.files.directStart(ctx, dto) };
  }

  @RequirePermissions('files.upload')
  @Post('direct/complete')
  @ApiOperation({ summary: 'Register a direct upload after checking its real type' })
  async directComplete(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: DirectUploadCompleteDto,
    @Req() req: Request,
  ) {
    return { data: await this.files.directComplete(ctx, dto, req.requestId) };
  }

  @AnyAuthenticated()
  @Get(':id')
  @ApiOperation({ summary: 'File ki details (uploader ya admin)' })
  async meta(@CurrentUser() ctx: AccessContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return { data: await this.files.meta(ctx, id) };
  }

  @AnyAuthenticated()
  @Get(':id/content')
  @ApiOperation({ summary: 'File download (attachment ke roop mein, kabhi inline HTML nahi)' })
  async content(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const f = await this.files.content(ctx, id);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(f.data, {
      type: f.mimeType,
      disposition: `attachment; filename="${f.fileName}"`,
      length: f.data.length,
    });
  }
}
