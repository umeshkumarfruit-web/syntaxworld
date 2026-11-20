import { detectFileType, safeFileName } from './file-type';
import { assertSafeKey } from './storage.driver';
import { LocalStorageDriver } from './local-storage.driver';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('file type detection (magic bytes)', () => {
  it('detects allowed types', () => {
    expect(detectFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe('image/jpeg');
    expect(
      detectFileType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.ext,
    ).toBe('png');
    expect(detectFileType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))?.ext).toBe('webp');
    expect(detectFileType(Buffer.from('%PDF-1.7\n'))?.mime).toBe('application/pdf');
  });

  it('rejects everything else, even with a fake name', () => {
    expect(detectFileType(Buffer.from('MZ\x90\0'))).toBeNull(); // .exe
    expect(detectFileType(Buffer.from('<html><script>'))).toBeNull();
    expect(detectFileType(Buffer.from('PK\x03\x04'))).toBeNull(); // zip
    expect(detectFileType(Buffer.alloc(0))).toBeNull();
  });

  it('sanitises download names', () => {
    expect(safeFileName('../../etc/passwd', 'pdf')).toBe('etc_passwd.pdf');
    expect(safeFileName('fee "receipt"\r\nX: y.exe', 'pdf')).toBe('fee_receipt_X_y.pdf');
    expect(safeFileName('', 'png')).toBe('file.png');
  });
});

describe('storage keys and local driver', () => {
  it('rejects unsafe keys', () => {
    for (const k of ['../x.pdf', 'a/../../b.pdf', '/abs.pdf', 'A/B.pdf', 'a\\b.pdf', 'noext']) {
      expect(() => assertSafeKey(k)).toThrow('Unsafe storage key');
    }
    expect(() => assertSafeKey('0198-abc/2026/11/x-1.pdf')).not.toThrow();
  });

  it('writes, reads and never overwrites', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sw-storage-'));
    try {
      const d = new LocalStorageDriver(dir);
      await d.put('inst/2026/11/a.pdf', Buffer.from('one'));
      expect((await d.get('inst/2026/11/a.pdf')).toString()).toBe('one');
      expect(await d.exists('inst/2026/11/a.pdf')).toBe(true);
      await expect(d.put('inst/2026/11/a.pdf', Buffer.from('two'))).rejects.toThrow();
      expect((await d.get('inst/2026/11/a.pdf')).toString()).toBe('one');
      await expect(d.get('../outside.pdf')).rejects.toThrow('Unsafe storage key');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
