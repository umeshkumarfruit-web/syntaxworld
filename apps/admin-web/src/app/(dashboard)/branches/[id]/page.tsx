'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ActivityExplorer } from '@/components/activity-explorer';
import { BranchForm, type BranchFull } from '@/components/branch-form';
import { OtpDeleteDialog } from '@/components/otp-delete-dialog';
import { Modal, Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, PageTitle, StatCard, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { date } from '@/lib/format';
import type { Overview } from '@/lib/reports';
import { can, useMe } from '@/lib/session-context';
import type { StaffMember } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

export default function BranchDetailPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const toast = useToast();
  const [tab, setTab] = useState<'overview' | 'people' | 'activity'>('overview');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();
  const b = useLoad(() => api<{ data: BranchFull }>(`/branches/${id}`).then((r) => r.data), [id]);
  const ov = useLoad(() => api<{ data: Overview }>(`/reports/overview?branchId=${id}`).then((r) => r.data), [id]);
  const staff = useLoad(
    () =>
      can(me, 'staff.read')
        ? api<Paged<StaffMember>>(`/staff${qs({ branchId: id, pageSize: 100 })}`).then((r) => r.data)
        : Promise.resolve([] as StaffMember[]),
    [id],
  );
  const admins = staff.data?.filter((s) => s.roles.some((r) => r.key === 'branch_admin' && r.branchId === id)) ?? [];
  const trainers = staff.data?.filter((s) => s.roles.some((r) => r.key === 'trainer' && r.branchId === id)) ?? [];

  if (b.error) return <Alert>{b.error}</Alert>;
  if (!b.data) return <Skeleton rows={6} />;
  const br = b.data;
  const o = ov.data;

  const people = (rows: StaffMember[], empty: string) => (
    <Table head={['Name', 'Contact', 'Status', 'Last login']} empty={rows.length === 0}>
      {rows.map((s) => (
        <tr key={s.id}>
          <Td>
            <Link href={`/staff/${s.id}`} className="font-medium text-indigo">
              {s.fullName}
            </Link>
            <div className="font-mono text-xs text-muted">{s.employeeCode}</div>
          </Td>
          <Td className="text-muted">{s.email ?? s.phone ?? empty}</Td>
          <Td>
            <StatusChip status={s.status} />
          </Td>
          <Td className="text-xs">{s.lastLoginAt ? date(s.lastLoginAt) : 'Never'}</Td>
        </tr>
      ))}
    </Table>
  );

  return (
    <>
      <PageTitle
        title={br.name}
        action={
          <div className="flex gap-2">
            {can(me, 'branches.update') && (
              <Button variant="ghost" onClick={() => setEditing(true)}>
                Edit branch
              </Button>
            )}
            {can(me, 'branches.delete') && (
              <Button variant="danger" onClick={() => setDeleting(true)}>
                Delete branch
              </Button>
            )}
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-muted">
        <span className="font-mono">{br.code}</span>
        <StatusChip status={br.isActive ? 'active' : 'inactive'} />
        {br.phone && <span>📞 {br.phone}</span>}
        {br.address && <span>{br.address}</span>}
        <span>Bani: {date(br.createdAt)}</span>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'overview', label: 'Statistics' },
          {
            key: 'people',
            label: `Admins & trainers (${admins.length + trainers.length})`,
          },
          ...(can(me, 'audit.read') ? [{ key: 'activity' as const, label: 'Activity' }] : []),
        ]}
      />
      {tab === 'overview' &&
        (o ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Students" value={String(o.students.total)} sub={`${o.students.active} active`} />
            <StatCard label="Trainers" value={String(o.trainers)} sub={`${o.branchAdmins} branch admins`} />
            <StatCard label="Batches" value={String(o.batches.total)} sub={`${o.batches.running} live`} />
            <StatCard label="Admissions today" value={String(o.today.admissions)} />
            {o.finance && (
              <>
                <StatCard label="Total collection" value={o.finance.totalCollected} money />
                <StatCard label="This month" value={o.finance.collectedThisMonth} money />
                <StatCard label="Pending fees" value={o.finance.pendingFees} money />
              </>
            )}
          </div>
        ) : (
          <Skeleton />
        ))}
      {tab === 'people' && (
        <div className="space-y-6">
          <Card
            title="Branch Admins"
            action={
              can(me, 'staff.create') && (
                <Link href={`/staff?create=branch_admin&branchId=${br.id}`}>
                  <Button variant="ghost">+ Branch Admin</Button>
                </Link>
              )
            }
          >
            {staff.loading ? <Skeleton /> : people(admins, '-')}
            <p className="mt-3 text-xs text-muted">
              To change the admin: remove the branch role from the old admin's profile and assign it to the new one
              (both are audited).
            </p>
          </Card>
          <Card title="Trainers">{staff.loading ? <Skeleton /> : people(trainers, '-')}</Card>
        </div>
      )}
      {tab === 'activity' && (
        <Card title="Branch activity">
          <ActivityExplorer branch={br} />
        </Card>
      )}
      <OtpDeleteDialog
        open={deleting}
        title={`Delete branch ${br.code}?`}
        message={`${br.name} will be removed from all lists and nobody can work in it any more. Past records (fees, payments, attendance, activity) are kept. A branch with live batches or pending fees cannot be deleted. This cannot be undone.`}
        otpPath={`/branches/${br.id}/delete-otp`}
        onClose={() => setDeleting(false)}
        onDelete={async (otp) => {
          await api(`/branches/${br.id}`, { method: 'DELETE', body: { otp } });
          toast('Branch deleted');
          router.replace('/branches');
        }}
      />
      <Modal open={editing} title={`Edit ${br.code}`} onClose={() => setEditing(false)}>
        <BranchForm
          initial={br}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            toast('Branch updated');
            b.reload();
          }}
        />
      </Modal>
    </>
  );
}
