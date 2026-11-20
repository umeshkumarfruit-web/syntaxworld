import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import type { Env } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { detectFileType, safeFileName } from './file-type';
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

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
    config: ConfigService<Env, true>,
  ) {
    this.maxBytes = config.get('UPLOAD_MAX_MB', { infer: true }) * 1024 * 1024;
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
    if (file.size > this.maxBytes) {
      throw new ApiError(HttpStatus.PAYLOAD_TOO_LARGE, 'FILE_TOO_LARGE', 'File is too large');
    }
    const type = detectFileType(file.buffer);
    if (!type) {
      throw ApiError.unprocessable(
        'FILE_TYPE_NOT_ALLOWED',
        'Only JPG, PNG, WEBP images and PDF files are allowed',
      );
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
      select: { ...FILE_SELECT, storageKey: true },
    });
    const isAdmin = ctx.roles.some((r) => r.key === 'super_admin' || r.key === 'branch_admin');
    if (!f || (f.uploadedById !== ctx.userId && !isAdmin)) {
      throw ApiError.notFound('File not found');
    }
    return f;
  }

  async meta(ctx: AccessContext, id: string) {
    const { storageKey: _key, ...f } = await this.findReadable(ctx, id);
    return this.view(f);
  }

  async content(ctx: AccessContext, id: string) {
    const f = await this.findReadable(ctx, id);
    const data = await this.storage.get(f.storageKey);
    return { data, mimeType: f.mimeType, fileName: f.originalName };
  }
}
