'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ActivityList } from '@/components/activity-list';
import { ConfirmDialog, Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle, Select, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged } from '@/lib/api';
import { date, dateTime } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Branch, Role, StaffMember } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

export default function StaffDetailPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const toast = useToast();
  const [tab, setTab] = useState<'profile' | 'permissions' | 'activity' | 'changes'>('profile');
  const [confirm, setConfirm] = useState<null | 'block' | 'activate' | 'reset' | { removeRole: string; label: string }>(
    null,
  );
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [roleId, setRoleId] = useState('');
  const [roleBranch, setRoleBranch] = useState('');
  const s = useLoad(() => api<{ data: StaffMember }>(`/staff/${id}`).then((r) => r.data), [id]);
  const roles = useLoad(
    () => (can(me, 'roles.read') ? api<{ data: Role[] }>('/roles').then((r) => r.data) : Promise.resolve([] as Role[])),
    [],
  );
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);

  if (s.error) return <Alert>{s.error}</Alert>;
  if (!s.data) return <Skeleton rows={6} />;
  const st = s.data;
  const self = st.id === me.user.id;
  const perms = [
    ...new Set(st.roles.flatMap((r) => roles.data?.find((x) => x.key === r.key)?.permissions ?? [])),
  ].sort();
  const assignable = (roles.data ?? []).filter((r) => r.key === 'branch_admin' || r.key === 'trainer');

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      setConfirm(null);
      setReason('');
      s.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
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
        <span>{st.staffType === 'branch_admin' ? 'Branch Admin' : 'Trainer'}</span>
        <span>{st.email}</span>
        {st.phone && <span>{st.phone}</span>}
        <span>Last login: {st.lastLoginAt ? dateTime(st.lastLoginAt) : 'kabhi nahi'}</span>
      </div>
      {!self && (
        <div className="mb-6 flex flex-wrap gap-2">
          {can(me, 'staff.block') &&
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
              Password reset link bhejein
            </Button>
          )}
        </div>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'profile', label: 'Roles & branch' },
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
                { key: 'activity' as const, label: 'Inhone kya kiya' },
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
                  <Td>{r.branch ? `${r.branch.code} · ${r.branch.name}` : 'Saari branches'}</Td>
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
                        Hatayein
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
            <p className="mt-3 text-xs text-muted">
              Joined: {date(st.joinedOn)} · Account bana: {date(st.createdAt)}
              {st.subjects && ` · Subjects: ${st.subjects}`}
            </p>
          </Card>
          {can(me, 'roles.assign') && !self && (
            <Card title="Branch / role assign karein">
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
                    'Role assign ho gaya',
                  );
                }}
              >
                <Field label="Role">
                  <Select value={roleId} onChange={(e) => setRoleId(e.target.value)} required>
                    <option value="">Chunein</option>
                    {assignable.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Branch">
                  <Select value={roleBranch} onChange={(e) => setRoleBranch(e.target.value)} required>
                    <option value="">Chunein</option>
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
                  Branch badalni ho: pehle naya assign karein, phir purana role hatayein. Super Admin role yahan se nahi
                  diya jaata (privilege escalation se bachav).
                </p>
              </form>
            </Card>
          )}
        </div>
      )}
      {tab === 'permissions' && (
        <Card title="Effective permissions (roles se)">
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
        <Card title="Is user ke actions">
          <ActivityList filters={{ actorUserId: st.id }} />
        </Card>
      )}
      {tab === 'changes' && (
        <Card title="Is account par hue changes">
          <ActivityList filters={{ entityId: st.id }} />
        </Card>
      )}

      <ConfirmDialog
        open={confirm === 'block'}
        title="Access revoke karein?"
        message="Account block ho jayega aur saare devices se turant logout ho jayega."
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
            'Account block ho gaya',
          )
        }
      >
        <Field label="Reason (audit log mein jayega)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        </Field>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'activate'}
        title="Account activate karein?"
        message="User phir se login kar payega."
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          run(
            () =>
              api(`/staff/${st.id}/status`, {
                method: 'PATCH',
                body: { status: 'active' },
              }),
            'Account active ho gaya',
          )
        }
      />
      <ConfirmDialog
        open={confirm === 'reset'}
        title="Reset link bhejein?"
        message={`Link ${st.email ?? st.phone} par jayega (15 minute valid). Password aapko kabhi nahi dikhega.`}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          run(
            () => api<{ data: { channel: string } }>(`/staff/${st.id}/password-reset`, { method: 'POST' }),
            'Reset link bhej diya',
          )
        }
      />
      <ConfirmDialog
        open={typeof confirm === 'object' && confirm !== null}
        title="Role hatayein?"
        message={
          typeof confirm === 'object' && confirm
            ? `${confirm.label} hat jayega. User ka us branch ka access khatam.`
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
                'Role hat gaya',
              )
            : undefined
        }
      />
    </>
  );
}
