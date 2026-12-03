'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { Modal, Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle, Pager, Select, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Branch, StaffMember } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Kind = 'branch_admin' | 'trainer' | 'accountant';

function CreateStaff({
  branches,
  kind,
  branchId,
  onDone,
  onCancel,
}: {
  branches: Branch[];
  kind: Kind;
  branchId?: string;
  onDone: (r: { staff: StaffMember; temporaryPassword: string | null }) => void;
  onCancel: () => void;
}) {
  const me = useMe();
  const [staffType, setType] = useState<Kind>(kind);
  const [b, setB] = useState(branchId ?? branches[0]?.id ?? '');
  const [fullName, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password && (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) {
      setError('Password needs at least 10 characters with a letter and a number');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await api<{
        data: { staff: StaffMember; temporaryPassword: string | null };
      }>('/staff', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          email: email.trim(),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          ...(password ? { password } : {}),
          staffType,
          branchId: b,
        },
      });
      onDone(r.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Role">
        <Select value={staffType} onChange={(e) => setType(e.target.value as Kind)}>
          {can(me, 'roles.assign') && <option value="branch_admin">Branch Admin</option>}
          <option value="trainer">Trainer</option>
          <option value="accountant">Accountant</option>
        </Select>
      </Field>
      <Field label="Branch">
        <Select value={b} onChange={(e) => setB(e.target.value)} required>
          {branches.map((x) => (
            <option key={x.id} value={x.id}>
              {x.code} · {x.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Full name">
        <Input value={fullName} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} />
      </Field>
      <Field label="Email (for login)">
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </Field>
      <Field label="Phone (optional)">
        <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
      </Field>
      <Field label="Password (optional)">
        <div className="flex gap-2">
          <Input
            type={showPw ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            maxLength={128}
            placeholder="Leave empty to auto-generate"
          />
          <Button type="button" variant="ghost" onClick={() => setShowPw((v) => !v)}>
            {showPw ? 'Hide' : 'Show'}
          </Button>
        </div>
        <p className="mt-1 text-xs text-muted">At least 10 characters with a letter and a number.</p>
      </Field>
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !b}>
          {busy ? 'Creating...' : 'Create account'}
        </Button>
      </div>
    </form>
  );
}

function StaffList() {
  const me = useMe();
  const toast = useToast();
  const sp = useSearchParams();
  const [kind, setKind] = useState<Kind>(
    (sp.get('create') as Kind) ?? (can(me, 'roles.assign') ? 'branch_admin' : 'trainer'),
  );
  const [branchId, setBranchId] = useState(sp.get('branchId') ?? '');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{
    staff: StaffMember;
    temporaryPassword: string | null;
  } | null>(null);
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const list = useLoad(
    () => api<Paged<StaffMember>>(`/staff${qs({ staffType: kind, branchId, status, q: search, page, pageSize: 20 })}`),
    [kind, branchId, status, search, page],
  );
  useEffect(() => {
    if (sp.get('create') && can(me, 'staff.create')) setCreating(true);
  }, [sp, me]);

  return (
    <>
      <PageTitle
        title="Staff & Employees"
        action={can(me, 'staff.create') && <Button onClick={() => setCreating(true)}>+ New account</Button>}
      />
      <Tabs
        value={kind}
        onChange={(k) => (setPage(1), setKind(k))}
        tabs={[
          { key: 'branch_admin', label: 'Branch Admins' },
          { key: 'trainer', label: 'Trainers' },
          { key: 'accountant', label: 'Accountants' },
        ]}
      />
      <Card>
        <form
          className="mb-4 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(q.trim());
          }}
        >
          <Input
            className="max-w-xs"
            placeholder="Name, code or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Select className="max-w-48" value={branchId} onChange={(e) => (setPage(1), setBranchId(e.target.value))}>
            <option value="">All branches</option>
            {branches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </Select>
          <Select className="max-w-36" value={status} onChange={(e) => (setPage(1), setStatus(e.target.value))}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="blocked">Blocked</option>
          </Select>
          <Button variant="ghost" type="submit">
            Search
          </Button>
        </form>
        {list.error && <Alert>{list.error}</Alert>}
        {list.loading && !list.data ? (
          <Skeleton />
        ) : (
          <Table head={['Name', 'Branch', 'Contact', 'Status', 'Last login']} empty={list.data?.data.length === 0}>
            {list.data?.data.map((s) => (
              <tr key={s.id}>
                <Td>
                  <Link href={`/staff/${s.id}`} className="font-medium text-indigo">
                    {s.fullName}
                  </Link>
                  <div className="font-mono text-xs text-muted">{s.employeeCode}</div>
                </Td>
                <Td>{s.roles.map((r) => r.branch?.code ?? 'All').join(', ') || '-'}</Td>
                <Td className="text-muted">{s.email ?? s.phone}</Td>
                <Td>
                  <StatusChip status={s.status} />
                </Td>
                <Td className="text-xs">{s.lastLoginAt ? date(s.lastLoginAt) : 'Never'}</Td>
              </tr>
            ))}
          </Table>
        )}
        {list.data && <Pager {...list.data.meta} onPage={setPage} />}
      </Card>

      <Modal open={creating} title="New staff account" onClose={() => setCreating(false)}>
        {branches.data && (
          <CreateStaff
            branches={branches.data}
            kind={kind}
            branchId={branchId || undefined}
            onCancel={() => setCreating(false)}
            onDone={(r) => {
              setCreating(false);
              setCreated(r);
              toast('Account created');
              list.reload();
            }}
          />
        )}
      </Modal>
      <Modal open={!!created} title="Account created" onClose={() => setCreated(null)}>
        {created && (
          <div className="space-y-3 text-sm">
            <p>
              <b>{created.staff.fullName}</b> ({created.staff.email})
            </p>
            {created.temporaryPassword ? (
              <>
                <Alert tone="success">
                  Temporary password for first login:{' '}
                  <span className="font-mono font-semibold">{created.temporaryPassword}</span>
                </Alert>
                <p className="text-xs text-muted">
                  This is shown only once and is not saved anywhere. Share it privately; the user should change it after
                  the first login. If forgotten, use &quot;Send reset link&quot; from the profile.
                </p>
              </>
            ) : (
              <Alert tone="success">The user can now sign in with this email and the password you set.</Alert>
            )}
            <div className="flex justify-end">
              <Button onClick={() => setCreated(null)}>OK</Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

export default function StaffPage() {
  return (
    <Suspense>
      <StaffList />
    </Suspense>
  );
}
