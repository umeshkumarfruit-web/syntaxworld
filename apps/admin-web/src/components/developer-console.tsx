'use client';

import { useState } from 'react';
import { AttendanceZones } from '@/components/attendance-zones';
import { Alert, Button, Card, Field, Input, PageTitle, StatCard, StatusChip, Table, Td } from '@/components/ui';
import { ConfirmDialog, Empty, Modal, Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import { useLoad } from '@/lib/use-load';

type Branch = { id: string; code: string; name: string; deleted: boolean };
type Admin = {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  roles: { key: 'super_admin' | 'branch_admin'; branch: Branch | null }[];
  lastLoginAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
  deletedAt: string | null;
  fromSnapshot: boolean;
};
type BranchRow = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  deletedAt: string | null;
  students: number;
  batches: number;
  admins: number;
};
type Activity = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  actor: string;
  createdAt: string;
};
type Creds = { email: string | null; phone: string | null; password: string; generated: boolean };
type TabKey = 'super' | 'branch' | 'branches' | 'zones' | 'trash' | 'activity';

const ACTION_LABEL: Record<string, string> = {
  'developer.admin.created': 'Super Admin created',
  'developer.admin.login_changed': 'Login changed',
  'developer.admin.password_set': 'New password set',
  'developer.admin.status_changed': 'Login on/off',
  'developer.admin.deleted': 'Admin moved to Trash',
  'developer.admin.restored': 'Admin recovered',
  'developer.admin.purged': 'Admin deleted forever',
  'developer.branch.deleted': 'Branch moved to Trash',
  'developer.branch.restored': 'Branch recovered',
  'developer.branch.purged': 'Branch deleted forever',
  'user.deleted': 'Staff deleted (Super Admin, OTP)',
  'branch.deleted': 'Branch deleted (Super Admin, OTP)',
};

const roleText = (a: Admin) =>
  a.roles.map((r) => (r.key === 'super_admin' ? 'Super Admin' : `Branch Admin · ${r.branch?.code ?? '?'}`)).join(', ');

function CopyRow({ label, value }: { label: string; value: string }) {
  const toast = useToast();
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-pearl px-3 py-2">
      <div className="min-w-0">
        <div className="text-xs text-muted">{label}</div>
        <div className="truncate font-mono text-sm">{value}</div>
      </div>
      <Button
        variant="ghost"
        className="shrink-0 px-3 py-1"
        onClick={() =>
          navigator.clipboard
            .writeText(value)
            .then(() => toast('Copied'))
            .catch(() => toast('Copy failed', 'danger'))
        }
      >
        Copy
      </Button>
    </div>
  );
}

