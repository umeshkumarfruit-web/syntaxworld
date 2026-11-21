'use client';

import Link from 'next/link';
import { Alert, Card, Money, PageTitle, StatCard, StatusChip, Table, Td } from '@/components/ui';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import type { FeeSummary } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Due = {
  id: string;
  seq: number;
  dueDate: string;
  remaining: string;
  status: string;
  feeAccountId: string;
  student: { id: string; studentCode: string; fullName: string; phone?: string | null };
};

export default function DashboardPage() {
  const s = useLoad(() => api<{ data: FeeSummary }>('/fees/summary').then((r) => r.data), []);
  const dues = useLoad(
    () => api<{ data: Due[] }>('/fees/dues?window=overdue&pageSize=10').then((r) => r.data),
    [],
  );

  return (
    <>
      <PageTitle title="Dashboard" />
      {s.error && <Alert>{s.error}</Alert>}
      {s.data && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Kul baaki fees" value={s.data.totalBalance} money sub={`${s.data.openAccounts} open accounts`} />
          <StatCard
            label="Overdue"
            value={s.data.overdue.amount}
            money
            sub={`${s.data.overdue.installments} EMI`}
          />
          <StatCard
            label="Is hafte due"
            value={s.data.dueThisWeek.amount}
            money
            sub={`${s.data.dueThisWeek.installments} EMI`}
          />
          <StatCard label="Is mahine collection" value={s.data.collectedThisMonth} money sub={`as of ${date(s.data.asOf)}`} />
        </div>
      )}
      <div className="mt-6">
        <Card title="Overdue EMI" action={<Link href="/fees?overdue=true" className="text-sm text-indigo">Sab dekhein</Link>}>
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
      </div>
    </>
  );
}
