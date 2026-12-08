import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import type { Env } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { BlobClient } from './blob.client';
import { detectFileType, isVideo, safeFileName, type DetectedType } from './file-type';
import { STORAGE_DRIVER, type StorageDriver } from './storage.driver';
import { VirusScanner } from './virus-scanner';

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
  private readonly logger = new Logger('Files');
  private readonly maxBytes: number;
  private readonly maxVideoBytes: number;
  private readonly mediaSecret: string;
  private readonly studentQuotaBytes: number;
  private readonly dailyLimitStudent: number;
  private readonly dailyLimitStaff: number;
  readonly mediaTtlSec: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
    config: ConfigService<Env, true>,
    readonly blob: BlobClient,
    private readonly scanner: VirusScanner,
  ) {
    this.maxBytes = config.get('UPLOAD_MAX_MB', { infer: true }) * 1024 * 1024;
    this.maxVideoBytes = config.get('VIDEO_UPLOAD_MAX_MB', { infer: true }) * 1024 * 1024;
    this.mediaTtlSec = config.get('MEDIA_URL_TTL_SEC', { infer: true });
    this.studentQuotaBytes = config.get('UPLOAD_QUOTA_STUDENT_MB', { infer: true }) * 1024 * 1024;
    this.dailyLimitStudent = config.get('UPLOAD_DAILY_LIMIT_STUDENT', { infer: true });
    this.dailyLimitStaff = config.get('UPLOAD_DAILY_LIMIT_STAFF', { infer: true });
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

  /**
   * Storage bharne wale spam se bachav: har user 24 ghante mein limited uploads, aur student
   * (sirf student role) ki kul jagah UPLOAD_QUOTA_STUDENT_MB tak.
   */
  private async assertQuota(ctx: AccessContext, incomingBytes: number) {
    const studentOnly = ctx.roles.length > 0 && ctx.roles.every((r) => r.key === 'student');
    const since = new Date(Date.now() - 24 * 3_600_000);
    const today = await this.prisma.file.count({
      where: { instituteId: ctx.instituteId, uploadedById: ctx.userId, createdAt: { gte: since } },
    });
    if (today >= (studentOnly ? this.dailyLimitStudent : this.dailyLimitStaff)) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'UPLOAD_LIMIT_REACHED',
        'You have uploaded too many files today. Please try again tomorrow.',
      );
    }
    if (!studentOnly) return;
    const used = await this.prisma.file.aggregate({
      where: { instituteId: ctx.instituteId, uploadedById: ctx.userId, deletedAt: null },
      _sum: { sizeBytes: true },
    });
    if (Number(used._sum.sizeBytes ?? 0n) + incomingBytes > this.studentQuotaBytes) {
      throw new ApiError(
        HttpStatus.PAYLOAD_TOO_LARGE,
        'STORAGE_QUOTA_EXCEEDED',
        'Your file storage is full. Remove an old file and try again.',
      );
    }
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
    await this.assertQuota(ctx, file.buffer.length);
    if (!isVideo(type.mime)) await this.scanner.assertClean(file.buffer);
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
   * After content is deleted: if nothing live points at these files any more, mark them deleted
   * and remove the bytes (Blob / DB storage costs money). Best-effort: never fails the delete.
   */
  async releaseIfUnused(ids: (string | null | undefined)[]): Promise<void> {
    for (const id of new Set(ids.filter((x): x is string => !!x))) {
      try {
        const f = await this.prisma.file.findFirst({
          where: { id, deletedAt: null },
          select: {
            storageKey: true,
            storageDriver: true,
            _count: {
              select: {
                studentPhotos: true,
                branchLogos: true,
                staffPhotos: true,
                studentDocuments: true,
                courseThumbs: true,
                receipts: true,
                expenseBills: true,
                submissions: true,
                assignmentAttachments: true,
                submissionFiles: true,
              },
            },
          },
        });
        if (!f || Object.values(f._count).some((n) => n > 0)) continue;
        const [materials, lessons] = await Promise.all([
          this.prisma.learningMaterial.count({ where: { fileId: id, deletedAt: null } }),
          this.prisma.lesson.count({ where: { fileId: id, deletedAt: null } }),
        ]);
        if (materials || lessons) continue;
        const done = await this.prisma.file.updateMany({
          where: { id, deletedAt: null },
          data: { deletedAt: new Date() },
        });
        if (!done.count) continue;
        if (f.storageDriver === 'blob') await this.blob.remove(f.storageKey);
        else if (f.storageDriver === this.storage.name) await this.storage.delete(f.storageKey);
      } catch (e) {
        this.logger.warn(`File ${id} not released: ${(e as Error).message}`);
      }
    }
  }

  // ---------------------------------------------------------------- direct (Vercel Blob) upload
  /**
   * Step 1: the app asks for a presigned PUT URL. Vercel functions take at most ~4.5 MB per
   * request, so videos / big PDFs go straight to the private Blob store. Real type is still
   * checked from the uploaded bytes in step 2.
   */
  async directStart(ctx: AccessContext, dto: { fileName: string; sizeBytes: number }) {
    if (!this.blob.enabled) {
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'BIG_UPLOADS_NOT_CONFIGURED',
        'Large file uploads are not set up yet. Upload a file under 4 MB or add a video link.',
      );
    }
    const type = typeFromName(dto.fileName);
    if (!type) {
      throw ApiError.unprocessable(
        'FILE_TYPE_NOT_ALLOWED',
        'Only JPG, PNG, WEBP, PDF, MP4, DOCX, PPTX and XLSX files are allowed',
      );
    }
    const limit = isVideo(type.mime) ? this.maxVideoBytes : this.maxBytes;
    if (dto.sizeBytes > limit) {
      throw new ApiError(HttpStatus.PAYLOAD_TOO_LARGE, 'FILE_TOO_LARGE', 'File is too large');
    }
    await this.assertQuota(ctx, dto.sizeBytes);
    const now = new Date();
    const pathname = `${ctx.instituteId}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${type.ext}`;
    const put = await this.blob.presignPut(pathname, type.mime, limit);
    const exp = Math.floor(Date.now() / 1000) + 3600;
    return {
      method: 'PUT',
      uploadUrl: put.url,
      headers: {
        'x-api-version': BlobClient.API_VERSION,
        'x-content-type': type.mime,
        'content-type': type.mime,
      },
      expiresAt: put.expiresAt,
      ticket: `${pathname}~${exp}~${this.ticketSig(ctx, pathname, exp)}`,
    };
  }

  private ticketSig(ctx: AccessContext, pathname: string, exp: number) {
    return createHmac('sha256', this.mediaSecret)
      .update(`direct-upload|${ctx.instituteId}|${ctx.userId}|${pathname}|${exp}`)
      .digest('base64url');
  }

  /** Step 2: after the PUT, verify the bytes and register the file (same shape as upload()) */
  async directComplete(
    ctx: AccessContext,
    dto: { ticket: string; fileName: string },
    requestId?: string,
  ) {
    const [pathname, expStr, sig] = dto.ticket.split('~');
    const exp = Number(expStr);
    const expected = pathname && exp ? this.ticketSig(ctx, pathname, exp) : '';
    const given = Buffer.from(sig ?? '', 'utf8');
    if (
      !pathname ||
      given.length !== expected.length ||
      !timingSafeEqual(given, Buffer.from(expected, 'utf8')) ||
      exp * 1000 < Date.now() ||
      !pathname.startsWith(`${ctx.instituteId}/`)
    ) {
      throw ApiError.unprocessable('UPLOAD_TICKET_INVALID', 'Upload expired. Please try again.');
    }
    const existing = await this.prisma.file.findUnique({
      where: { storageKey: pathname },
      select: FILE_SELECT,
    });
    if (existing) return this.view(existing); // retry after a lost response
    const stat = await this.blob.stat(pathname);
    if (!stat || stat.size === 0) {
      throw ApiError.unprocessable(
        'UPLOAD_NOT_FOUND',
        'The file did not upload. Please try again.',
      );
    }
    const want = typeFromName(pathname);
    const real = detectFileType(await this.blob.readStart(pathname));
    const limit = real && isVideo(real.mime) ? this.maxVideoBytes : this.maxBytes;
    if (!real || !want || real.mime !== want.mime || stat.size > limit) {
      await this.blob.remove(pathname);
      throw ApiError.unprocessable(
        'FILE_TYPE_NOT_ALLOWED',
        'The file content does not match its type (allowed: JPG, PNG, WEBP, PDF, MP4, DOCX, PPTX, XLSX)',
      );
    }
    try {
      await this.assertQuota(ctx, stat.size);
      if (this.scanner.enabled && !isVideo(real.mime)) {
        await this.scanner.assertClean(await this.blob.read(pathname));
      }
    } catch (e) {
      await this.blob.remove(pathname);
      throw e;
    }
    const sha256 = await this.blob.sha256(pathname);
    const row = await this.prisma.$transaction(async (tx) => {
      const f = await tx.file.create({
        data: {
          instituteId: ctx.instituteId,
          storageDriver: 'blob',
          storageKey: pathname,
          originalName: safeFileName(dto.fileName, real.ext),
          mimeType: real.mime,
          sizeBytes: BigInt(stat.size),
          sha256,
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
          after: { mimeType: f.mimeType, sizeBytes: stat.size, sha256, storage: 'blob' },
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
      select: {
        ...FILE_SELECT,
        storageKey: true,
        storageDriver: true,
        _count: { select: { branchLogos: true } },
      },
    });
    const isAdmin = ctx.roles.some((r) => r.key === 'super_admin' || r.key === 'branch_admin');
    // Branch logo apne institute mein sab dekh sakte hain (panel / app branding)
    const isLogo = (f?._count.branchLogos ?? 0) > 0;
    if (!f || (f.uploadedById !== ctx.userId && !isAdmin && !isLogo)) {
      throw ApiError.notFound('File not found');
    }
    if (f.uploadedById !== ctx.userId && !isLogo && !(await this.uploaderInScope(ctx, f.uploadedById))) {
      throw ApiError.notFound('File not found');
    }
    return f;
  }

  /**
   * Branch Admin sirf apni branch(es) ki files: uploader ki koi branch (role / student ki home
   * branch) scope mein ho, ya uploader institute-level ho (Super Admin - courses, logo, etc.).
   * Doosri branch ke student ke documents / receipts nahi khulte.
   */
  private async uploaderInScope(ctx: AccessContext, uploaderId: string): Promise<boolean> {
    const scope = ctx.branchScope;
    if (scope === 'all') return true;
    const u = await this.prisma.user.findFirst({
      where: { id: uploaderId, instituteId: ctx.instituteId },
      select: {
        roles: { select: { branchId: true, role: { select: { key: true } } } },
        studentProfile: { select: { homeBranchId: true } },
      },
    });
    if (!u) return false;
    if (u.roles.some((r) => r.role.key === 'super_admin' || r.role.key === 'developer')) return true;
    const branches = [
      ...u.roles.map((r) => r.branchId),
      u.studentProfile?.homeBranchId ?? null,
    ].filter((b): b is string => !!b);
    if (branches.length === 0) return true;
    return branches.some((b) => scope.includes(b));
  }

  async meta(ctx: AccessContext, id: string) {
    const {
      storageKey: _key,
      storageDriver: _d,
      _count: _c,
      ...f
    } = await this.findReadable(ctx, id);
    return this.view(f);
  }

  async content(ctx: AccessContext, id: string) {
    const f = await this.findReadable(ctx, id);
    const data =
      f.storageDriver === 'blob'
        ? await this.blob.read(f.storageKey)
        : await this.storage.get(f.storageKey);
    return { data, mimeType: f.mimeType, fileName: f.originalName };
  }

  /**
   * Phase 8: expiring signed URL for a file the caller is ALREADY authorised for
   * (LMS services check enrollment / assignment first). Token = fileId.exp.hmac - no credentials.
   */
  signMediaUrl(ctx: AccessContext, fileId: string, ttlSec = this.mediaTtlSec) {
    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    const sid = ctx.sessionId;
    const sig = createHmac('sha256', this.mediaSecret)
      .update(`${fileId}.${exp}.${sid}`)
      .digest('base64url');
    return {
      url: `/api/v1/media/${fileId}.${exp}.${sid}.${sig}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  /**
   * Verify token; returns the file (stream metadata) or throws 404 (no detail leak).
   * Link us login session se bandha hai jisne maanga: logout / session band / account block hote
   * hi link bekaar (share kiya hua link bhi). Har khulna activity log mein session ke saath.
   */
  async openSigned(token: string) {
    const m = /^([0-9a-f-]{36})\.(\d{1,12})\.([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(token);
    if (!m) throw ApiError.notFound('Link is invalid or has expired');
    const [, fileId, expStr, sid, sig] = m;
    const expected = createHmac('sha256', this.mediaSecret)
      .update(`${fileId}.${expStr}.${sid}`)
      .digest();
    const given = Buffer.from(sig, 'base64url');
    if (
      given.length !== expected.length ||
      !timingSafeEqual(given, expected) ||
      Number(expStr) * 1000 < Date.now()
    ) {
      throw ApiError.notFound('Link is invalid or has expired');
    }
    const session = await this.prisma.authSession.findFirst({
      where: {
        id: sid,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { status: 'active', deletedAt: null },
      },
      select: { id: true },
    });
    if (!session) throw ApiError.notFound('Link is invalid or has expired');
    const f = await this.prisma.file.findFirst({
      where: { id: fileId, deletedAt: null },
      select: { storageKey: true, storageDriver: true, mimeType: true, originalName: true },
    });
    if (!f) throw ApiError.notFound('Link is invalid or has expired');
    if (f.storageDriver === 'blob') {
      // Big files: the CDN serves them (Range / seeking works), never through the function
      const left = Math.max(60, Number(expStr) - Math.floor(Date.now() / 1000));
      return {
        ...f,
        redirectUrl: await this.blob.presignGet(f.storageKey, left),
        size: 0,
        stream: () => {
          throw new Error('blob file: use redirectUrl');
        },
      };
    }
    const size = await this.storage.size(f.storageKey);
    return {
      ...f,
      redirectUrl: null as string | null,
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

const EXT_TYPES: Record<string, DetectedType> = {
  jpg: { mime: 'image/jpeg', ext: 'jpg' },
  jpeg: { mime: 'image/jpeg', ext: 'jpg' },
  png: { mime: 'image/png', ext: 'png' },
  webp: { mime: 'image/webp', ext: 'webp' },
  pdf: { mime: 'application/pdf', ext: 'pdf' },
  mp4: { mime: 'video/mp4', ext: 'mp4' },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ext: 'docx',
  },
  pptx: {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ext: 'pptx',
  },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
};

/** Expected type from a file name (direct uploads; the real bytes are checked afterwards) */
function typeFromName(name: string): DetectedType | null {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name.trim())?.[1]?.toLowerCase();
  return (ext && EXT_TYPES[ext]) || null;
}
