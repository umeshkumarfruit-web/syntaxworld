/**
 * File ka asli type uske pehle bytes ("magic bytes") se pehchaante hain.
 * Client ka bheja Content-Type / file extension par bharosa NAHI.
 * Allowed: images, PDF, MP4 video (Phase 8), Office DOCX/PPTX/XLSX (Phase 8).
 * Plain zip / exe / html kuch nahi.
 */
export type DetectedMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf'
  | 'video/mp4'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface DetectedType {
  mime: DetectedMime;
  ext: 'jpg' | 'png' | 'webp' | 'pdf' | 'mp4' | 'docx' | 'pptx' | 'xlsx';
}

const OFFICE: [string, DetectedType][] = [
  [
    'word/document.xml',
    {
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ext: 'docx',
    },
  ],
  [
    'ppt/presentation.xml',
    {
      mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ext: 'pptx',
    },
  ],
  [
    'xl/workbook.xml',
    { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
  ],
];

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
  // ISO base media: [size(4)]['ftyp'][brand(4)] - MP4 brands only (no QuickTime / 3GP)
  if (buf.length >= 12 && buf.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('latin1');
    if (/^(isom|iso2|iso4|iso5|iso6|mp41|mp42|avc1|dash|M4V )$/.test(brand)) {
      return { mime: 'video/mp4', ext: 'mp4' };
    }
  }
  // Office Open XML = zip with a known part name (central directory lists all names)
  if (buf.length >= 4 && buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    for (const [part, type] of OFFICE) {
      if (buf.includes(part, 0, 'latin1')) return type;
    }
  }
  return null;
}

export const isVideo = (mime: string) => mime.startsWith('video/');

/** Download ke liye safe naam: sirf letters/numbers/. _ - (header injection nahi) */
export function safeFileName(name: string, ext: string): string {
  const base = name
    .replace(/\.[A-Za-z0-9]{1,8}$/, '') // sirf asli extension hatao (".exe"), "/etc/passwd" jaisa nahi
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+/, '')
    .slice(0, 80);
  return `${base || 'file'}.${ext}`;
}
