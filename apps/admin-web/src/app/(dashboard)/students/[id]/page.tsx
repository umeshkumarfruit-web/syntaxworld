'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog, Empty, Modal, Skeleton, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, Money, PageTitle, Select, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged } from '@/lib/api';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Batch, FeeAccountDetail } from '@/lib/types';
import { useLoad } from '@/lib/use-load';
import { StudentPhoto } from '@/components/student-photo';
import { type StudentDoc, StudentDocuments } from '@/components/student-documents';

type StudentDetail = {
  id: string;
  studentCode: string;
  fullName: string;
  photoFileId: string | null;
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
  documents?: StudentDoc[];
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
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgeCode, setPurgeCode] = useState('');
  const [setupFor, setSetupFor] = useState<Enrollment | null>(null);
  const router = useRouter();
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrollBatch, setEnrollBatch] = useState('');
  const [pwReset, setPwReset] = useState<'confirm' | { temporaryPassword: string; loginWith: string | null } | null>(
    null,
  );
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
      'Profile updated (before/after saved in audit)',
      () => setEdit(null),
    );
  }

  return (
    <>
      <PageTitle
        title={st.fullName}
        action={
          <div className="flex flex-wrap gap-2">
            <Link href={`/students/${id}/id-card`}>
              <Button variant="ghost">ID card</Button>
            </Link>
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
            {can(me, 'students.update') && !blocked && (
              <Button variant="ghost" onClick={() => setPwReset('confirm')}>
                Reset app password
              </Button>
            )}
            {can(me, 'enrollments.create') && (
              <Button variant="ghost" onClick={() => setEnrollOpen(true)}>
                Enroll in batch
              </Button>
            )}
            {can(me, 'staff.block') && can(me, 'students.update') && (
              <Button variant={blocked ? 'primary' : 'danger'} onClick={() => setStatusDlg(true)}>
                {blocked ? 'Activate' : 'Deactivate'}
              </Button>
            )}
            {can(me, 'students.purge') && (
              <Button variant="danger" onClick={() => setPurgeOpen(true)}>
                Delete permanently
              </Button>
            )}
          </div>
        }
      />
      <div className="mb-6 flex items-center gap-4">
        <StudentPhoto fileId={st.photoFileId} name={st.fullName} size="md" />
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
          <span className="font-mono">{st.studentCode}</span>
          <StatusChip status={st.status} />
          <span>
            {st.homeBranch.code} · {st.homeBranch.name}
          </span>
          <span>Registered: {date(st.createdAt)}</span>
          {!st.photoFileId && (
            <span className="text-warning">No photo - upload one under Documents (Passport photo)</span>
          )}
        </div>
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
            <dd>{st.lastLoginAt ? date(st.lastLoginAt) : 'Never'}</dd>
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
            <Table head={['Batch', 'Enrolled', 'Status', 'Fee balance']} empty={enr.data.length === 0}>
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
                      <Link href={`/fees/${e.feeAccount.id}`} className="text-indigo">
                        <Money v={e.feeAccount.balanceAmount} />
                      </Link>
                    ) : e.status === 'active' && can(me, 'fees.reschedule') ? (
                      <button className="text-xs font-medium text-indigo" onClick={() => setSetupFor(e)}>
                        Set up fees / EMI
                      </button>
                    ) : (
                      <span className="text-xs text-muted">no plan</span>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : st.batches.length === 0 ? (
            <Empty text="No active enrollments" />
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
            <Empty text="You do not have permission to view attendance" />
          ) : att.error ? (
            <Alert>{att.error}</Alert>
          ) : !att.data ? (
            <Skeleton />
          ) : att.data.summary.total === 0 ? (
            <Empty text="No attendance records yet" />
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
              <Table head={['Date', 'Batch', 'Status']}>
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

        {setupFor && (
          <SetupFees
            enrollment={setupFor}
            onClose={() => setSetupFor(null)}
            onDone={(accountId) => {
              setSetupFor(null);
              toast('Fee account and EMI schedule created');
              enr.reload();
              fees.reload();
              router.push(`/fees/${accountId}`);
            }}
          />
        )}

        {fees.data && (
          <Card title="Fee summary & statement">
            {fees.data.length > 0 && (
              <div className="mb-4 grid grid-cols-3 gap-3 text-sm">
                <div>
                  <div className="text-xs text-muted">Total fees</div>
                  <Money v={sumMoney(fees.data.map((a) => a.netAmount))} />
                </div>
                <div>
                  <div className="text-xs text-muted">Paid</div>
                  <span className="text-success">
                    <Money v={sumMoney(fees.data.map((a) => a.paidAmount))} />
                  </span>
                </div>
                <div>
                  <div className="text-xs text-muted">Pending</div>
                  <span className="font-semibold text-danger">
                    <Money v={sumMoney(fees.data.map((a) => a.balanceAmount))} />
                  </span>
                </div>
              </div>
            )}
            <Table head={['Batch', 'Net', 'Paid', 'Balance', 'Status', '']} empty={fees.data.length === 0}>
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
                      {a.status === 'open' && can(me, 'fees.collect') ? 'Statement / collect' : 'Statement'}
                    </Link>
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        )}

        {st.documents !== undefined && (
          <Card title="Documents (verification)">
            <StudentDocuments
              studentId={id}
              docs={st.documents}
              canManage={can(me, 'students.documents')}
              canUpload={can(me, 'files.upload')}
              onChanged={s.reload}
            />
          </Card>
        )}
      </div>

      <ConfirmDialog
        open={pwReset === 'confirm'}
        title="Reset app password?"
        message={`A new temporary password will be created for ${st.fullName}. The old password stops working and the student is logged out of the app.`}
        confirmLabel="Reset password"
        busy={busy}
        onClose={() => setPwReset(null)}
        onConfirm={async () => {
          setBusy(true);
          try {
            const r = await api<{ data: { temporaryPassword: string; loginWith: string | null } }>(
              `/students/${id}/password-reset`,
              { method: 'POST' },
            );
            setPwReset(r.data);
          } catch (e) {
            toast((e as Error).message, 'danger');
            setPwReset(null);
          } finally {
            setBusy(false);
          }
        }}
      />
      <Modal open={!!pwReset && pwReset !== 'confirm'} title="New app password" onClose={() => setPwReset(null)}>
        {pwReset && pwReset !== 'confirm' && (
          <div className="space-y-3 text-sm">
            <Alert tone="success">
              Temporary password (shown only once):{' '}
              <span className="select-all font-mono text-base font-semibold">{pwReset.temporaryPassword}</span>
            </Alert>
            <p className="text-muted">
              Give it to the student in person. They log in with{' '}
              <b className="text-ink">{pwReset.loginWith ?? 'their phone / email'}</b> and this password, then can
              change it from Profile → Change password.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => void navigator.clipboard?.writeText(pwReset.temporaryPassword)}>
                Copy
              </Button>
              <Button onClick={() => setPwReset(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!edit} title="Edit profile" onClose={() => setEdit(null)}>
        {edit && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Name">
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
            <p className="text-xs text-muted">
              The Student ID never changes. Every change is recorded in the audit log.
            </p>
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

      <Modal open={enrollOpen} title="Enroll in a new batch" onClose={() => setEnrollOpen(false)}>
        <div className="space-y-3">
          <Field label="Batch">
            <Select value={enrollBatch} onChange={(e) => setEnrollBatch(e.target.value)}>
              <option value="">Select</option>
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
            Attach a fee plan to the enrollment later (from the Fees page), or use the new admission form.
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
                  'Enrolled',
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
        title={blocked ? 'Activate student?' : 'Deactivate student?'}
        message={
          blocked
            ? 'The student will be able to log in to the app again.'
            : 'The student will not be able to log in to the app; all sessions end. Fee and attendance records stay as they are.'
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
            blocked ? 'Activated' : 'Deactivated',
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
      <ConfirmDialog
        open={purgeOpen}
        title="Delete student permanently?"
        message={
          <>
            This cannot be undone. Login, profile, guardians, documents, attendance, tests, assignments and certificates
            of <b>{st.fullName}</b> will be deleted forever. If the student has paid any fee, the payment and receipt
            records are kept for accounts under the name &quot;Deleted student&quot;.
          </>
        }
        confirmLabel="Delete forever"
        danger
        busy={busy || purgeCode.trim().toUpperCase() !== st.studentCode.toUpperCase()}
        onClose={() => {
          setPurgeOpen(false);
          setPurgeCode('');
        }}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api(`/students/${id}/purge`, { method: 'POST', body: { confirmCode: purgeCode.trim() } });
            toast(`${st.studentCode} deleted permanently`);
            router.replace('/students');
          } catch (e) {
            toast((e as Error).message, 'danger');
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={`Type ${st.studentCode} to confirm`}>
          <Input value={purgeCode} onChange={(e) => setPurgeCode(e.target.value)} autoComplete="off" />
        </Field>
      </ConfirmDialog>
    </>
  );
}

type PlanRow = { id: string; name: string; totalAmount: string; installmentCount: number; courseId?: string };

/** Enrollment bina fee plan ke: plan chuno -> fee account + EMI schedule (offline collect + app pay) */
function SetupFees({
  enrollment,
  onClose,
  onDone,
}: {
  enrollment: Enrollment;
  onClose: () => void;
  onDone: (accountId: string) => void;
}) {
  const [planId, setPlanId] = useState('');
  const [from, setFrom] = useState(enrollment.enrolledOn.slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const plans = useLoad(async () => {
    const b = await api<{ data: Batch }>(`/batches/${enrollment.batch.id}`).then((r) => r.data);
    const lists = await Promise.all(
      b.courses.map((c) =>
        api<Paged<PlanRow>>(`/fee-plans?courseId=${c.id}&isActive=true&pageSize=50`).then((r) =>
          r.data.map((p) => ({ ...p, course: c.title })),
        ),
      ),
    );
    return lists.flat();
  }, [enrollment.batch.id]);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ data: Enrollment }>(`/enrollments/${enrollment.id}/fee-account`, {
        method: 'POST',
        body: { feePlanId: planId, ...(from ? { scheduleFrom: from } : {}) },
      });
      if (r.data.feeAccount) onDone(r.data.feeAccount.id);
      else onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open title={`Set up fees: ${enrollment.batch.code}`} onClose={onClose}>
      <p className="mb-3 text-sm text-muted">
        Choose the full-payment or EMI plan. The installments appear in the student app (Pay now by UPI) and you
        can collect cash / UPI at the counter from the statement page.
      </p>
      {err && <Alert>{err}</Alert>}
      {plans.error && <Alert>{plans.error}</Alert>}
      {!plans.data ? (
        <Skeleton />
      ) : plans.data.length === 0 ? (
        <Alert>
          This course has no active fee plan yet. Create one in{' '}
          <Link href="/courses" className="text-indigo underline">
            Courses → Fee plans
          </Link>{' '}
          (for example Full payment, or 3 EMI) and come back.
        </Alert>
      ) : (
        <div className="space-y-3">
          <Field label="Fee plan">
            <Select value={planId} onChange={(e) => setPlanId(e.target.value)} required>
              <option value="">Select plan</option>
              {plans.data.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · ₹{p.totalAmount} ({p.installmentCount} installment{p.installmentCount === 1 ? '' : 's'})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="EMI dates start from">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={busy || !planId} onClick={save}>
          Create fee account
        </Button>
      </div>
    </Modal>
  );
}

/** Rupee strings ("1200.50") ko paise mein jod kar wapas string (float galti nahi) */
function sumMoney(values: (string | null | undefined)[]): string {
  const paise = values.reduce((t, v) => t + Math.round(Number(v ?? 0) * 100), 0);
  return (paise / 100).toFixed(2);
}
