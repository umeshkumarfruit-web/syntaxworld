'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog, Empty, Modal, Skeleton, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, Money, PageTitle, Select, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged } from '@/lib/api';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Batch, FeeAccountDetail } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type StudentDetail = {
  id: string;
  studentCode: string;
  fullName: string;
  dob: string | null;
  gender: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  homeBranch: { id: string; code: string; name: string };
  batches: { id: string; code: string; name: string; enrollmentId: string }[];
  guardians?: { id: string; name: string; phone: string; relation: string; isPrimary: boolean }[];
  documents?: { id: string; fileId: string; docType: string; verifyStatus: string; createdAt: string }[];
};
type Enrollment = {
  id: string;
  status: string;
  source: string;
  enrolledOn: string;
  batch: { id: string; code: string; name: string; status: string };
  feeAccount: { id: string; balanceAmount: string; status: string } | null;
};
type Pct = { present: number; absent: number; late: number; excused: number; total: number; pct: number | null };
type Att = {
  summary: Pct;
  byBatch: (Pct & { batch: { id: string; code: string } })[];
  recent: { sessionId: string; date: string; startsAt: string; batch: { code: string }; status: string }[];
};

const DOC_TYPES = ['photo', 'id_proof', 'marksheet', 'other'];

async function uploadFile(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('file', file);
  const r = await fetch('/api/proxy/files', { method: 'POST', body: fd, headers: { 'x-csrf': '1' } });
  const j = (await r.json().catch(() => ({}))) as { data?: { id: string }; error?: { message?: string } };
  if (!r.ok || !j.data) throw new Error(j.error?.message ?? `Upload fail (${r.status})`);
  return j.data.id;
}

