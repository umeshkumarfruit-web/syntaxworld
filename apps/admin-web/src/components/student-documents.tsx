'use client';

import { useState } from 'react';
import { ConfirmDialog, Modal, useToast } from '@/components/ui/overlay';
import { Button, Field, Input, Select, StatusChip, Table, Td } from '@/components/ui';
import { api } from '@/lib/api';
import { date, dateTime } from '@/lib/format';
import { fileUrl, uploadFile } from '@/lib/upload';

export type StudentDoc = {
  id: string;
  fileId: string;
  docType: string;
  verifyStatus: 'pending' | 'verified' | 'rejected' | string;
  verifyNote?: string | null;
  verifiedAt?: string | null;
  verifiedBy?: { id: string; email: string | null; staffProfile: { fullName: string } | null } | null;
  createdAt: string;
  file?: { originalName: string; mimeType: string } | null;
};

export const DOC_LABELS: Record<string, string> = {
  photo: 'Passport photo',
  aadhaar: 'Aadhaar card',
  id_proof: 'Other ID proof (PAN, voter ID...)',
  marksheet: 'Marksheet',
  transfer_certificate: 'Transfer certificate (TC)',
  birth_certificate: 'Birth certificate',
  other: 'Other',
};
const DOC_TYPES = Object.keys(DOC_LABELS);

/**
 * Admission documents: upload, asli copy dekh kar Verify / Reject (note ke saath), galat upload hatao.
 * Har action backend audit mein jaata hai.
 */
