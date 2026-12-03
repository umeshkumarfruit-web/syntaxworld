'use client';

import { useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { Skeleton } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import { useMe } from '@/lib/session-context';
import { fileUrl } from '@/lib/upload';
import { useLoad } from '@/lib/use-load';

type CardStudent = {
  id: string;
  studentCode: string;
  fullName: string;
  photoFileId: string | null;
  dob: string | null;
  phone?: string | null;
  createdAt: string;
  homeBranch: { id: string; code: string; name: string };
  batches: { id: string; code: string; name: string }[];
  guardians?: { name: string; phone: string; relation: string; isPrimary: boolean }[];
};
type CardBranch = {
  name: string;
  address?: string | null;
  phone?: string | null;
  brandName?: string | null;
  logoFileId?: string | null;
  brandColor?: string | null;
};

const HEX = /^#[0-9a-fA-F]{6}$/;

function Img({ id, alt, className }: { id: string | null | undefined; alt: string; className: string }) {
  const [bad, setBad] = useState(false);
  if (!id || bad) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={fileUrl(id)} alt={alt} onError={() => setBad(true)} className={className} />;
}

/** CR80 size (85.6 x 54 mm) - front + back. Print par sirf ye dikhta hai. */
export function StudentIdCard({ s, branch }: { s: CardStudent; branch: CardBranch | null }) {
  const me = useMe();
  const brand = branch?.brandName ?? branch?.name ?? me.branding?.name ?? me.institute.name;
  const logo = branch?.logoFileId ?? me.branding?.logoFileId ?? null;
  const color = [branch?.brandColor, me.branding?.color].find((c): c is string => !!c && HEX.test(c)) ?? '#4b48e0';
  const guardian = s.guardians?.find((g) => g.isPrimary) ?? s.guardians?.[0];
  const batch = s.batches.map((b) => b.name).join(', ') || '-';
  const initials = s.fullName
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const row = (label: string, value: string) => (
    <div className="flex gap-1 leading-tight">
      <span className="w-[13mm] shrink-0 text-[6.5pt] text-[#5b6478]">{label}</span>
      <span className="truncate text-[7pt] font-semibold text-[#12152b]">{value}</span>
    </div>
  );

  return (
    <div className="id-print flex flex-wrap gap-6">
      {/* ---------- front */}
      <div
        className="id-card relative flex h-[54mm] w-[85.6mm] flex-col overflow-hidden rounded-[3mm] border border-[#e4e2ef] bg-white text-[#12152b] shadow-md"
        style={{ fontFamily: 'var(--font-inter), system-ui, sans-serif' }}
      >
        <div className="flex items-center gap-2 px-[3mm] py-[2mm] text-white" style={{ background: color }}>
          <Img id={logo} alt="" className="h-[7mm] w-[7mm] rounded bg-white object-contain p-[0.4mm]" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[8.5pt] font-bold leading-tight">{brand}</div>
            <div className="text-[5.5pt] uppercase tracking-[0.15em] opacity-85">Student identity card</div>
          </div>
        </div>
        <div className="flex flex-1 gap-[3mm] px-[3mm] pt-[2.5mm]">
          <div className="flex h-[25mm] w-[20mm] shrink-0 items-center justify-center overflow-hidden rounded-[1mm] border border-[#e4e2ef] bg-[#f6f5fb] text-[14pt] font-semibold text-[#9aa3bd]">
            {s.photoFileId ? (
              <Img id={s.photoFileId} alt={`Photo of ${s.fullName}`} className="h-full w-full object-cover" />
            ) : (
              initials
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-[0.8mm]">
            <div className="truncate text-[10pt] font-bold leading-tight">{s.fullName}</div>
            <div className="font-mono text-[8pt] font-semibold tracking-wide" style={{ color }}>
              {s.studentCode}
            </div>
            <div className="space-y-[0.4mm] pt-[0.5mm]">
              {row('Batch', batch)}
              {row('Branch', `${s.homeBranch.name} (${s.homeBranch.code})`)}
              {s.dob && row('DOB', date(s.dob))}
              {s.phone && row('Mobile', s.phone)}
            </div>
          </div>
        </div>
        <div className="flex items-end justify-between px-[3mm] pb-[2mm] text-[5.5pt] text-[#5b6478]">
          <span>Issued {date(s.createdAt)}</span>
          <span className="border-t border-[#9aa3bd] px-2 pt-[0.5mm]">Authorised signatory</span>
        </div>
        <div className="h-[1.2mm]" style={{ background: color }} />
      </div>

      {/* ---------- back */}
      <div className="id-card relative flex h-[54mm] w-[85.6mm] flex-col justify-between overflow-hidden rounded-[3mm] border border-[#e4e2ef] bg-white p-[3.5mm] text-[#12152b] shadow-md">
        <div className="space-y-[1.2mm] text-[6.5pt] leading-snug">
          <div className="text-[7pt] font-bold uppercase tracking-wider" style={{ color }}>
            Instructions
          </div>
          <p>1. Carry this card at the institute every day.</p>
          <p>2. This card is not transferable. Loss must be reported to the branch office.</p>
          {guardian && (
            <p className="pt-[1mm]">
              <b>Emergency contact:</b> {guardian.name} ({guardian.relation}) · {guardian.phone}
            </p>
          )}
        </div>
        <div className="border-t border-[#e4e2ef] pt-[1.5mm] text-[6pt] leading-snug text-[#5b6478]">
          <div>If found, please return to:</div>
          <div className="font-semibold text-[#12152b]">{branch?.name ?? s.homeBranch.name}</div>
          {branch?.address && <div className="line-clamp-2">{branch.address}</div>}
          {branch?.phone && <div>Phone: {branch.phone}</div>}
        </div>
      </div>
    </div>
  );
}

/** Student + branch load karke card + Print button */
export function IdCardView({ studentId }: { studentId: string }) {
  const s = useLoad(() => api<{ data: CardStudent }>(`/students/${studentId}`).then((r) => r.data), [studentId]);
  const branchId = s.data?.homeBranch.id;
  const branch = useLoad(
    () =>
      branchId
        ? api<{ data: CardBranch }>(`/branches/${branchId}`)
            .then((r) => r.data)
            .catch(() => null) // branches.read na ho toh bhi card bane
        : Promise.resolve(null),
    [branchId],
  );
  if (s.error) return <Alert>{s.error}</Alert>;
  if (!s.data || branch.loading) return <Skeleton rows={4} />;
  return (
    <div className="space-y-4">
      <style>{`
        @media print {
          @page { margin: 10mm; }
          body * { visibility: hidden !important; }
          .id-print, .id-print * { visibility: visible !important; }
          .id-print { position: absolute; left: 0; top: 0; }
          .id-card { box-shadow: none !important; break-inside: avoid; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
      {!s.data.photoFileId && (
        <Alert>
          No photo uploaded for this student. Upload a passport size photo (Documents → Photo) before printing.
        </Alert>
      )}
      <StudentIdCard s={s.data} branch={branch.data ?? null} />
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => window.print()}>Print / Save as PDF</Button>
      </div>
      <p className="text-xs text-muted">
        Actual card size 85.6 × 54 mm (CR80). In the print dialog set scale to 100% and turn on “Background graphics”.
      </p>
    </div>
  );
}
