'use client';

import Link from 'next/link';
import { BarChart, LineChart, monthLabel } from '@/components/ui/charts';
import { Empty, Skeleton } from '@/components/ui/overlay';
import { Alert, Card, Money, PageTitle, StatCard, StatusChip, Table, Td } from '@/components/ui';
import { api } from '@/lib/api';
import { date, inr } from '@/lib/format';
import { type BranchSummary, num, type Overview, type Trends } from '@/lib/reports';
import { can, useMe } from '@/lib/session-context';
import { useLoad } from '@/lib/use-load';

type Due = {
  id: string;
  seq: number;
  dueDate: string;
  remaining: string;
  status: string;
  feeAccountId: string;
  student: { id: string; studentCode: string; fullName: string };
};

export default function DashboardPage() {
  const me = useMe();
  const money = can(me, 'reports.finance');
  const ov = useLoad(() => api<{ data: Overview }>('/reports/overview').then((r) => r.data), []);
  const tr = useLoad(() => api<{ data: Trends }>('/reports/trends?months=6').then((r) => r.data), []);
  const br = useLoad(
    () =>
      can(me, 'reports.academic')
        ? api<{ data: BranchSummary }>('/reports/branches').then((r) => r.data)
        : Promise.resolve(null),
    [],
  );
  const dues = useLoad(
    () =>
      can(me, 'fees.read')
        ? api<{ data: Due[] }>('/fees/dues?window=overdue&pageSize=8').then((r) => r.data)
        : Promise.resolve([] as Due[]),
    [],
  );
  const o = ov.data;
  const months = tr.data?.months ?? [];

  return (
    <>
      <PageTitle title="Dashboard" action={o && <span className="text-xs text-muted">as of {date(o.asOf)}</span>} />
      {ov.error && <Alert>{ov.error}</Alert>}
      {ov.loading && !o && (
        <Card>
          <Skeleton rows={5} />
        </Card>
      )}
      {o && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Branches"
              value={String(o.branches.total)}
              sub={`${o.branches.active} active · ${o.branches.inactive} inactive`}
            />
            <StatCard
              label="Students"
              value={String(o.students.total)}
              sub={`${o.students.active} active enrollment ke saath`}
            />
            <StatCard label="Trainers" value={String(o.trainers)} sub={`${o.branchAdmins} branch admins`} />
            <StatCard
              label="Aaj ke admissions"
              value={String(o.today.admissions)}
              sub={`${o.today.enrollments} enrollments aaj`}
            />
            <StatCard label="Courses" value={String(o.courses.total)} sub={`${o.courses.published} published`} />
            <StatCard
              label="Batches"
              value={String(o.batches.total)}
              sub={`${o.batches.running} running · ${o.batches.upcoming} upcoming`}
            />
            {o.finance && (
              <>
                <StatCard
                  label="Kul fee collection"
                  value={o.finance.totalCollected}
                  money
                  sub={`Is mahine ${inr(o.finance.collectedThisMonth)}`}
                />
                <StatCard
                  label="Pending fees"
                  value={o.finance.pendingFees}
                  money
                  sub={`Refunded ${inr(o.finance.refundedTotal)}`}
                />
              </>
            )}
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            {money && (
              <Card title="Mahine-wise fee collection">
                {tr.loading ? (
                  <Skeleton />
                ) : (
                  <BarChart
                    money
                    data={months.map((m) => ({
                      label: monthLabel(m.month),
                      value: num(m.collection),
                      display: inr(m.collection),
                    }))}
                  />
                )}
              </Card>
            )}
            <Card title="Mahine-wise admissions">
              {tr.loading ? (
                <Skeleton />
              ) : (
                <LineChart
                  data={months.map((m) => ({
                    label: monthLabel(m.month),
                    value: m.admissions,
                  }))}
                />
              )}
            </Card>
            {br.data && (
              <>
                <Card title="Branch-wise students">
                  <BarChart
                    data={br.data.branches.map((b) => ({
                      label: b.code,
                      value: b.students,
                    }))}
                  />
                </Card>
                <Card title={`Branch-wise admissions (${date(br.data.from)} – ${date(br.data.to)})`}>
                  <BarChart
                    data={br.data.branches.map((b) => ({
                      label: b.code,
                      value: b.admissions,
                    }))}
                  />
                </Card>
              </>
            )}
            <Card title="Attendance overview">
              <Empty
                text="Attendance module abhi nahi bana"
                hint="Roadmap M7 mein aayega. Tab tak yahan koi number nahi dikhaya jaata (jhootha data nahi)."
              />
            </Card>
            {money && (
              <Card title="Revenue trend">
                <LineChart
                  data={months.map((m) => ({
                    label: monthLabel(m.month),
                    value: num(m.collection),
                    display: inr(m.collection),
                  }))}
                />
              </Card>
            )}
          </div>

          {can(me, 'fees.read') && (
            <Card
              title="Overdue EMI"
              action={
                <Link href="/fees?overdue=true" className="text-sm text-indigo">
                  Sab dekhein
                </Link>
              }
            >
              {dues.error && <Alert>{dues.error}</Alert>}
              <Table head={['Student', 'EMI', 'Due date', 'Baaki', 'Status']} empty={dues.data?.length === 0}>
                {dues.data?.map((d) => (
                  <tr key={d.id}>
                    <Td>
                      <Link href={`/fees/${d.feeAccountId}`} className="font-medium text-indigo">
                        {d.student.fullName}
                      </Link>
                      <div className="font-mono text-xs text-muted">{d.student.studentCode}</div>
                    </Td>
                    <Td>#{d.seq}</Td>
                    <Td>{date(d.dueDate)}</Td>
                    <Td>
                      <Money v={d.remaining} />
                    </Td>
                    <Td>
                      <StatusChip status={d.status} />
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
