import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { del, head, issueSignedToken, presignUrl } from '@vercel/blob';
import type { Env } from '../config/env';

/**
 * Thin wrapper over a PRIVATE Vercel Blob store. Vercel functions accept at most ~4.5 MB per
 * request/response, so big files (videos, PDFs) never pass through the API:
 *  - upload: the app PUTs the bytes to a short-lived presigned URL
 *  - read:   the media link redirects to a short-lived presigned GET URL (Range works on the CDN)
 * Tests replace this class with a fake.
 */
@Injectable()
export class BlobClient {
  /** Blob API version the presigned PUT is made for (header the uploader must send) */
  static readonly API_VERSION = '13';
  private readonly token?: string;

  constructor(config: ConfigService<Env, true>) {
    this.token = config.get('BLOB_READ_WRITE_TOKEN', { infer: true }) || undefined;
  }

  get enabled(): boolean {
    return !!this.token;
  }

  async presignPut(pathname: string, contentType: string, maxBytes: number, ttlSec = 3600) {
    const validUntil = Date.now() + ttlSec * 1000;
    const signed = await issueSignedToken({
      token: this.token,
      pathname,
      operations: ['put'],
      validUntil,
      allowedContentTypes: [contentType],
      maximumSizeInBytes: maxBytes,
    });
    const { presignedUrl } = await presignUrl(signed, {
      operation: 'put',
      pathname,
      access: 'private',
      validUntil,
      allowedContentTypes: [contentType],
      maximumSizeInBytes: maxBytes,
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    return { url: presignedUrl, expiresAt: new Date(validUntil).toISOString() };
  }

  async presignGet(pathname: string, ttlSec: number) {
    const validUntil = Date.now() + ttlSec * 1000;
    const signed = await issueSignedToken({
      token: this.token,
      pathname,
      operations: ['get'],
      validUntil,
    });
    const { presignedUrl } = await presignUrl(signed, {
      operation: 'get',
      pathname,
      access: 'private',
      validUntil,
    });
    return presignedUrl;
  }

  /** Size + type of an uploaded blob, or null if it does not exist */
  async stat(pathname: string): Promise<{ size: number; contentType: string } | null> {
    try {
      const h = await head(pathname, { token: this.token });
      return { size: h.size, contentType: h.contentType };
    } catch (e) {
      if ((e as Error)?.name === 'BlobNotFoundError') return null;
      throw e;
    }
  }

  /** First bytes (magic-byte type check) */
  async readStart(pathname: string, bytes = 4096): Promise<Buffer> {
    const res = await fetch(await this.presignGet(pathname, 300), {
      headers: { range: `bytes=0-${bytes - 1}` },
    });
    if (!res.ok) throw new Error(`Blob read failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer()).subarray(0, bytes);
  }

  /** Whole blob into memory (small files only: downloads through the API) */
  async read(pathname: string): Promise<Buffer> {
    const res = await fetch(await this.presignGet(pathname, 300));
    if (!res.ok) throw new Error(`Blob read failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  /** sha256 streamed (never the whole video in memory) */
  async sha256(pathname: string): Promise<string> {
    const res = await fetch(await this.presignGet(pathname, 600));
    if (!res.ok || !res.body) throw new Error(`Blob read failed: ${res.status}`);
    const h = createHash('sha256');
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) h.update(chunk);
    return h.digest('hex');
  }

  async remove(pathname: string): Promise<void> {
    await del(pathname, { token: this.token }).catch(() => undefined);
  }
}