export default function StudentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const toast = useToast();
  const s = useLoad(() => api<{ data: StudentDetail }>(`/students/${id}`).then((r) => r.data), [id]);
  const fees = useLoad(
    () =>
      can(me, 'fees.read')
        ? api<{ data: FeeAccountDetail[] }>(`/students/${id}/fees`).then((r) => r.data)
        : Promise.resolve(null),
    [id],
  );
  const enr = useLoad(
    () =>
      can(me, 'enrollments.read')
        ? api<Paged<Enrollment>>(`/enrollments?studentId=${id}&pageSize=50`).then((r) => r.data)
        : Promise.resolve(null),
    [id],
  );
  const att = useLoad(
    () =>
      can(me, 'attendance.read')
        ? api<{ data: Att }>(`/attendance/students/${id}`).then((r) => r.data)
        : Promise.resolve(null),
    [id],
  );
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [statusDlg, setStatusDlg] = useState(false);
  const [statusReason, setStatusReason] = useState('');
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrollBatch, setEnrollBatch] = useState('');
  const [doc, setDoc] = useState<{ file: File | null; type: string }>({ file: null, type: 'id_proof' });
  const [busy, setBusy] = useState(false);
  const batches = useLoad(
    () =>
      enrollOpen
        ? api<Paged<Batch>>('/batches?pageSize=100').then((r) =>
            r.data.filter((b) => ['upcoming', 'running'].includes(b.status)),
          )
        : Promise.resolve([] as Batch[]),
    [enrollOpen],
  );

  if (s.error) return <Alert>{s.error}</Alert>;
  if (!s.data) return <Skeleton rows={6} />;
  const st = s.data;
  const blocked = st.status !== 'active';

  const run = async (fn: () => Promise<unknown>, ok: string, after?: () => void) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      after?.();
      s.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  function saveEdit() {
    if (!edit) return;
    const body: Record<string, string> = {};
    for (const [k, v] of Object.entries(edit)) {
      const old = (st as unknown as Record<string, string | null>)[k] ?? '';
      if (v.trim() !== (k === 'dob' ? (old ?? '').slice(0, 10) : old)) body[k] = v.trim();
    }
    if (Object.keys(body).length === 0) return setEdit(null);
    void run(
      () => api(`/students/${id}`, { method: 'PATCH', body }),
      'Profile update ho gaya (audit mein before/after)',
      () => setEdit(null),
    );
  }

  return (
    <>
      <PageTitle
        title={st.fullName}
        action={
          <div className="flex flex-wrap gap-2">
            {can(me, 'students.update') && (
              <Button
                variant="ghost"
                onClick={() =>
                  setEdit({
                    fullName: st.fullName,
                    phone: st.phone ?? '',
                    email: st.email ?? '',
                    dob: st.dob?.slice(0, 10) ?? '',
                    gender: st.gender ?? '',
                    address: st.address ?? '',
                  })
                }
              >
                Edit
              </Button>
            )}
            {can(me, 'enrollments.create') && (
              <Button variant="ghost" onClick={() => setEnrollOpen(true)}>
                Batch mein jodein
              </Button>
            )}
            {can(me, 'staff.block') && can(me, 'students.update') && (
              <Button variant={blocked ? 'primary' : 'danger'} onClick={() => setStatusDlg(true)}>
                {blocked ? 'Activate' : 'Deactivate'}
              </Button>
            )}
          </div>
        }
      />
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm text-muted">
        <span className="font-mono">{st.studentCode}</span>
        <StatusChip status={st.status} />
        <span>
          {st.homeBranch.code} · {st.homeBranch.name}
        </span>
        <span>Registered: {date(st.createdAt)}</span>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Profile">
          <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-sm">
            <dt className="text-muted">Phone</dt>
            <dd>{st.phone ?? '-'}</dd>
            <dt className="text-muted">Email</dt>
            <dd>{st.email ?? '-'}</dd>
            <dt className="text-muted">Date of birth</dt>
            <dd>{date(st.dob)}</dd>
            <dt className="text-muted">Gender</dt>
            <dd className="capitalize">{st.gender ?? '-'}</dd>
            <dt className="text-muted">Address</dt>
            <dd>{st.address ?? '-'}</dd>
            <dt className="text-muted">Last app login</dt>
            <dd>{st.lastLoginAt ? date(st.lastLoginAt) : 'Kabhi nahi'}</dd>
          </dl>
          {!!st.guardians?.length && (
            <div className="mt-4 border-t border-line pt-3 text-sm">
              <div className="mb-1 font-medium">Guardians</div>
              {st.guardians.map((g) => (
                <div key={g.id} className="text-muted">
                  {g.name} ({g.relation}) · {g.phone} {g.isPrimary && '· primary'}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Enrollment history">
          {enr.data ? (
            <Table head={['Batch', 'Enrolled', 'Status', 'Fee baaki']} empty={enr.data.length === 0}>
              {enr.data.map((e) => (
                <tr key={e.id}>
                  <Td>
                    <Link href={`/batches/${e.batch.id}`} className="text-indigo">
                      {e.batch.code}
                    </Link>{' '}
                    <span className="text-xs text-muted">{e.batch.name}</span>
                  </Td>
                  <Td>{date(e.enrolledOn)}</Td>
                  <Td>
                    <StatusChip status={e.status} />
                  </Td>
                  <Td>
                    {e.feeAccount ? (
                      <Money v={e.feeAccount.balanceAmount} />
                    ) : (
                      <span className="text-xs text-muted">plan nahi</span>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : st.batches.length === 0 ? (
            <Empty text="Koi active enrollment nahi" />
          ) : (
            <Table head={['Batch', 'Code']}>
              {st.batches.map((b) => (
                <tr key={b.enrollmentId}>
                  <Td>{b.name}</Td>
                  <Td className="font-mono text-xs">{b.code}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>

        <Card title="Attendance">
          {!can(me, 'attendance.read') ? (
            <Empty text="Aapko attendance dekhne ki permission nahi" />
          ) : att.error ? (
            <Alert>{att.error}</Alert>
          ) : !att.data ? (
            <Skeleton />
          ) : att.data.summary.total === 0 ? (
            <Empty text="Abhi tak koi attendance record nahi" />
          ) : (
            <>
              <p className="mb-3 text-sm">
                <span
                  className={`text-2xl font-semibold ${att.data.summary.pct != null && att.data.summary.pct < 75 ? 'text-danger' : ''}`}
                >
                  {att.data.summary.pct}%
                </span>{' '}
                <span className="text-muted">
                  · {att.data.summary.present} present · {att.data.summary.late} late · {att.data.summary.absent} absent
                  · {att.data.summary.total} sessions
                </span>
              </p>
              <Table head={['Din', 'Batch', 'Status']}>
                {att.data.recent.slice(0, 10).map((r) => (
                  <tr key={r.sessionId}>
                    <Td>
                      {date(r.date)} <span className="text-xs text-muted">{r.startsAt}</span>
                    </Td>
                    <Td>{r.batch.code}</Td>
                    <Td>
                      <StatusChip status={r.status} />
                    </Td>
                  </tr>
                ))}
              </Table>
            </>
          )}
        </Card>

        {fees.data && (
          <Card title="Fee summary">
            <Table head={['Batch', 'Net', 'Paid', 'Baaki', 'Status', '']} empty={fees.data.length === 0}>
              {fees.data.map((a) => (
                <tr key={a.id}>
                  <Td>{a.batch?.name}</Td>
                  <Td>
                    <Money v={a.netAmount} />
                  </Td>
                  <Td>
                    <Money v={a.paidAmount} />
                  </Td>
                  <Td>
                    <Money v={a.balanceAmount} />
                  </Td>
                  <Td>
                    <StatusChip status={a.status} />
                  </Td>
                  <Td>
                    <Link href={`/fees/${a.id}`} className="text-indigo">
                      Kholein
                    </Link>
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        )}

        {st.documents !== undefined && (
          <Card title="Documents">
            <Table head={['Type', 'Upload', 'Verify', '']} empty={st.documents.length === 0}>
              {st.documents.map((d) => (
                <tr key={d.id}>
                  <Td className="capitalize">{d.docType.replace('_', ' ')}</Td>
                  <Td>{date(d.createdAt)}</Td>
                  <Td>
                    <StatusChip status={d.verifyStatus} />
                  </Td>
                  <Td>
                    <a
                      className="text-indigo"
                      href={`/api/proxy/files/${d.fileId}/content`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Download
                    </a>
                  </Td>
                </tr>
              ))}
            </Table>
            {can(me, 'students.documents') && can(me, 'files.upload') && (
              <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-3">
                <Field label="Type">
                  <Select value={doc.type} onChange={(e) => setDoc({ ...doc, type: e.target.value })}>
                    {DOC_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t.replace('_', ' ')}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="File (JPG/PNG/WEBP/PDF)">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="text-sm"
                    onChange={(e) => setDoc({ ...doc, file: e.target.files?.[0] ?? null })}
                  />
                </Field>
                <Button
                  disabled={busy || !doc.file}
                  onClick={() =>
                    run(
                      async () => {
                        const fileId = await uploadFile(doc.file as File);
                        await api(`/students/${id}/documents`, { method: 'POST', body: { fileId, docType: doc.type } });
                      },
                      'Document upload ho gaya',
                      () => setDoc({ ...doc, file: null }),
                    )
                  }
                >
                  Upload
                </Button>
              </div>
            )}
          </Card>
        )}
      </div>

      <Modal open={!!edit} title="Profile edit" onClose={() => setEdit(null)}>
        {edit && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Naam">
                  <Input value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} />
                </Field>
              </div>
              <Field label="Phone">
                <Input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
              </Field>
              <Field label="Email">
                <Input value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
              </Field>
              <Field label="DOB">
                <Input type="date" value={edit.dob} onChange={(e) => setEdit({ ...edit, dob: e.target.value })} />
              </Field>
              <Field label="Gender">
                <Select value={edit.gender} onChange={(e) => setEdit({ ...edit, gender: e.target.value })}>
                  <option value="">-</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Address">
                  <Input value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} />
                </Field>
              </div>
            </div>
            <p className="text-xs text-muted">Student ID kabhi nahi badalti. Har badlaav audit log mein jaata hai.</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              <Button onClick={saveEdit} disabled={busy}>
                Save
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={enrollOpen} title="Naye batch mein enroll" onClose={() => setEnrollOpen(false)}>
        <div className="space-y-3">
          <Field label="Batch">
            <Select value={enrollBatch} onChange={(e) => setEnrollBatch(e.target.value)}>
              <option value="">Chunein</option>
              {batches.data
                ?.filter((b) => !st.batches.some((x) => x.id === b.id))
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branch.code} · {b.code} · {b.name} ({b.enrolledCount}
                    {b.capacity ? `/${b.capacity}` : ''})
                  </option>
                ))}
            </Select>
          </Field>
          <p className="text-xs text-muted">
            Fee plan baad mein enrollment par lagta hai (Fees page se), ya naya admission form use karein.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEnrollOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={busy || !enrollBatch}
              onClick={() =>
                run(
                  () => api('/enrollments', { method: 'POST', body: { studentId: id, batchId: enrollBatch } }),
                  'Enroll ho gaya',
                  () => {
                    setEnrollOpen(false);
                    setEnrollBatch('');
                    enr.reload();
                  },
                )
              }
            >
              Enroll
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={statusDlg}
        title={blocked ? 'Student activate karein?' : 'Student deactivate karein?'}
        message={
          blocked
            ? 'Student phir se app mein login kar payega.'
            : 'Student app mein login nahi kar payega; saare sessions band. Fee aur attendance record waise hi rahenge.'
        }
        danger={!blocked}
        busy={busy}
        onClose={() => setStatusDlg(false)}
        onConfirm={() =>
          run(
            () =>
              api(`/users/${id}/status`, {
                method: 'PATCH',
                body: {
                  status: blocked ? 'active' : 'blocked',
                  ...(statusReason.trim() ? { reason: statusReason.trim() } : {}),
                },
              }),
            blocked ? 'Activate ho gaya' : 'Deactivate ho gaya',
            () => {
              setStatusDlg(false);
              setStatusReason('');
            },
          )
        }
      >
        <Field label="Reason (optional)">
          <Input value={statusReason} onChange={(e) => setStatusReason(e.target.value)} />
        </Field>
      </ConfirmDialog>
    </>
  );
}
