'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert, Card, Field, Input, Money, PageTitle, Pager, Select, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { dateTime } from '@/lib/format';
import type { Payment } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

const today = () => new Date().toLocaleDateString('en-CA');

export default function PaymentsPage() {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [mode, setMode] = useState('');
  const [page, setPage] = useState(1);
  const list = useLoad(
    () =>
      api<Paged<Payment> & { totals: { collected: string } }>(`/payments${qs({ from, to, mode, page, pageSize: 50 })}`),
    [from, to, mode, page],
  );

  return (
    <>
      <PageTitle title="Payments" />
      <Card>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Field label="From">
            <Input type="date" value={from} onChange={(e) => (setPage(1), setFrom(e.target.value))} />
          </Field>
          <Field label="To">
            <Input type="date" value={to} onChange={(e) => (setPage(1), setTo(e.target.value))} />
          </Field>
          <Field label="Mode">
            <Select value={mode} onChange={(e) => (setPage(1), setMode(e.target.value))}>
              <option value="">All</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
            </Select>
          </Field>
          {list.data && (
            <div className="ml-auto text-right">
              <div className="text-xs text-muted">Total collection</div>
              <Money v={list.data.totals.collected} className="text-xl font-semibold text-money" />
            </div>
          )}
        </div>
        {list.error && <Alert>{list.error}</Alert>}
        <Table
          head={['Time', 'Receipt', 'Student', 'Mode', 'Amount', 'Status', '']}
          empty={list.data?.data.length === 0}
        >
          {list.data?.data.map((p) => (
            <tr key={p.id}>
              <Td>{dateTime(p.receivedAt)}</Td>
              <Td className="font-mono text-xs">{p.receiptNo ?? '-'}</Td>
              <Td>
                <Link className="text-indigo" href={`/fees/${p.feeAccountId}`}>
                  {p.student.fullName}
                </Link>
              </Td>
              <Td className="uppercase">
                {p.mode}
                {p.upiReference && <div className="font-mono text-xs normal-case text-muted">{p.upiReference}</div>}
              </Td>
              <Td>
                <Money v={p.amount} />
              </Td>
              <Td>
                <StatusChip status={p.status} />
              </Td>
              <Td>
                {p.receiptNo && (
                  <a
                    className="text-indigo"
                    href={`/api/proxy/payments/${p.id}/receipt.pdf`}
                    target="_blank"
                    rel="noopener"
                  >
                    Receipt
                  </a>
                )}
              </Td>
            </tr>
          ))}
        </Table>
        {list.data && <Pager {...list.data.meta} onPage={setPage} />}
      </Card>
    </>
  );
}
