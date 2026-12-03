'use client';

import Link from 'next/link';
import { BarChart, LineChart, monthLabel } from '@/components/ui/charts';
import { Empty, Skeleton } from '@/components/ui/overlay';
import { Alert, Card, Money, PageTitle, StatCard, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { date, inr } from '@/lib/format';
import { ActivityList } from '@/components/activity-list';
import { type Academic, type BranchSummary, num, type Overview, type Trends } from '@/lib/reports';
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

type Admission = { id: string; studentCode: string; fullName: string; createdAt: string; homeBranch: { code: string } };
type Holiday = { id: string; holidayDate: string; title: string; branch: { code: string } | null };
type Notice = { id: string; title: string; publishAt: string; scope: string };
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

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
  const academic = useLoad(
    () =>
      can(me, 'reports.academic')
        ? api<{ data: Academic }>('/reports/academic').then((r) => r.data)
        : Promise.resolve(null),
    [],
  );
  const recent = useLoad(
    () =>
      can(me, 'students.read')
        ? api<Paged<Admission>>(
            `/students${qs({ from: ymd(new Date(Date.now() - 30 * 86_400_000)), pageSize: 6 })}`,
          ).then((r) => r.data)
        : Promise.resolve(null),
    [],
  );
  const holidays = useLoad(
    () => api<{ data: Holiday[] }>(`/holidays${qs({ from: ymd(new Date()) })}`).then((r) => r.data.slice(0, 5)),
    [],
  );
  const notices = useLoad(
    () =>
      api<{ data: Notice[] }>(
        can(me, 'announcements.create') ? '/announcements?status=published&pageSize=5' : '/me/announcements?pageSize=5',
      ).then((r) => r.data.slice(0, 5)),
    [],
  );
  const o = ov.data;
  const isSA = me.branchScope === 'all';
  const months = tr.data?.months ?? [];

  return (
    <>
      {me.user.fullName && (
        <p className="-mb-2 text-sm text-muted">
          Welcome, <span className="font-medium text-ink">{me.user.fullName}</span>
          {me.branding?.name ? ` · ${me.branding.name}` : ''}
        </p>
      )}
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
            {isSA ? (
              <StatCard
                label="Branches"
                value={String(o.branches.total)}
                sub={`${o.branches.active} active · ${o.branches.inactive} inactive`}
              />
            ) : (
              <StatCard label="Accountants" value={String(o.employees.accountants)} sub="Branch fee/expense staff" />
            )}
            <StatCard
              label="Students"
              value={String(o.students.total)}
              sub={`${o.students.active} with active enrollment`}
            />
            <StatCard label="Trainers" value={String(o.trainers)} sub={`${o.branchAdmins} branch admins`} />
            <StatCard
              label="Admissions today"
              value={String(o.today.admissions)}
              sub={`${o.today.enrollments} enrollments today`}
            />
            <StatCard label="Courses" value={String(o.courses.total)} sub={`${o.courses.published} published`} />
            <StatCard
              label="Batches"
              value={String(o.batches.total)}
              sub={`${o.batches.running} live · ${o.batches.upcoming} upcoming`}
            />
            {o.finance && (
              <>
                <StatCard
                  label="Total fee collection"
                  value={o.finance.totalCollected}
                  money
                  sub={`This month ${inr(o.finance.collectedThisMonth)}`}
                />
                <StatCard
                  label="Pending fees"
                  value={o.finance.pendingFees}
                  money
                  sub={`Refunded ${inr(o.finance.refundedTotal)}`}
                />
                <StatCard
                  label="Collection today"
                  value={o.finance.collectedToday}
                  money
                  sub={`${o.finance.paymentsToday} payments today`}
                />
                <StatCard
                  label="EMI due in next 7 days"
                  value={o.finance.upcomingInstallments7d}
                  money
                  sub={`${o.finance.upcomingInstallmentCount7d} installments`}
                />
              </>
            )}
            {o.attendance && (
              <>
                <StatCard
                  label="Student attendance today"
                  value={o.attendance.students.pct == null ? '-' : `${o.attendance.students.pct}%`}
                  sub={`${o.attendance.students.marked}/${o.attendance.students.batches} batches marked · ${o.attendance.students.absent} absent`}
                />
                {o.attendance.staff && (
                  <StatCard
                    label="Staff attendance today"
                    value={`${o.attendance.staff.present}/${o.attendance.staff.staff}`}
                    sub={`${o.attendance.staff.late} late · ${o.attendance.staff.absent} absent · ${o.attendance.staff.onLeave} leave`}
                  />
                )}
              </>
            )}
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            {money && (
              <Card title="Monthly fee collection">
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
            <Card title="Monthly admissions">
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
            {br.data && br.data.branches.length > 1 && (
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
            {o.attendance && (
              <Card title="Monthly student attendance %">
                {months.every((m) => m.attendancePct == null) ? (
                  <Empty text="No attendance marked yet" />
                ) : (
                  <BarChart
                    data={months.map((m) => ({
                      label: monthLabel(m.month),
                      value: m.attendancePct ?? 0,
                      display: m.attendancePct == null ? '-' : `${m.attendancePct}%`,
                    }))}
                  />
                )}
              </Card>
            )}
            {academic.data && (
              <>
                <Card title="Course-wise enrollment (active)">
                  {academic.data.courses.length === 0 ? (
                    <Empty text="No courses in batches" />
                  ) : (
                    <BarChart
                      data={academic.data.courses
                        .slice(0, 8)
                        .map((c) => ({ label: c.code, value: c.activeEnrollments }))}
                    />
                  )}
                </Card>
                <Card title="Batch-wise students (live / upcoming)">
                  {academic.data.batches.filter((b) => b.status === 'running' || b.status === 'upcoming').length ===
                  0 ? (
                    <Empty text="No live batches" />
                  ) : (
                    <BarChart
                      data={academic.data.batches
                        .filter((b) => b.status === 'running' || b.status === 'upcoming')
                        .slice(0, 10)
                        .map((b) => ({ label: b.code, value: b.enrolled }))}
                    />
                  )}
                </Card>
              </>
            )}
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

          <div className="grid gap-6 xl:grid-cols-3">
            {recent.data && (
              <Card
                title="Recent admissions (30 days)"
                action={
                  <Link href="/students" className="text-sm text-indigo">
                    View all
                  </Link>
                }
              >
                {recent.data.length === 0 ? (
                  <Empty text="No new admissions" />
                ) : (
                  <ul className="divide-y divide-line text-sm">
                    {recent.data.map((a) => (
                      <li key={a.id} className="flex justify-between gap-2 py-2">
                        <Link href={`/students/${a.id}`} className="text-indigo">
                          {a.fullName}
                        </Link>
                        <span className="text-xs text-muted">
                          {a.homeBranch.code} · {date(a.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
            <Card title="Upcoming holidays">
              {!holidays.data ? (
                <Skeleton rows={3} />
              ) : holidays.data.length === 0 ? (
                <Empty text="No holidays" />
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {holidays.data.map((h) => (
                    <li key={h.id} className="flex justify-between gap-2 py-2">
                      <span>{h.title}</span>
                      <span className="text-xs text-muted">
                        {date(h.holidayDate)} · {h.branch?.code ?? 'All'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Announcements">
              {!notices.data ? (
                <Skeleton rows={3} />
              ) : notices.data.length === 0 ? (
                <Empty text="No announcements" />
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {notices.data.map((n) => (
                    <li key={n.id} className="py-2">
                      <div>{n.title}</div>
                      <div className="text-xs text-muted">{date(n.publishAt)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {can(me, 'audit.read') && (
            <Card
              title="Recent activity"
              action={
                <Link href="/activity" className="text-sm text-indigo">
                  View all
                </Link>
              }
            >
              <ActivityList filters={{}} pageSize={6} />
            </Card>
          )}

          {can(me, 'fees.read') && (
            <Card
              title="Overdue EMI"
              action={
                <Link href="/fees?overdue=true" className="text-sm text-indigo">
                  View all
                </Link>
              }
            >
              {dues.error && <Alert>{dues.error}</Alert>}
              <Table head={['Student', 'EMI', 'Due date', 'Balance', 'Status']} empty={dues.data?.length === 0}>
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