/** Developer console (alag /dev panel mein dikhta hai) */
export function DeveloperConsole() {
  const me = useMe();
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('super');
  const admins = useLoad(() => api<{ data: Admin[] }>('/developer/admins').then((r) => r.data), []);
  const branches = useLoad(() => api<{ data: BranchRow[] }>('/developer/branches').then((r) => r.data), []);
  const activity = useLoad(
    () =>
      tab === 'activity' ? api<{ data: Activity[] }>('/developer/activity').then((r) => r.data) : Promise.resolve(null),
    [tab],
  );

  const [editing, setEditing] = useState<Admin | null>(null);
  const [form, setForm] = useState({ email: '', phone: '', fullName: '' });
  const [pwFor, setPwFor] = useState<Admin | null>(null);
  const [manualPw, setManualPw] = useState('');
  const [creds, setCreds] = useState<Creds | null>(null);
  const [creating, setCreating] = useState(false);
  const [newSa, setNewSa] = useState({ email: '', phone: '', password: '' });
  const [confirm, setConfirm] = useState<{
    title: string;
    message: string;
    label: string;
    danger?: boolean;
    typeDelete?: boolean;
    run: () => Promise<unknown>;
  } | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (!can(me, 'developer.console')) return <Alert>This page is only for the developer account.</Alert>;

  const reload = () => {
    admins.reload();
    branches.reload();
  };

  /** Action chalao: ok=true sirf jab server ne haan kaha */
  async function run<T>(fn: () => Promise<T>, ok: string): Promise<{ ok: boolean; data?: T }> {
    setBusy(true);
    setErr('');
    try {
      const data = await fn();
      toast(ok);
      reload();
      if (tab === 'activity') activity.reload();
      return { ok: true, data };
    } catch (e) {
      setErr((e as Error).message);
      return { ok: false };
    } finally {
      setBusy(false);
    }
  }

  const all = admins.data ?? [];
  const live = all.filter((a) => !a.deletedAt);
  const supers = live.filter((a) => a.roles.some((r) => r.key === 'super_admin'));
  const bas = live.filter(
    (a) => a.roles.some((r) => r.key === 'branch_admin') && !a.roles.some((r) => r.key === 'super_admin'),
  );
  const trashAdmins = all.filter((a) => a.deletedAt);
  const allBranches = branches.data ?? [];
  const liveBranches = allBranches.filter((b) => !b.deletedAt);
  const trashBranches = allBranches.filter((b) => b.deletedAt);

  function openEdit(a: Admin) {
    setErr('');
    setForm({ email: a.email ?? '', phone: a.phone ?? '', fullName: a.fullName ?? '' });
    setEditing(a);
  }

  async function saveEdit() {
    if (!editing) return;
    const body: Record<string, string> = {};
    if (form.email.trim() && form.email.trim().toLowerCase() !== (editing.email ?? '')) body.email = form.email.trim();
    if (form.phone.trim() !== (editing.phone ?? '')) body.phone = form.phone.trim();
    if (form.fullName.trim() && form.fullName.trim() !== (editing.fullName ?? '')) body.fullName = form.fullName.trim();
    if (!Object.keys(body).length) return setEditing(null);
    const r = await run(() => api(`/developer/admins/${editing.id}`, { method: 'PATCH', body }), 'Login updated');
    if (r.ok) setEditing(null);
  }

  async function setPassword(generate: boolean) {
    if (!pwFor) return;
    const r = await run(
      () =>
        api<{ data: Creds }>(`/developer/admins/${pwFor.id}/password`, {
          method: 'POST',
          body: generate ? {} : { password: manualPw },
        }),
      'New password set - admin logged out everywhere',
    );
    if (r.ok && r.data) {
      setPwFor(null);
      setManualPw('');
      setCreds(r.data.data);
    }
  }

  function openCreate() {
    setErr('');
    setNewSa({ email: '', phone: '', password: '' });
    setCreating(true);
  }

  async function createSuperAdmin() {
    const body: Record<string, string> = { email: newSa.email.trim() };
    if (newSa.phone.trim()) body.phone = newSa.phone.trim();
    if (newSa.password) body.password = newSa.password;
    const r = await run(
      () => api<{ data: Creds }>('/developer/admins', { method: 'POST', body }),
      'Super Admin created',
    );
    if (r.ok && r.data) {
      setCreating(false);
      setTab('super');
      setCreds(r.data.data);
    }
  }

  function ask(c: NonNullable<typeof confirm>) {
    setErr('');
    setTyped('');
    setConfirm(c);
  }

  const adminTable = (rows: Admin[]) =>
    admins.loading && !admins.data ? (
      <Skeleton rows={5} />
    ) : rows.length === 0 ? (
      <Empty text="No admins here" />
    ) : (
      <Table head={['Name', 'Login', 'Role', 'Status', 'Last login', '']}>
        {rows.map((a) => (
          <tr key={a.id}>
            <Td>
              <div className="font-medium">{a.fullName ?? '-'}</div>
            </Td>
            <Td>
              <div>{a.email ?? <span className="text-muted">no email</span>}</div>
              {a.phone && <div className="text-xs text-muted">{a.phone}</div>}
            </Td>
            <Td>
              {roleText(a)}
              {a.roles.some((r) => r.branch?.deleted) && (
                <div className="text-xs text-danger">Branch in Trash - login blocked</div>
              )}
            </Td>
            <Td>
              <StatusChip status={a.status} />
              {a.lockedUntil && new Date(a.lockedUntil) > new Date() && (
                <div className="text-xs text-warning">Locked (wrong passwords)</div>
              )}
            </Td>
            <Td className="whitespace-nowrap text-xs text-muted">{dateTime(a.lastLoginAt)}</Td>
            <Td>
              <div className="flex flex-wrap justify-end gap-1.5">
                <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => openEdit(a)}>
                  Edit login
                </Button>
                <Button
                  variant="ghost"
                  className="px-2.5 py-1 text-xs"
                  onClick={() => {
                    setErr('');
                    setManualPw('');
                    setPwFor(a);
                  }}
                >
                  New password
                </Button>
                <Button
                  variant="ghost"
                  className="px-2.5 py-1 text-xs"
                  onClick={() =>
                    ask({
                      title: a.status === 'active' ? 'Turn login off?' : 'Turn login on?',
                      message:
                        a.status === 'active'
                          ? `${a.email ?? a.fullName} will be logged out and cannot log in until you turn it on.`
                          : `${a.email ?? a.fullName} will be able to log in again.`,
                      label: a.status === 'active' ? 'Turn off' : 'Turn on',
                      run: () =>
                        api(`/developer/admins/${a.id}/status`, {
                          method: 'POST',
                          body: { status: a.status === 'active' ? 'blocked' : 'active' },
                        }),
                    })
                  }
                >
                  {a.status === 'active' ? 'Turn off' : 'Turn on'}
                </Button>
                <Button
                  variant="danger"
                  className="px-2.5 py-1 text-xs"
                  onClick={() =>
                    ask({
                      title: 'Delete admin panel?',
                      message: `${a.email ?? a.fullName} (${roleText(a)}) will be logged out and moved to Trash. No OTP needed. You can recover it any time from Trash.`,
                      label: 'Move to Trash',
                      danger: true,
                      run: () => api(`/developer/admins/${a.id}`, { method: 'DELETE' }),
                    })
                  }
                >
                  Delete
                </Button>
              </div>
            </Td>
          </tr>
        ))}
      </Table>
    );

  return (
    <>
      <PageTitle title="Developer console" />
      <p className="-mt-4 mb-6 text-sm text-muted">
        Manage Super Admin and Branch Admin logins. Delete works without OTP and everything goes to Trash, from where
        you can recover it. Every action is logged.
      </p>

      {(admins.error || branches.error) && <Alert>{admins.error || branches.error}</Alert>}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Super Admins" value={String(supers.length)} />
        <StatCard label="Branch Admins" value={String(bas.length)} />
        <StatCard label="Branches" value={String(liveBranches.length)} />
        <StatCard label="In Trash" value={String(trashAdmins.length + trashBranches.length)} />
      </div>

      <Card>
        <Tabs<TabKey>
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'super', label: `Super Admins (${supers.length})` },
            { key: 'branch', label: `Branch Admins (${bas.length})` },
            { key: 'branches', label: `Branches (${liveBranches.length})` },
            { key: 'zones', label: 'Attendance zones' },
            { key: 'trash', label: `Trash (${trashAdmins.length + trashBranches.length})` },
            { key: 'activity', label: 'Activity log' },
          ]}
        />

        {tab === 'super' && (
          <>
            <div className="mb-3 flex justify-end">
              <Button onClick={openCreate}>+ New Super Admin</Button>
            </div>
            {adminTable(supers)}
          </>
        )}
        {tab === 'branch' && adminTable(bas)}

        {tab === 'branches' &&
          (branches.loading && !branches.data ? (
            <Skeleton rows={4} />
          ) : liveBranches.length === 0 ? (
            <Empty text="No branches" />
          ) : (
            <Table head={['Code', 'Name', 'Admins', 'Students', 'Batches', '']}>
              {liveBranches.map((b) => (
                <tr key={b.id}>
                  <Td className="font-mono">{b.code}</Td>
                  <Td>{b.name}</Td>
                  <Td>{b.admins}</Td>
                  <Td>{b.students}</Td>
                  <Td>{b.batches}</Td>
                  <Td>
                    <div className="flex justify-end">
                      <Button
                        variant="danger"
                        className="px-2.5 py-1 text-xs"
                        onClick={() =>
                          ask({
                            title: `Delete branch ${b.code}?`,
                            message: `${b.name} goes to Trash without OTP. Its ${b.admins} branch admin(s) lose access right away. Students, fees and other data stay safe and come back when you recover the branch.`,
                            label: 'Move to Trash',
                            danger: true,
                            run: () => api(`/developer/branches/${b.id}`, { method: 'DELETE' }),
                          })
                        }
                      >
                        Delete
                      </Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </Table>
          ))}

        {tab === 'zones' && <AttendanceZones branches={liveBranches} />}

        {tab === 'trash' && (
          <div className="space-y-6">
            <div>
              <h3 className="mb-2 text-sm font-semibold">Admins</h3>
              {trashAdmins.length === 0 ? (
                <Empty text="No deleted admins" />
              ) : (
                <Table head={['Admin', 'Role', 'Deleted', '']}>
                  {trashAdmins.map((a) => (
                    <tr key={a.id}>
                      <Td>
                        <div className="font-medium">{a.fullName ?? '-'}</div>
                        <div className="text-xs text-muted">{a.email ?? a.phone ?? 'no login'}</div>
                        {a.fromSnapshot && (
                          <div className="text-xs text-muted">
                            Deleted from Staff page - login is restored from the log
                          </div>
                        )}
                      </Td>
                      <Td>{roleText(a)}</Td>
                      <Td className="whitespace-nowrap text-xs text-muted">{dateTime(a.deletedAt)}</Td>
                      <Td>
                        <div className="flex justify-end gap-1.5">
                          <Button
                            className="px-2.5 py-1 text-xs"
                            disabled={busy}
                            onClick={async () => {
                              const r = await run(
                                () =>
                                  api<{ data: { notes: string[] } }>(`/developer/admins/${a.id}/restore`, {
                                    method: 'POST',
                                  }),
                                'Admin recovered',
                              );
                              if (r.data?.data.notes.length) setErr(r.data.data.notes.join(' · '));
                            }}
                          >
                            Recover
                          </Button>
                          <Button
                            variant="danger"
                            className="px-2.5 py-1 text-xs"
                            onClick={() =>
                              ask({
                                title: 'Delete forever?',
                                message: `The login of ${a.email ?? a.fullName} is erased for good and cannot be recovered. Payment and attendance history stays in the records.`,
                                label: 'Delete forever',
                                danger: true,
                                typeDelete: true,
                                run: () =>
                                  api(`/developer/admins/${a.id}/purge`, {
                                    method: 'POST',
                                    body: { confirm: 'DELETE' },
                                  }),
                              })
                            }
                          >
                            Delete forever
                          </Button>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">Branches</h3>
              {trashBranches.length === 0 ? (
                <Empty text="No deleted branches" />
              ) : (
                <Table head={['Branch', 'Data inside', 'Deleted', '']}>
                  {trashBranches.map((b) => (
                    <tr key={b.id}>
                      <Td>
                        <span className="font-mono">{b.code}</span> · {b.name}
                      </Td>
                      <Td className="text-xs text-muted">
                        {b.admins} admins · {b.students} students · {b.batches} batches
                      </Td>
                      <Td className="whitespace-nowrap text-xs text-muted">{dateTime(b.deletedAt)}</Td>
                      <Td>
                        <div className="flex justify-end gap-1.5">
                          <Button
                            className="px-2.5 py-1 text-xs"
                            disabled={busy}
                            onClick={() =>
                              run(
                                () => api(`/developer/branches/${b.id}/restore`, { method: 'POST' }),
                                'Branch recovered with all its data',
                              )
                            }
                          >
                            Recover
                          </Button>
                          <Button
                            variant="danger"
                            className="px-2.5 py-1 text-xs"
                            onClick={() =>
                              ask({
                                title: `Delete branch ${b.code} forever?`,
                                message: 'It is removed from Trash and can no longer be recovered here.',
                                label: 'Delete forever',
                                danger: true,
                                typeDelete: true,
                                run: () =>
                                  api(`/developer/branches/${b.id}/purge`, {
                                    method: 'POST',
                                    body: { confirm: 'DELETE' },
                                  }),
                              })
                            }
                          >
                            Delete forever
                          </Button>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>
            {err && <Alert>{err}</Alert>}
          </div>
        )}

        {tab === 'activity' &&
          (activity.error ? (
            <Alert>{activity.error}</Alert>
          ) : !activity.data ? (
            <Skeleton rows={6} />
          ) : activity.data.length === 0 ? (
            <Empty text="No activity yet" />
          ) : (
            <Table head={['When', 'Who', 'What', 'Details']}>
              {activity.data.map((x) => {
                const d = { ...(x.before ?? {}), ...(x.after ?? {}) } as Record<string, unknown>;
                const detail = [d.email, d.code, d.name, d.fullName].filter((v) => typeof v === 'string').join(' · ');
                return (
                  <tr key={x.id}>
                    <Td className="whitespace-nowrap text-xs text-muted">{dateTime(x.createdAt)}</Td>
                    <Td>{x.actor}</Td>
                    <Td>{ACTION_LABEL[x.action] ?? x.action}</Td>
                    <Td className="text-xs text-muted">{detail || '-'}</Td>
                  </tr>
                );
              })}
            </Table>
          ))}
      </Card>

      <Modal open={!!editing} title="Edit login" onClose={() => setEditing(null)}>
        {editing && (
          <div className="space-y-3">
            <p className="text-sm text-muted">{roleText(editing)}</p>
            <Field label="Name">
              <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </Field>
            <Field label="Login email">
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Phone (optional)" hint="Format +919876543210. Leave empty to remove.">
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            {err && <Alert>{err}</Alert>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button onClick={saveEdit} disabled={busy}>
                {busy ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={creating} title="New Super Admin" onClose={() => setCreating(false)}>
        <div className="space-y-3 text-sm">
          <p className="text-muted">Gets full access to all branches. The login details are shown once after saving.</p>
          <Field label="Login email">
            <Input
              type="email"
              value={newSa.email}
              onChange={(e) => setNewSa({ ...newSa, email: e.target.value })}
              autoFocus
            />
          </Field>
          <Field label="Phone (optional)" hint="Format +919876543210">
            <Input value={newSa.phone} onChange={(e) => setNewSa({ ...newSa, phone: e.target.value })} />
          </Field>
          <Field
            label="Password (optional)"
            hint="Leave empty to generate a strong one. Else at least 10 characters, with a letter and a number"
          >
            <Input
              value={newSa.password}
              onChange={(e) => setNewSa({ ...newSa, password: e.target.value })}
              autoComplete="new-password"
            />
          </Field>
          {err && <Alert>{err}</Alert>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button
              onClick={createSuperAdmin}
              disabled={busy || !newSa.email.trim() || (newSa.password.length > 0 && newSa.password.length < 10)}
            >
              {busy ? 'Creating...' : 'Create Super Admin'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={!!pwFor} title="New password" onClose={() => setPwFor(null)}>
        {pwFor && (
          <div className="space-y-3 text-sm">
            <p>
              For <b>{pwFor.email ?? pwFor.fullName}</b> ({roleText(pwFor)}). The admin is logged out on every device.
            </p>
            <Button className="w-full" onClick={() => setPassword(true)} disabled={busy}>
              Generate a strong password
            </Button>
            <div className="text-center text-xs text-muted">or type one</div>
            <Field label="Password" hint="At least 10 characters, with a letter and a number">
              <Input value={manualPw} onChange={(e) => setManualPw(e.target.value)} autoComplete="new-password" />
            </Field>
            {err && <Alert>{err}</Alert>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPwFor(null)}>
                Cancel
              </Button>
              <Button onClick={() => setPassword(false)} disabled={busy || manualPw.length < 10}>
                Set this password
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!creds} title="Login details" onClose={() => setCreds(null)}>
        {creds && (
          <div className="space-y-2">
            <Alert tone="success">Copy these now. The password is shown only once.</Alert>
            {creds.email && <CopyRow label="Email" value={creds.email} />}
            {creds.phone && <CopyRow label="Phone" value={creds.phone} />}
            <CopyRow label="Password" value={creds.password} />
            <CopyRow label="Institute" value={me.institute.slug} />
            <div className="flex justify-end pt-2">
              <Button onClick={() => setCreds(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.label}
        danger={confirm?.danger}
        busy={busy || (!!confirm?.typeDelete && typed !== 'DELETE')}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          const r = await run(confirm.run, 'Done');
          if (r.ok) setConfirm(null);
        }}
      >
        {confirm?.typeDelete && (
          <Field label='Type "DELETE" to confirm'>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
          </Field>
        )}
        {err && <Alert>{err}</Alert>}
      </ConfirmDialog>
    </>
  );
}
