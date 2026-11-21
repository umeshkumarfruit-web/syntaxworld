'use client';

import { useState } from 'react';
import { AdmissionsReport } from '@/components/admissions-report';
import { Skeleton, Tabs } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, Money, PageTitle, StatusChip, Table, Td } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { date } from '@/lib/format';
import type { Academic, BranchSummary } from '@/lib/reports';
import { can, useMe } from '@/lib/session-context';
import { useLoad } from '@/lib/use-load';

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function ReportsPage() {
  const me = useMe();
  const money = can(me, 'reports.finance');
  const [tab, setTab] = useState<'branches' | 'batches' | 'courses' | 'admissions'>('branches');
  const [from, setFrom] = useState(ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [to, setTo] = useState(ymd(new Date()));
  const [range, setRange] = useState({ from, to });
  const br = useLoad(
    () => api<{ data: BranchSummary }>(`/reports/branches${qs(range)}`).then((r) => r.data),
    [range.from, range.to],
  );
  const ac = useLoad(() => api<{ data: Academic }>('/reports/academic').then((r) => r.data), []);

  function exportCsv() {
    if (tab === 'branches' && br.data) {
      downloadCsv(
        `branch-report-${br.data.from}-to-${br.data.to}`,
        [
          'Code',
          'Branch',
          'Active',
          'Students',
          'Active enrollments',
          'Admissions (range)',
          'Trainers',
          ...(money ? ['Collected (range)', 'Pending fees'] : []),
        ],
        br.data.branches.map((b) => [
          b.code,
          b.name,
          b.isActive ? 'yes' : 'no',
          b.students,
          b.activeEnrollments,
          b.admissions,
          b.trainers,
          ...(money ? [b.collected, b.pendingFees] : []),
        ]),
      );
    }
    if (tab === 'batches' && ac.data) {
      downloadCsv(
        'batch-report',
        ['Code', 'Batch', 'Branch', 'Status', 'Capacity', 'Enrolled', 'Fill %'],
        ac.data.batches.map((b) => [b.code, b.name, b.branch.code, b.status, b.capacity, b.enrolled, b.fillPct]),
      );
    }
    if (tab === 'courses' && ac.data) {
      downloadCsv(
        'course-report',
        ['Code', 'Course', 'Batches', 'Active enrollments'],
        ac.data.courses.map((c) => [c.code, c.title, c.batches, c.activeEnrollments]),
      );
    }
  }

  return (
    <>
      <PageTitle
        title="Reports"
        action={
          tab !== 'admissions' && (
            <Button variant="ghost" onClick={exportCsv}>
              CSV export
            </Button>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'branches', label: 'Branch-wise' },
          { key: 'batches', label: 'Batch-wise' },
          { key: 'courses', label: 'Course-wise' },
          ...(can(me, 'students.read') ? [{ key: 'admissions' as const, label: 'Admissions' }] : []),
        ]}
      />
      {tab === 'branches' && (
        <Card>
          <form
            className="mb-4 flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setRange({ from, to });
            }}
          >
            <Field label="From">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="To">
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Button type="submit">Apply</Button>
          </form>
          {br.error && <Alert>{br.error}</Alert>}
          {!br.data ? (
            <Skeleton />
          ) : (
            <>
              <p className="mb-2 text-xs text-muted">
                Admissions and collection for {date(br.data.from)} – {date(br.data.to)}; everything else is as of today.
              </p>
              <Table
                head={[
                  'Branch',
                  'Students',
                  'Active enrol.',
                  'Admissions',
                  'Trainers',
                  ...(money ? ['Collected', 'Pending'] : []),
                ]}
                empty={br.data.branches.length === 0}
              >
                {br.data.branches.map((b) => (
                  <tr key={b.id}>
                    <Td>
                      <span className="font-medium">{b.name}</span>{' '}
                      <span className="font-mono text-xs text-muted">{b.code}</span>
                      {!b.isActive && <StatusChip status="inactive" />}
                    </Td>
                    <Td>{b.students}</Td>
                    <Td>{b.activeEnrollments}</Td>
                    <Td>{b.admissions}</Td>
                    <Td>{b.trainers}</Td>
                    {money && (
                      <>
                        <Td>
                          <Money v={b.collected} />
                        </Td>
                        <Td>
                          <Money v={b.pendingFees} />
                        </Td>
                      </>
                    )}
                  </tr>
                ))}
              </Table>
            </>
          )}
        </Card>
      )}
      {tab !== 'branches' && (
        <Card>
          {ac.error && <Alert>{ac.error}</Alert>}
          {!ac.data ? (
            <Skeleton />
          ) : tab === 'batches' ? (
            <Table
              head={['Batch', 'Branch', 'Status', 'Capacity', 'Enrolled', 'Fill']}
              empty={ac.data.batches.length === 0}
            >
              {ac.data.batches.map((b) => (
                <tr key={b.id}>
                  <Td>
                    {b.name} <span className="font-mono text-xs text-muted">{b.code}</span>
                  </Td>
                  <Td>{b.branch.code}</Td>
                  <Td>
                    <StatusChip status={b.status} />
                  </Td>
                  <Td>{b.capacity ?? '-'}</Td>
                  <Td>{b.enrolled}</Td>
                  <Td>
                    {b.fillPct == null ? (
                      '-'
                    ) : (
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 rounded bg-line">
                          <div className="h-2 rounded bg-indigo" style={{ width: `${Math.min(100, b.fillPct)}%` }} />
                        </div>
                        <span className="text-xs">{b.fillPct}%</span>
                      </div>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <Table head={['Course', 'Batches', 'Active enrollments']} empty={ac.data.courses.length === 0}>
              {ac.data.courses.map((c) => (
                <tr key={c.id}>
                  <Td>
                    {c.title} <span className="font-mono text-xs text-muted">{c.code}</span>
                  </Td>
                  <Td>{c.batches}</Td>
                  <Td>{c.activeEnrollments}</Td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-3 text-xs text-muted">
            Attendance report: Student attendance page · Expenses: Expenses page · Discounts/refunds: Finance page (all
            have CSV).
          </p>
        </Card>
      )}
      {tab === 'admissions' && <AdmissionsReport initialFrom={range.from} initialTo={range.to} />}
    </>
  );
}
