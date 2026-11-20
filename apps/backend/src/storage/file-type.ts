/**
 * File ka asli type uske pehle bytes ("magic bytes") se pehchaante hain.
 * Client ka bheja Content-Type / file extension par bharosa NAHI.
 * Abhi sirf images + PDF allowed. Video/zip/exe kuch nahi.
 */
export interface DetectedType {
  mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  ext: 'jpg' | 'png' | 'webp' | 'pdf';
}

export function detectFileType(buf: Buffer): DetectedType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { mime: 'application/pdf', ext: 'pdf' };
  }
  return null;
}

/** Download ke liye safe naam: sirf letters/numbers/. _ - (header injection nahi) */
export function safeFileName(name: string, ext: string): string {
  const base = name
    .replace(/\.[A-Za-z0-9]{1,8}$/, '') // sirf asli extension hatao (".exe"), "/etc/passwd" jaisa nahi
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+/, '')
    .slice(0, 80);
  return `${base || 'file'}.${ext}`;
}