export function StudentDocuments({
  studentId,
  docs,
  canManage,
  canUpload,
  onChanged,
}: {
  studentId: string;
  docs: StudentDoc[];
  canManage: boolean;
  canUpload: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [up, setUp] = useState<{ file: File | null; type: string }>({ file: null, type: 'aadhaar' });
  const [inputKey, setInputKey] = useState(0);
  const [preview, setPreview] = useState<StudentDoc | null>(null);
  const [reject, setReject] = useState<StudentDoc | null>(null);
  const [note, setNote] = useState('');
  const [remove, setRemove] = useState<StudentDoc | null>(null);
  const base = `/students/${studentId}/documents`;

  const run = async (fn: () => Promise<unknown>, ok: string, after?: () => void) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      after?.();
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };
  const setStatus = (d: StudentDoc, status: string, n?: string) =>
    api(`${base}/${d.id}`, { method: 'PATCH', body: { status, ...(n ? { note: n } : {}) } });

  const pending = docs.filter((d) => d.verifyStatus === 'pending').length;
  const isImage = (d: StudentDoc) => d.file?.mimeType.startsWith('image/') ?? d.docType === 'photo';
  const who = (d: StudentDoc) => d.verifiedBy?.staffProfile?.fullName ?? d.verifiedBy?.email ?? '';

  return (
    <div className="space-y-4">
      {pending > 0 && (
        <p className="text-sm text-warning">
          {pending} document{pending > 1 ? 's' : ''} waiting for verification. Check against the original before
          verifying.
        </p>
      )}
      <Table head={['Document', 'Uploaded', 'Verification', '']} empty={docs.length === 0}>
        {docs.map((d) => (
          <tr key={d.id}>
            <Td>
              <div className="font-medium">{DOC_LABELS[d.docType] ?? d.docType}</div>
              {d.file?.originalName && (
                <div className="max-w-52 truncate text-xs text-muted">{d.file.originalName}</div>
              )}
            </Td>
            <Td>{date(d.createdAt)}</Td>
            <Td>
              <StatusChip status={d.verifyStatus} />
              {d.verifyNote && <div className="mt-1 max-w-56 text-xs text-muted">“{d.verifyNote}”</div>}
              {d.verifiedAt && (
                <div className="mt-1 text-xs text-muted">
                  {who(d) && `${who(d)} · `}
                  {dateTime(d.verifiedAt)}
                </div>
              )}
            </Td>
            <Td className="whitespace-nowrap text-right">
              <div className="flex flex-wrap justify-end gap-3 text-xs font-medium">
                {isImage(d) ? (
                  <button className="text-indigo" onClick={() => setPreview(d)}>
                    View
                  </button>
                ) : (
                  <a className="text-indigo" href={fileUrl(d.fileId)} target="_blank" rel="noreferrer">
                    Download
                  </a>
                )}
                {canManage && d.verifyStatus !== 'verified' && (
                  <button
                    className="text-success disabled:opacity-50"
                    disabled={busy}
                    onClick={() => run(() => setStatus(d, 'verified'), 'Document verified')}
                  >
                    Verify
                  </button>
                )}
                {canManage && d.verifyStatus !== 'rejected' && (
                  <button
                    className="text-danger"
                    onClick={() => {
                      setNote('');
                      setReject(d);
                    }}
                  >
                    Reject
                  </button>
                )}
                {canManage && d.verifyStatus !== 'pending' && (
                  <button
                    className="text-muted disabled:opacity-50"
                    disabled={busy}
                    onClick={() => run(() => setStatus(d, 'pending'), 'Marked as pending again')}
                  >
                    Undo
                  </button>
                )}
                {canManage && (
                  <button className="text-muted" onClick={() => setRemove(d)} aria-label="Remove document">
                    Remove
                  </button>
                )}
              </div>
            </Td>
          </tr>
        ))}
      </Table>

      {canManage && canUpload && (
        <div className="flex flex-wrap items-end gap-3 border-t border-line pt-3">
          <Field label="Document type">
            <Select value={up.type} onChange={(e) => setUp({ ...up, type: e.target.value })}>
              {DOC_TYPES.map((t) => (
                <option key={t} value={t}>
                  {DOC_LABELS[t]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={up.type === 'photo' ? 'Image (JPG/PNG/WEBP)' : 'Scan or photo (JPG/PNG/WEBP/PDF)'}>
            <input
              key={inputKey}
              type="file"
              accept={
                up.type === 'photo'
                  ? 'image/jpeg,image/png,image/webp'
                  : 'image/jpeg,image/png,image/webp,application/pdf'
              }
              className="text-sm"
              onChange={(e) => setUp({ ...up, file: e.target.files?.[0] ?? null })}
            />
          </Field>
          <Button
            disabled={busy || !up.file}
            onClick={() =>
              run(
                async () => {
                  const fileId = await uploadFile(up.file as File);
                  await api(base, { method: 'POST', body: { fileId, docType: up.type } });
                },
                up.type === 'photo' ? 'Photo uploaded (now the profile photo)' : 'Document uploaded',
                () => {
                  setUp({ ...up, file: null });
                  setInputKey((k) => k + 1);
                },
              )
            }
          >
            Upload
          </Button>
        </div>
      )}

      <Modal
        open={!!preview}
        title={preview ? (DOC_LABELS[preview.docType] ?? preview.docType) : ''}
        onClose={() => setPreview(null)}
        wide
      >
        {preview && (
          <div className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={fileUrl(preview.fileId)}
              alt={DOC_LABELS[preview.docType] ?? 'Document'}
              className="mx-auto max-h-[70vh] rounded-lg border border-line object-contain"
            />
            <div className="flex justify-end gap-2">
              <a href={fileUrl(preview.fileId)} target="_blank" rel="noreferrer">
                <Button variant="ghost">Download</Button>
              </a>
              {canManage && preview.verifyStatus !== 'verified' && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => setStatus(preview, 'verified'),
                      'Document verified',
                      () => setPreview(null),
                    )
                  }
                >
                  Verify
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!reject} title="Reject document" onClose={() => setReject(null)}>
        {reject && (
          <div className="space-y-3">
            <p className="text-sm text-muted">
              {DOC_LABELS[reject.docType] ?? reject.docType}: tell the office / student what is wrong.
            </p>
            <Field label="Reason *">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                placeholder="e.g. Scan is blurry, name does not match"
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setReject(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={busy || note.trim().length < 3}
                onClick={() =>
                  run(
                    () => setStatus(reject, 'rejected', note.trim()),
                    'Document rejected',
                    () => setReject(null),
                  )
                }
              >
                Reject
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!remove}
        title="Remove document?"
        message={
          remove?.docType === 'photo'
            ? 'This photo will be removed from the profile and ID card. The file is kept in the audit record.'
            : 'Use this for a wrong upload. The file is kept in the audit record.'
        }
        confirmLabel="Remove"
        danger
        busy={busy}
        onClose={() => setRemove(null)}
        onConfirm={() =>
          remove &&
          run(
            () => api(`${base}/${remove.id}`, { method: 'DELETE' }),
            'Document removed',
            () => setRemove(null),
          )
        }
      />
    </div>
  );
}
