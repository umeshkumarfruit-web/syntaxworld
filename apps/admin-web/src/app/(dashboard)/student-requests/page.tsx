'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Modal, Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Money,
  PageTitle,
  Pager,
  Select,
  StatusChip,
  Table,
  Td,
} from '@/components/ui';
import { StudentCell } from '@/components/student-photo';
import { api, type Paged, qs } from '@/lib/api';
import { date, dateTime } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Batch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Ref = { id: string; code: string; name: string };
type Student = { userId: string; studentCode: string; fullName: string; photoFileId?: string | null };
type Admission = {
  id: string;
  status: string;
  note: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  branch: Ref;
  course: { id: string; code: string; title: string };
  batch: Ref | null;
  student: Student;
};
type Correction = {
  id: string;
  status: string;
  currentStatus: string;
  requestedStatus: string;
  reason: string;
  decisionNote: string | null;
  createdAt: string;
  branch: Ref;
  session: { id: string; date: string; startsAt: string; batch: Ref };
  student: Student;
};
type FeePlan = { id: string; name: string; totalAmount: string; installmentCount: number };
type Tab = 'admissions' | 'corrections';
const STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];

export default function StudentRequestsPage() {
  const me = useMe();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>(can(me, 'enrollments.read') ? 'admissions' : 'corrections');
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [approve, setApprove] = useState<Admission | null>(null);
  const [reject, setReject] = useState<{ kind: Tab; id: string; who: string } | null>(null);
  const [rejectNote, setRejectNote] = useState('');

  const path = tab === 'admissions' ? '/admission-requests' : '/attendance-correction-requests';
  const list = useLoad(
    () => api<Paged<Admission | Correction>>(`${path}${qs({ status: status || undefined, page, pageSize: 20 })}`),
    [path, status, page],
  );

  const run = async (fn: () => Promise<unknown>, ok: string, after?: () => void) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      after?.();
      list.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const tabs = [
    ...(can(me, 'enrollments.read') ? [{ key: 'admissions' as const, label: 'Admission requests' }] : []),
    ...(can(me, 'attendance.read') ? [{ key: 'corrections' as const, label: 'Attendance corrections' }] : []),
  ];

  return (
    <>
      <PageTitle title="Student requests" />
      <Tabs
        tabs={tabs}
        value={tab}
        onChange={(t) => {
          setTab(t);
          setPage(1);
        }}
      />
      <Card>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Field label="Status">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s[0].toUpperCase() + s.slice(1)}
                </option>
              ))}
            </Select>
          </Field>
          <p className="pb-2 text-xs text-muted">
            Requests come from the Syntax World Student app. Nothing changes until you approve.
          </p>
        </div>
        {list.error && <Alert>{list.error}</Alert>}
        {!list.data ? (
          <Skeleton />
        ) : tab === 'admissions' ? (
          <Table
            head={['Requested', 'Student', 'Course', 'Preferred batch', 'Note', 'Status', '']}
            empty={list.data.data.length === 0}
          >
            {(list.data.data as Admission[]).map((r) => (
              <tr key={r.id}>
                <Td>{dateTime(r.createdAt)}</Td>
                <Td>
                  <StudentCell
                    name={r.student.fullName}
                    code={r.student.studentCode}
                    photoFileId={r.student.photoFileId}
                    href={`/students/${r.student.userId}`}
                  />
                </Td>
                <Td>{r.course.title}</Td>
                <Td>{r.batch ? `${r.batch.code} · ${r.batch.name}` : <span className="text-muted">Any</span>}</Td>
                <Td className="max-w-56 text-xs">{r.note ?? '—'}</Td>
                <Td>
                  <StatusChip status={r.status} />
                  {r.decisionNote && <div className="mt-1 text-xs text-muted">{r.decisionNote}</div>}
                </Td>
                <Td className="whitespace-nowrap text-right">
                  {r.status === 'pending' && can(me, 'enrollments.create') && (
                    <>
                      <button className="mr-3 text-xs font-medium text-indigo" onClick={() => setApprove(r)}>
                        Approve
                      </button>
                      <button
                        className="text-xs text-danger"
                        onClick={() => setReject({ kind: 'admissions', id: r.id, who: r.student.fullName })}
                      >
                        Reject
                      </button>
                    </>
                  )}
                  {r.status === 'approved' && (
                    <Link className="text-xs font-medium text-indigo" href={`/students/${r.student.userId}/id-card`}>
                      ID card
                    </Link>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <Table
            head={['Requested', 'Student', 'Class', 'Change', 'Reason', 'Status', '']}
            empty={list.data.data.length === 0}
          >
            {(list.data.data as Correction[]).map((r) => (
              <tr key={r.id}>
                <Td>{dateTime(r.createdAt)}</Td>
                <Td>
                  <StudentCell
                    name={r.student.fullName}
                    code={r.student.studentCode}
                    photoFileId={r.student.photoFileId}
                    href={`/students/${r.student.userId}`}
                  />
                </Td>
                <Td>
                  {date(r.session.date)} {r.session.startsAt}
                  <div className="text-xs text-muted">{r.session.batch.name}</div>
                </Td>
                <Td className="capitalize">
                  {r.currentStatus} → <b>{r.requestedStatus}</b>
                </Td>
                <Td className="max-w-64 text-xs">{r.reason}</Td>
                <Td>
                  <StatusChip status={r.status} />
                  {r.decisionNote && <div className="mt-1 text-xs text-muted">{r.decisionNote}</div>}
                </Td>
                <Td className="whitespace-nowrap text-right">
                  {r.status === 'pending' && can(me, 'attendance.correct') && (
                    <>
                      <button
                        className="mr-3 text-xs font-medium text-indigo"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () => api(`/attendance-correction-requests/${r.id}/approve`, { method: 'POST', body: {} }),
                            'Attendance corrected (history kept)',
                          )
                        }
                      >
                        Approve
                      </button>
                      <button
                        className="text-xs text-danger"
                        onClick={() => setReject({ kind: 'corrections', id: r.id, who: r.student.fullName })}
                      >
                        Reject
                      </button>
                    </>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
        {list.data && <Pager page={page} pageSize={20} total={list.data.meta.total} onPage={setPage} />}
      </Card>

      {approve && (
        <ApproveAdmission
          req={approve}
          busy={busy}
          onClose={() => setApprove(null)}
          onApprove={(body) =>
            run(
              () => api(`/admission-requests/${approve.id}/approve`, { method: 'POST', body }),
              'Admission approved - student enrolled',
              () => setApprove(null),
            )
          }
        />
      )}
      <Modal open={!!reject} title="Reject request?" onClose={() => setReject(null)}>
        <p className="mb-3 text-sm text-muted">The reason is shown to {reject?.who} in the app.</p>
        <Field label="Reason">
          <Input value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} minLength={3} maxLength={300} />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setReject(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={busy || rejectNote.trim().length < 3}
            onClick={() =>
              reject &&
              run(
                () =>
                  api(
                    `${reject.kind === 'admissions' ? '/admission-requests' : '/attendance-correction-requests'}/${reject.id}/reject`,
                    { method: 'POST', body: { note: rejectNote.trim() } },
                  ),
                'Request rejected',
                () => {
                  setReject(null);
                  setRejectNote('');
                },
              )
            }
          >
            Reject
          </Button>
        </div>
      </Modal>
    </>
  );
}

function ApproveAdmission({
  req,
  busy,
  onClose,
  onApprove,
}: {
  req: Admission;
  busy: boolean;
  onClose: () => void;
  onApprove: (body: { batchId: string; feePlanId: string }) => void;
}) {
  const [batchId, setBatchId] = useState(req.batch?.id ?? '');
  const [feePlanId, setFeePlanId] = useState('');
  const batches = useLoad(
    () =>
      api<Paged<Batch>>(`/batches${qs({ courseId: req.course.id, pageSize: 100 })}`).then((r) =>
        r.data.filter((b) => ['upcoming', 'running'].includes(b.status)),
      ),
    [req.course.id],
  );
  const plans = useLoad(
    () =>
      api<Paged<FeePlan>>(`/fee-plans${qs({ courseId: req.course.id, isActive: true, pageSize: 50 })}`).then(
        (r) => r.data,
      ),
    [req.course.id],
  );
  return (
    <Modal open title={`Approve admission: ${req.student.fullName}`} onClose={onClose}>
      <p className="mb-3 text-sm text-muted">
        {req.course.title} · Student ID <span className="font-mono">{req.student.studentCode}</span>
      </p>
      <div className="space-y-3">
        <Field label="Batch">
          <Select value={batchId} onChange={(e) => setBatchId(e.target.value)} required>
            <option value="">Select batch</option>
            {batches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name} ({b.status})
              </option>
            ))}
          </Select>
        </Field>
        {batches.data && batches.data.length === 0 && (
          <Alert>
            No upcoming or running batch teaches {req.course.title}. Create one in{' '}
            <Link href="/batches" className="underline">
              Batches
            </Link>{' '}
            (add this course to it), then approve. A student who already studies another course can join a new
            batch for this course.
          </Alert>
        )}
        <Field label="Fee plan (required)" hint="Creates the fee account and EMI schedule. Collect payments from Fees & EMI.">
          <Select value={feePlanId} onChange={(e) => setFeePlanId(e.target.value)}>
            <option value="">Select fee plan</option>
            {plans.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · ₹{p.totalAmount} ({p.installmentCount} installments)
              </option>
            ))}
          </Select>
        </Field>
        {plans.data && plans.data.length === 0 && (
          <Alert>
            This course has no fee plan, so no EMI or fee account can be made. Create one in{' '}
            <Link href="/courses" className="underline">
              Courses → Fee plans
            </Link>{' '}
            first (Full payment / 3 EMI). The request can be approved only after a fee plan is chosen.
          </Alert>
        )}
        {plans.data && plans.data.length > 0 && !feePlanId && (
          <p className="text-xs text-warning">
            Choose a fee plan to approve. A request cannot be approved without one.
          </p>
        )}
        {feePlanId && (
          <p className="text-xs text-muted">
            Total: <Money v={plans.data?.find((p) => p.id === feePlanId)?.totalAmount} />
          </p>
        )}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={busy || !batchId || !feePlanId} onClick={() => onApprove({ batchId, feePlanId })}>
          Approve & enroll
        </Button>
      </div>
    </Modal>
  );
}
