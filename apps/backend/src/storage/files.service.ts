import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import type { Env } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { detectFileType, isVideo, safeFileName } from './file-type';
import { STORAGE_DRIVER, type StorageDriver } from './storage.driver';

/** Multer memory-storage file (sirf jo fields hum use karte hain) */
export interface UploadedBlob {
  originalname: string;
  size: number;
  buffer: Buffer;
}

const FILE_SELECT = {
  id: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  sha256: true,
  scanStatus: true,
  uploadedById: true,
  createdAt: true,
} as const;

@Injectable()
export class FilesService {
  private readonly maxBytes: number;
  private readonly maxVideoBytes: number;
  private readonly mediaSecret: string;
  readonly mediaTtlSec: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
    config: ConfigService<Env, true>,
  ) {
    this.maxBytes = config.get('UPLOAD_MAX_MB', { infer: true }) * 1024 * 1024;
    this.maxVideoBytes = config.get('VIDEO_UPLOAD_MAX_MB', { infer: true }) * 1024 * 1024;
    this.mediaTtlSec = config.get('MEDIA_URL_TTL_SEC', { infer: true });
    // Derived key (never the raw JWT secret) - signed media URLs only
    this.mediaSecret = createHmac('sha256', config.get('JWT_ACCESS_SECRET', { infer: true }))
      .update('sw-media-url-v1')
      .digest('hex');
  }

  private view(f: {
    id: string;
    originalName: string;
    mimeType: string;
    sizeBytes: bigint;
    sha256: string;
    scanStatus: string;
    uploadedById: string;
    createdAt: Date;
  }) {
    return { ...f, sizeBytes: Number(f.sizeBytes) };
  }

  async upload(ctx: AccessContext, file: UploadedBlob | undefined, requestId?: string) {
    if (!file || !file.buffer?.length) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'A file is required');
    }
    const type = detectFileType(file.buffer);
    if (!type) {
      throw ApiError.unprocessable(
        'FILE_TYPE_NOT_ALLOWED',
        'Only JPG, PNG, WEBP, PDF, MP4, DOCX, PPTX and XLSX files are allowed',
      );
    }
    if (file.size > (isVideo(type.mime) ? this.maxVideoBytes : this.maxBytes)) {
      throw new ApiError(HttpStatus.PAYLOAD_TOO_LARGE, 'FILE_TOO_LARGE', 'File is too large');
    }
    const now = new Date();
    const key = `${ctx.instituteId}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${type.ext}`;
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');

    // Pehle disk par, phir DB row. DB fail ho toh disk par ek orphan file bachegi (safe; data loss nahi).
    await this.storage.put(key, file.buffer);
    const row = await this.prisma.$transaction(async (tx) => {
      const f = await tx.file.create({
        data: {
          instituteId: ctx.instituteId,
          storageDriver: this.storage.name,
          storageKey: key,
          originalName: safeFileName(file.originalname, type.ext),
          mimeType: type.mime,
          sizeBytes: BigInt(file.buffer.length),
          sha256,
          // "clean" = file type magic-bytes se verify hua. Yeh antivirus scan NAHI hai (docs).
          scanStatus: 'clean',
          uploadedById: ctx.userId,
        },
        select: FILE_SELECT,
      });
      await this.audit.log(
        {
          action: 'file.uploaded',
          entityType: 'file',
          entityId: f.id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          after: { mimeType: f.mimeType, sizeBytes: file.buffer.length, sha256 },
          requestId,
        },
        tx,
      );
      return f;
    });
    return this.view(row);
  }

  /**
   * Foundation rule: apne institute ki file, aur (uploader khud | staff jiske paas files.manage...).
   * Abhi: uploader ya Super Admin/Branch Admin. Students ko materials/receipts ka access
   * baad mein unke modules denge (enrollment / fee account check ke saath).
   */
  private async findReadable(ctx: AccessContext, id: string) {
    const f = await this.prisma.file.findFirst({
      where: { id, instituteId: ctx.instituteId, deletedAt: null },
      select: { ...FILE_SELECT, storageKey: true, _count: { select: { branchLogos: true } } },
    });
    const isAdmin = ctx.roles.some((r) => r.key === 'super_admin' || r.key === 'branch_admin');
    // Branch logo apne institute mein sab dekh sakte hain (panel / app branding)
    const isLogo = (f?._count.branchLogos ?? 0) > 0;
    if (!f || (f.uploadedById !== ctx.userId && !isAdmin && !isLogo)) {
      throw ApiError.notFound('File not found');
    }
    return f;
  }

  async meta(ctx: AccessContext, id: string) {
    const { storageKey: _key, _count: _c, ...f } = await this.findReadable(ctx, id);
    return this.view(f);
  }

  async content(ctx: AccessContext, id: string) {
    const f = await this.findReadable(ctx, id);
    const data = await this.storage.get(f.storageKey);
    return { data, mimeType: f.mimeType, fileName: f.originalName };
  }

  /**
   * Phase 8: expiring signed URL for a file the caller is ALREADY authorised for
   * (LMS services check enrollment / assignment first). Token = fileId.exp.hmac - no credentials.
   */
  signMediaUrl(fileId: string, ttlSec = this.mediaTtlSec) {
    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    const sig = createHmac('sha256', this.mediaSecret)
      .update(`${fileId}.${exp}`)
      .digest('base64url');
    return {
      url: `/api/v1/media/${fileId}.${exp}.${sig}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  /** Verify token; returns the file (stream metadata) or throws 404 (no detail leak) */
  async openSigned(token: string) {
    const m = /^([0-9a-f-]{36})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(token);
    if (!m) throw ApiError.notFound('Link is invalid or has expired');
    const [, fileId, expStr, sig] = m;
    const expected = createHmac('sha256', this.mediaSecret).update(`${fileId}.${expStr}`).digest();
    const given = Buffer.from(sig, 'base64url');
    if (
      given.length !== expected.length ||
      !timingSafeEqual(given, expected) ||
      Number(expStr) * 1000 < Date.now()
    ) {
      throw ApiError.notFound('Link is invalid or has expired');
    }
    const f = await this.prisma.file.findFirst({
      where: { id: fileId, deletedAt: null },
      select: { storageKey: true, mimeType: true, originalName: true },
    });
    if (!f) throw ApiError.notFound('Link is invalid or has expired');
    const size = await this.storage.size(f.storageKey);
    return {
      ...f,
      size,
      stream: (start?: number, end?: number) => this.storage.stream(f.storageKey, start, end),
    };
  }

  /** A file the caller uploaded (used when attaching files to lessons / submissions) */
  async assertOwnUpload(ctx: AccessContext, fileId: string, allowAdmin = true) {
    const f = await this.prisma.file.findFirst({
      where: { id: fileId, instituteId: ctx.instituteId, deletedAt: null },
      select: { id: true, mimeType: true, uploadedById: true, sizeBytes: true },
    });
    const isAdmin =
      allowAdmin && ctx.roles.some((r) => r.key === 'super_admin' || r.key === 'branch_admin');
    if (!f || (f.uploadedById !== ctx.userId && !isAdmin))
      throw ApiError.notFound('File not found');
    return f;
  }
}
