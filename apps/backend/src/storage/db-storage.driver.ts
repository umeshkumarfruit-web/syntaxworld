import { Readable } from 'node:stream';
import type { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { assertSafeKey, type StorageDriver } from './storage.driver';

/**
 * Files ka data isi PostgreSQL database (file_blobs) mein. Serverless host (Vercel) ki disk
 * temporary hoti hai, isliye wahan bina alag bucket ke yeh driver. Overwrite kabhi nahi.
 */
export class DbStorageDriver implements StorageDriver {
  readonly name = 'db' as const;

  constructor(private readonly prisma: PrismaService) {}

  async put(key: string, data: Buffer): Promise<void> {
    assertSafeKey(key);
    try {
      await this.prisma.fileBlob.create({
        data: { key, data: new Uint8Array(data), sizeBytes: data.length },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new Error('Storage key already exists', { cause: e });
      }
      throw e;
    }
  }

  async get(key: string): Promise<Buffer> {
    assertSafeKey(key);
    const b = await this.prisma.fileBlob.findUnique({ where: { key }, select: { data: true } });
    if (!b) throw Object.assign(new Error(`File not found: ${key}`), { code: 'ENOENT' });
    return Buffer.from(b.data);
  }

  async exists(key: string): Promise<boolean> {
    assertSafeKey(key);
    return (await this.prisma.fileBlob.count({ where: { key } })) > 0;
  }

  async size(key: string): Promise<number> {
    assertSafeKey(key);
    const b = await this.prisma.fileBlob.findUnique({
      where: { key },
      select: { sizeBytes: true },
    });
    if (!b) throw Object.assign(new Error(`File not found: ${key}`), { code: 'ENOENT' });
    return b.sizeBytes;
  }

  stream(key: string, start?: number, end?: number): NodeJS.ReadableStream {
    const get = () => this.get(key);
    return Readable.from(
      (async function* () {
        const buf = await get();
        yield start === undefined && end === undefined
          ? buf
          : buf.subarray(start ?? 0, (end ?? buf.length - 1) + 1);
      })(),
    );
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    await this.prisma.fileBlob.deleteMany({ where: { key } });
  }
}
