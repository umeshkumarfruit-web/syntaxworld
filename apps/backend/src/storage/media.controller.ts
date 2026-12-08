import { Controller, Get, Headers, HttpStatus, Param, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../common/decorators';
import { FilesService } from './files.service';

/**
 * Phase 8: signed, expiring media links (video player / PDF viewer cannot send auth headers easily).
 * The token itself is the authorisation: it is only issued after the LMS service checked access.
 * Supports HTTP Range so videos can seek without loading the whole file in memory.
 */
@ApiTags('Files')
@Controller('media')
export class MediaController {
  constructor(private readonly files: FilesService) {}

  @Public()
  @SkipThrottle()
  @Get(':token')
  @ApiOperation({ summary: 'Stream a file via a signed, expiring link (supports Range)' })
  async stream(
    @Param('token') token: string,
    @Headers('range') range: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const f = await this.files.openSigned(token);
    if (f.redirectUrl) {
      res.setHeader('Cache-Control', 'private, no-store');
      res.redirect(HttpStatus.FOUND, f.redirectUrl);
      return;
    }
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${f.originalName}"`);
    const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
    if (m && (m[1] || m[2])) {
      let start = m[1] ? Number(m[1]) : f.size - Number(m[2]);
      let end = m[1] && m[2] ? Number(m[2]) : f.size - 1;
      start = Math.max(0, start);
      end = Math.min(end, f.size - 1);
      if (start > end || start >= f.size) {
        res.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE);
        res.setHeader('Content-Range', `bytes */${f.size}`);
        res.end();
        return;
      }
      res.status(HttpStatus.PARTIAL_CONTENT);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${f.size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      f.stream(start, end).pipe(res);
      return;
    }
    res.setHeader('Content-Length', String(f.size));
    f.stream().pipe(res);
  }
}
