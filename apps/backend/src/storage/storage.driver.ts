/**
 * File storage abstraction. Aaj: local disk. Kal: S3 / R2 - sirf naya driver likhna hoga,
 * baaki code (FilesService) wahi rahega.
 * Key format: <instituteId>/<yyyy>/<mm>/<uuid>.<ext> - kabhi user ka diya naam nahi.
 */
export interface StorageDriver {
  readonly name: 'local' | 's3' | 'db';
  /** Naya object likho. Key pehle se ho toh error (overwrite kabhi nahi). */
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  /** Size in bytes (for HTTP Range responses) */
  size(key: string): Promise<number>;
  /** Stream a byte range [start, end] inclusive - large videos are never loaded fully in memory */
  stream(key: string, start?: number, end?: number): NodeJS.ReadableStream;
  /** Object hamesha ke liye hatao. Na ho toh chup-chaap OK */
  delete(key: string): Promise<void>;
}

export const STORAGE_DRIVER = Symbol('STORAGE_DRIVER');

const KEY_RE = /^[a-z0-9-]+(\/[a-z0-9-]+)*\.[a-z0-9]{2,5}$/;

export function assertSafeKey(key: string): void {
  if (!KEY_RE.test(key) || key.includes('..') || key.length > 400) {
    throw new Error('Unsafe storage key');
  }
}
