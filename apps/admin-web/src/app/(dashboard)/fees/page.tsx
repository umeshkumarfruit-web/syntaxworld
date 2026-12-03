'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Alert, Button, Card, Input, Money, PageTitle, Pager, Select, StatusChip, Table, Td } from '@/components/ui';
import { StudentCell } from '@/components/student-photo';
import { api, type Paged, qs } from '@/lib/api';
import { date } from '@/lib/format';
import type { FeeAccount } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

function FeesList() {
  const sp = useSearchParams();
  const studentId = sp.get('studentId') ?? undefined;
  const [overdue, setOverdue] = useState(sp.get('overdue') === 'true');
  const [status, setStatus] = useState('open');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const list = useLoad(
    () =>
      api<Paged<FeeAccount>>(
        `/fee-accounts${qs({ q: search, page, pageSize: 20, status, overdue: overdue || undefined, studentId })}`,
      ),
    [search, page, status, overdue, studentId],
  );

  return (
    <>
      <PageTitle title="Fees & EMI" />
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
            placeholder="Student name or ID"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Select className="max-w-40" value={status} onChange={(e) => (setPage(1), setStatus(e.target.value))}>
            <option value="">All statuses</option>
            <option value="open">Open</option>
            <option value="settled">Settled</option>
            <option value="refunded">Refunded</option>
          </Select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={overdue} onChange={(e) => (setPage(1), setOverdue(e.target.checked))} />
            Overdue only
          </label>
          <Button variant="ghost" type="submit">
            Search
          </Button>
        </form>
        {list.error && <Alert>{list.error}</Alert>}
        <Table
          head={['Student', 'Batch', 'Net', 'Paid', 'Balance', 'Next EMI', 'Status']}
          empty={list.data?.data.length === 0}
        >
          {list.data?.data.map((a) => (
            <tr key={a.id}>
              <Td>
                <StudentCell
                  name={a.student.fullName}
                  code={a.student.studentCode}
                  photoFileId={a.student.photoFileId}
                  href={`/fees/${a.id}`}
                />
              </Td>
              <Td>{a.batch?.code}</Td>
              <Td>
                <Money v={a.netAmount} />
              </Td>
              <Td>
                <Money v={a.paidAmount} />
              </Td>
              <Td>
                <Money v={a.balanceAmount} className="font-semibold text-money" />
              </Td>
              <Td>
                {a.nextDue ? (
                  <>
                    <Money v={a.nextDue.amountDue} />
                    <div className="text-xs text-muted">{date(a.nextDue.dueDate)}</div>
                  </>
                ) : (
                  '-'
                )}
              </Td>
              <Td>
                <StatusChip status={a.status} />
              </Td>
            </tr>
          ))}
        </Table>
        {list.data && <Pager {...list.data.meta} onPage={setPage} />}
      </Card>
    </>
  );
}

export default function FeesPage() {
  return (
    <Suspense>
      <FeesList />
    </Suspense>
  );
}
