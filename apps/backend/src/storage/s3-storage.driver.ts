import { PassThrough } from 'node:stream';
import type { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { assertSafeKey, type StorageDriver } from './storage.driver';

export type S3StorageOptions = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Kuch providers (MinIO, purane B2) path-style URLs maangte hain */
  forcePathStyle: boolean;
};

/**
 * S3-compatible driver (Cloudflare R2, Backblaze B2, AWS S3, MinIO).
 * Server restart / redeploy par files bachi rehti hain - free cloud hosting ki disk temporary hoti hai.
 */
export class S3StorageDriver implements StorageDriver {
  readonly name = 's3' as const;
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(o: S3StorageOptions) {
    this.bucket = o.bucket;
    this.client = new S3Client({
      endpoint: o.endpoint,
      region: o.region,
      forcePathStyle: o.forcePathStyle,
      credentials: { accessKeyId: o.accessKeyId, secretAccessKey: o.secretAccessKey },
    });
  }

  async put(key: string, data: Buffer): Promise<void> {
    assertSafeKey(key);
    // Overwrite kabhi nahi (local driver ke 'wx' jaisa)
    if (await this.exists(key)) throw new Error('Storage key already exists');
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data }));
  }

  async get(key: string): Promise<Buffer> {
    assertSafeKey(key);
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!r.Body) throw new Error('Empty object body');
    return Buffer.from(await r.Body.transformToByteArray());
  }

  async exists(key: string): Promise<boolean> {
    assertSafeKey(key);
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch (e) {
      if (
        e instanceof S3ServiceException &&
        (e.$metadata.httpStatusCode === 404 || e.name === 'NotFound')
      ) {
        return false;
      }
      throw e;
    }
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async size(key: string): Promise<number> {
    assertSafeKey(key);
    const r = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
    return r.ContentLength ?? 0;
  }

  /** Interface sync stream maangta hai; S3 async hai, isliye PassThrough mein pipe karte hain. */
  stream(key: string, start?: number, end?: number): NodeJS.ReadableStream {
    assertSafeKey(key);
    const out = new PassThrough();
    const range =
      start !== undefined ? `bytes=${start}-${end !== undefined ? end : ''}` : undefined;
    this.client
      .send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: range }))
      .then((r) => {
        const body = r.Body as Readable | undefined;
        if (!body) return out.destroy(new Error('Empty object body'));
        body.on('error', (err) => out.destroy(err));
        body.pipe(out);
      })
      .catch((err: unknown) => out.destroy(err instanceof Error ? err : new Error(String(err))));
    return out;
  }
}
