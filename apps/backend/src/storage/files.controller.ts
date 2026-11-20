import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AccessContext } from '../access/access-context';
import { AnyAuthenticated, CurrentUser, RequirePermissions } from '../common/decorators';
import { FilesService, type UploadedBlob } from './files.service';

/** Multer ki hard limit (env ki UPLOAD_MAX_MB se badi nahi ho sakti - max 50MB) */
const HARD_LIMIT_BYTES = 50 * 1024 * 1024;

@ApiTags('Files')
@ApiBearerAuth('access-token')
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @RequirePermissions('files.upload')
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: HARD_LIMIT_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } },
  })
  @ApiOperation({ summary: 'Upload: sirf JPG/PNG/WEBP/PDF (asli type check hota hai)' })
  async upload(
    @CurrentUser() ctx: AccessContext,
    @UploadedFile() file: UploadedBlob | undefined,
    @Req() req: Request,
  ) {
    return { data: await this.files.upload(ctx, file, req.requestId) };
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
