/**
 * Chhota sa PDF generator (A5, Helvetica, sirf text + lines) - koi extra package nahi.
 * Receipt server par har baar data se banti hai, isliye file store karne ki zaroorat nahi.
 * Helvetica mein ₹ nahi hota, isliye "Rs." likhte hain.
 */
export interface PdfLine {
  text: string;
  size?: number;
  bold?: boolean;
  /** right column (amount) */
  right?: string;
  gapBefore?: number;
  rule?: boolean;
}

const W = 420; // A5 width (pt)
const H = 595; // A5 height
const M = 36; // margin

function pdfText(s: string): string {
  // sirf printable ASCII; baaki '?' - PDF string escape
  const ascii = s.replace(/₹/g, 'Rs.').replace(/[^\x20-\x7e]/g, '?');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Helvetica ki average width se right-align (bilkul exact nahi, receipt ke liye kaafi) */
function approxWidth(s: string, size: number): number {
  return s.length * size * 0.53;
}

export function buildPdf(lines: PdfLine[]): Buffer {
  const ops: string[] = [];
  let y = H - M;
  for (const l of lines) {
    const size = l.size ?? 10;
    y -= (l.gapBefore ?? 0) + size * 1.45;
    if (l.rule) {
      ops.push(`0.6 w ${M} ${y + size} m ${W - M} ${y + size} l S`);
      continue;
    }
    const font = l.bold ? 'F2' : 'F1';
    ops.push(`BT /${font} ${size} Tf ${M} ${y.toFixed(1)} Td (${pdfText(l.text)}) Tj ET`);
    if (l.right) {
      const x = W - M - approxWidth(l.right, size);
      ops.push(
        `BT /${font} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${pdfText(l.right)}) Tj ET`,
      );
    }
  }
  const content = ops.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
