import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { ApiError } from '../common/api-error';
import type { Env } from '../config/env';

/** Multipart ka extra hissa (boundary, headers) - file ke size ke upar */
const MULTIPART_OVERHEAD = 256 * 1024;

/**
 * Multer poori file MEMORY mein rakhta hai. Yeh guard multer se PEHLE chalta hai:
 * - Content-Length zaroori (chunked upload size chhupa ke memory nahi bhar sakta)
 * - size VIDEO_UPLOAD_MAX_MB se zyada -> turant 413 (body padhi hi nahi jaati)
 * - is server par ek saath chal rahe uploads ka kul size UPLOAD_INFLIGHT_MAX_MB tak; zyada -> 503
 */
@Injectable()
export class UploadGuard implements CanActivate {
  private readonly maxBytes: number;
  private readonly budget: number;
  private inFlight = 0;

  constructor(config: ConfigService<Env, true>) {
    this.maxBytes =
      Math.max(
        config.get('VIDEO_UPLOAD_MAX_MB', { infer: true }),
        config.get('UPLOAD_MAX_MB', { infer: true }),
      ) *
        1024 *
        1024 +
      MULTIPART_OVERHEAD;
    this.budget = config.get('UPLOAD_INFLIGHT_MAX_MB', { infer: true }) * 1024 * 1024;
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const raw = req.header('content-length');
    const size = raw && /^\d{1,12}$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isFinite(size)) {
      throw new ApiError(HttpStatus.LENGTH_REQUIRED, 'LENGTH_REQUIRED', 'File size is required');
    }
    if (size > this.maxBytes) {
      throw new ApiError(HttpStatus.PAYLOAD_TOO_LARGE, 'FILE_TOO_LARGE', 'File is too large');
    }
    if (this.inFlight + size > this.budget) {
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'SERVER_BUSY',
        'Too many uploads right now. Please try again in a minute.',
      );
    }
    this.inFlight += size;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.inFlight -= size;
    };
    res.once('finish', release);
    res.once('close', release);
    return true;
  }
}
