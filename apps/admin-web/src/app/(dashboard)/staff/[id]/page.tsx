'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ActivityList } from '@/components/activity-list';
import { OtpDeleteDialog } from '@/components/otp-delete-dialog';
import { ConfirmDialog, Empty, Modal, Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle, Select, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { date, dateTime } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Branch, Role, StaffMember } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Assignments = {
  assignments: {
    id: string;
    current: boolean;
    fromDate: string;
    toDate: string | null;
    course: { title: string } | null;
    batch: { id: string; code: string; name: string; enrolled: number };
  }[];
  students: { id: string; userId: string; studentCode: string; fullName: string; batchCode: string }[];
};
type StaffAtt = {
  summary: { present: number; late: number; flagged: number };
  records: {
    id: string;
    date: string;
    checkIn: string;
    checkOut: string | null;
    late: boolean;
    verdict: string;
    riskFlags: string[];
  }[];
};
const TYPE: Record<string, string> = {
  branch_admin: 'Branch Admin',
  trainer: 'Trainer',
  accountant: 'Accountant',
};

export default function StaffDetailPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<'profile' | 'batches' | 'attendance' | 'permissions' | 'activity' | 'changes'>(
    'profile',
  );
  const [confirm, setConfirm] = useState<
    null | 'block' | 'activate' | 'reset' | 'delete' | { removeRole: string; label: string }
  >(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ fullName: string; phone: string } | null>(null);
  const [roleId, setRoleId] = useState('');
  const [roleBranch, setRoleBranch] = useState('');
  const s = useLoad(() => api<{ data: StaffMember }>(`/staff/${id}`).then((r) => r.data), [id]);
  const roles = useLoad(
    () => (can(me, 'roles.read') ? api<{ data: Role[] }>('/roles').then((r) => r.data) : Promise.resolve([] as Role[])),
    [],
  );
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const asg = useLoad(
    () =>
      tab === 'batches'
        ? api<{ data: Assignments }>(`/staff/${id}/assignments`).then((r) => r.data)
        : Promise.resolve(null),
    [tab, id],
  );
  const monthFrom = `${new Date().toISOString().slice(0, 7)}-01`;
  const att = useLoad(
    () =>
      tab === 'attendance'
        ? api<{ data: StaffAtt }>(`/attendance/staff/${id}${qs({ from: monthFrom })}`).then((r) => r.data)
        : Promise.resolve(null),
    [tab, id],
  );

  if (s.error) return <Alert>{s.error}</Alert>;
  if (!s.data) return <Skeleton rows={6} />;
  const st = s.data;
  // Admin account delete = Super Admin ke WhatsApp OTP ke saath
  const isAdmin = st.roles.some((r) => r.key === 'branch_admin' || r.key === 'super_admin');
  const self = st.id === me.user.id;
  const perms = [
    ...new Set(st.roles.flatMap((r) => roles.data?.find((x) => x.key === r.key)?.permissions ?? [])),
  ].sort();
  const assignable = (roles.data ?? []).filter((r) => ['branch_admin', 'trainer', 'accountant'].includes(r.key));

  async function run(fn: () => Promise<unknown>, ok: string): Promise<boolean> {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      setConfirm(null);
      setReason('');
      s.reload();
      return true;
    } catch (e) {
      toast((e as Error).message, 'danger');
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle title={st.fullName} />
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-muted">
        <span className="font-mono">{st.employeeCode}</span>
        <StatusChip status={st.status} />
        <span>{TYPE[st.staffType] ?? st.staffType}</span>
        <span>{st.email}</span>
        {st.phone && <span>{st.phone}</span>}
        <span>Last login: {st.lastLoginAt ? dateTime(st.lastLoginAt) : 'never'}</span>
      </div>
      {!self && (
        <div className="mb-6 flex flex-wrap gap-2">
          {can(me, 'staff.update') && (
            <Button variant="ghost" onClick={() => setEdit({ fullName: st.fullName, phone: st.phone ?? '' })}>
              Edit name
            </Button>
          )}
          {can(me, 'roles.assign') &&
            (st.status === 'blocked' ? (
              <Button variant="ghost" onClick={() => setConfirm('activate')}>
                Activate account
              </Button>
            ) : (
              <Button variant="danger" onClick={() => setConfirm('block')}>
                Deactivate / revoke access
              </Button>
            ))}
          {can(me, 'staff.update') && st.status === 'active' && (
            <Button variant="ghost" onClick={() => setConfirm('reset')}>
              Send password reset link
            </Button>
          )}
          {can(me, 'roles.assign') && (
            <Button variant="danger" onClick={() => setConfirm('delete')}>
              Delete account
            </Button>
          )}
        </div>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'profile', label: 'Roles & branch' },
          ...(st.staffType === 'trainer' ? [{ key: 'batches' as const, label: 'Batches & students' }] : []),
          ...(can(me, 'attendance.staff.read') ? [{ key: 'attendance' as const, label: 'Attendance' }] : []),
          ...(can(me, 'roles.read')
            ? [
                {
                  key: 'permissions' as const,
                  label: `Permissions (${perms.length})`,
                },
              ]
            : []),
          ...(can(me, 'audit.read')
            ? [
                { key: 'activity' as const, label: 'Actions by this user' },
                { key: 'changes' as const, label: 'Account changes' },
              ]
            : []),
        ]}
      />
      {tab === 'profile' && (
        <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
          <Card title="Assigned roles">
            <Table head={['Role', 'Branch', '']} empty={st.roles.length === 0}>
              {st.roles.map((r) => (
                <tr key={r.id}>
                  <Td>{r.name}</Td>
                  <Td>{r.branch ? `${r.branch.code} · ${r.branch.name}` : 'All branches'}</Td>
                  <Td className="text-right">
                    {can(me, 'roles.assign') && !self && (
                      <button
                        className="text-danger"
                        onClick={() =>
                          setConfirm({
                            removeRole: r.id,
                            label: `${r.name} (${r.branch?.code ?? 'all'})`,
                          })
                        }
                      >
                        Remove
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
            <p className="mt-3 text-xs text-muted">
              Joined: {date(st.joinedOn)} · Account created: {date(st.createdAt)}
              {st.subjects && ` · Subjects: ${st.subjects}`}
            </p>
          </Card>
          {can(me, 'roles.assign') && !self && (
            <Card title="Assign branch / role">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(
                    () =>
                      api(`/staff/${st.id}/roles`, {
                        method: 'POST',
                        body: { roleId, branchId: roleBranch },
                      }),
                    'Role assigned',
                  );
                }}
              >
                <Field label="Role">
                  <Select value={roleId} onChange={(e) => setRoleId(e.target.value)} required>
                    <option value="">Select</option>
                    {assignable.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Branch">
                  <Select value={roleBranch} onChange={(e) => setRoleBranch(e.target.value)} required>
                    <option value="">Select</option>
                    {branches.data?.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} · {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button type="submit" disabled={busy || !roleId || !roleBranch} className="w-full">
                  Assign
                </Button>
                <p className="text-xs text-muted">
                  To change the branch: assign the new one first, then remove the old role. The Super Admin role cannot
                  be given from here (prevents privilege escalation).
                </p>
              </form>
            </Card>
          )}
        </div>
      )}
      {tab === 'batches' && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card title="Assigned batches">
            {asg.error && <Alert>{asg.error}</Alert>}
            {!asg.data ? (
              <Skeleton />
            ) : (
              <Table head={['Batch', 'Course', 'Students', 'From', 'To']} empty={asg.data.assignments.length === 0}>
                {asg.data.assignments.map((a) => (
                  <tr key={a.id} className={a.current ? '' : 'opacity-60'}>
                    <Td>
                      <Link href={`/batches/${a.batch.id}`} className="text-indigo">
                        {a.batch.code}
                      </Link>{' '}
                      <span className="text-xs text-muted">{a.batch.name}</span>
                    </Td>
                    <Td>{a.course?.title ?? 'All'}</Td>
                    <Td>{a.batch.enrolled}</Td>
                    <Td>{date(a.fromDate)}</Td>
                    <Td>{a.toDate ? date(a.toDate) : '-'}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card title={`Students (current batches: ${asg.data?.students.length ?? 0})`}>
            {asg.data && (
              <Table head={['Student', 'ID', 'Batch']} empty={asg.data.students.length === 0}>
                {asg.data.students.map((x) => (
                  <tr key={`${x.userId}-${x.batchCode}`}>
                    <Td>
                      <Link href={`/students/${x.userId}`} className="text-indigo">
                        {x.fullName}
                      </Link>
                    </Td>
                    <Td className="font-mono text-xs">{x.studentCode}</Td>
                    <Td>{x.batchCode}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      )}
      {tab === 'attendance' && (
        <Card title="Attendance this month">
          {att.error && <Alert>{att.error}</Alert>}
          {!att.data ? (
            !att.error && <Skeleton />
          ) : att.data.records.length === 0 ? (
            <Empty text="No check-ins this month" />
          ) : (
            <>
              <p className="mb-3 text-sm text-muted">
                {att.data.summary.present} days present · {att.data.summary.late} late · {att.data.summary.flagged}{' '}
                flagged
              </p>
              <Table head={['Date', 'In', 'Out', 'Late', 'Verdict / flags']}>
                {att.data.records.map((r) => (
                  <tr key={r.id}>
                    <Td>{date(r.date)}</Td>
                    <Td>{r.checkIn}</Td>
                    <Td>{r.checkOut ?? '-'}</Td>
                    <Td>{r.late ? <span className="text-warning">Late</span> : '-'}</Td>
                    <Td className="text-xs">
                      {r.verdict} {r.riskFlags.join(', ')}
                    </Td>
                  </tr>
                ))}
              </Table>
            </>
          )}
        </Card>
      )}
      {tab === 'permissions' && (
        <Card title="Effective permissions (from roles)">
          <div className="flex flex-wrap gap-2">
            {perms.map((p) => (
              <span key={p} className="rounded-md bg-pearl px-2 py-1 font-mono text-xs">
                {p}
              </span>
            ))}
          </div>
        </Card>
      )}
      {tab === 'activity' && (
        <Card title="Actions by this user">
          <ActivityList filters={{ actorUserId: st.id }} />
        </Card>
      )}
      {tab === 'changes' && (
        <Card title="Changes to this account">
          <ActivityList filters={{ entityId: st.id }} />
        </Card>
      )}

      <ConfirmDialog
        open={confirm === 'block'}
        title="Revoke access?"
        message="The account will be blocked and logged out of all devices immediately."
        danger
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          run(
            () =>
              api(`/staff/${st.id}/status`, {
                method: 'PATCH',
                body: {
                  status: 'blocked',
                  ...(reason.trim() ? { reason: reason.trim() } : {}),
                },
              }),
            'Account blocked',
          )
        }
      >
        <Field label="Reason (saved in the audit log)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        </Field>
      </ConfirmDialog>
      {isAdmin ? (
        <OtpDeleteDialog
          open={confirm === 'delete'}
          title="Delete admin account permanently?"
          message={`${st.fullName} will be logged out everywhere and can never log in again. The account disappears from all lists and the email/phone can be used for a new account. Past records (fees, attendance, activity) are kept. This cannot be undone.`}
          otpPath={`/staff/${st.id}/delete-otp`}
          onClose={() => setConfirm(null)}
          onDelete={async (otp) => {
            await api(`/staff/${st.id}${qs({ reason: reason.trim() || undefined })}`, {
              method: 'DELETE',
              body: { otp },
            });
            toast('Account deleted');
            router.replace('/staff');
          }}
        >
          <Field label="Reason (saved in the audit log)">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </Field>
        </OtpDeleteDialog>
      ) : (
        <ConfirmDialog
          open={confirm === 'delete'}
          title="Delete account permanently?"
          message={`${st.fullName} will be logged out everywhere and can never log in again. The account disappears from all lists and the email/phone can be used for a new account. Past records (fees, attendance, activity) are kept. This cannot be undone.`}
          danger
          busy={busy}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            setBusy(true);
            try {
              await api(`/staff/${st.id}${qs({ reason: reason.trim() || undefined })}`, { method: 'DELETE' });
              toast('Account deleted');
              router.replace('/staff');
            } catch (e) {
              toast((e as Error).message, 'danger');
              setBusy(false);
            }
          }}
        >
          <Field label="Reason (saved in the audit log)">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </Field>
        </ConfirmDialog>
      )}
      <ConfirmDialog
        open={confirm === 'activate'}
        title="Activate account?"
        message="The user will be able to log in again."
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          run(
            () =>
              api(`/staff/${st.id}/status`, {
                method: 'PATCH',
                body: { status: 'active' },
              }),
            'Account activated',
          )
        }
      />
      <ConfirmDialog
        open={confirm === 'reset'}
        title="Send reset link?"
        message={`A link will be sent to ${st.email ?? st.phone} (valid for 15 minutes). You will never see the password.`}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          run(
            () => api<{ data: { channel: string } }>(`/staff/${st.id}/password-reset`, { method: 'POST' }),
            'Reset link sent',
          )
        }
      />
      <ConfirmDialog
        open={typeof confirm === 'object' && confirm !== null}
        title="Remove role?"
        message={
          typeof confirm === 'object' && confirm
            ? `${confirm.label} will be removed. The user loses access to that branch.`
            : ''
        }
        danger
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          typeof confirm === 'object' && confirm
            ? run(
                () =>
                  api(`/staff/${st.id}/roles/${confirm.removeRole}`, {
                    method: 'DELETE',
                  }),
                'Role removed',
              )
            : undefined
        }
      />
      <Modal open={!!edit} title="Edit details" onClose={() => setEdit(null)}>
        {edit && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const body: Record<string, string> = {};
              if (edit.fullName.trim() !== st.fullName) body.fullName = edit.fullName.trim();
              if (edit.phone.trim() && edit.phone.trim() !== (st.phone ?? '')) body.phone = edit.phone.trim();
              if (!Object.keys(body).length) return setEdit(null);
              void run(() => api(`/staff/${st.id}`, { method: 'PATCH', body }), 'Details updated').then(
                (done) => done && setEdit(null),
              );
            }}
          >
            <Field label="Full name" hint="Shown in the panel and in all records">
              <Input
                value={edit.fullName}
                onChange={(e) => setEdit({ ...edit, fullName: e.target.value })}
                required
                minLength={2}
                maxLength={120}
              />
            </Field>
            <Field label="Phone">
              <Input
                value={edit.phone}
                onChange={(e) => setEdit({ ...edit, phone: e.target.value })}
                inputMode="tel"
                maxLength={16}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                Save
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
