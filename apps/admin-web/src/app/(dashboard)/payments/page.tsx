'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Money,
  PageTitle,
  Pager,
  Select,
  StatusChip,
  Table,
  Td,
} from '@/components/ui';
import { StudentCell } from '@/components/student-photo';
import { api, type Paged, qs } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Batch, Payment } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Course = { id: string; code: string; title: string };

const today = () => new Date().toLocaleDateString('en-CA');
// Default: last 30 days, so recent payments are visible without changing the dates
const monthAgo = () => new Date(Date.now() - 30 * 86400_000).toLocaleDateString('en-CA');

export default function PaymentsPage() {
  const me = useMe();
  const [from, setFrom] = useState(monthAgo());
  const [to, setTo] = useState(today());
  const [mode, setMode] = useState('');
  const [batchId, setBatchId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  // Type karte hi search (thoda ruk kar, har akshar par request nahi)
  useEffect(() => {
    const t = setTimeout(() => {
      const next = q.trim();
      if (next !== search) {
        setPage(1);
        setSearch(next);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [q, search]);
  const courses = useLoad(
    () =>
      can(me, 'courses.read')
        ? api<Paged<Course>>('/courses?pageSize=100').then((r) => r.data)
        : Promise.resolve([] as Course[]),
    [],
  );
  const batches = useLoad(() => api<Paged<Batch>>('/batches?pageSize=100').then((r) => r.data), []);
  const list = useLoad(
    () =>
      api<Paged<Payment> & { totals: { collected: string } }>(
        // Search karte waqt saari dates mein dhoondho (purani payment bhi mile)
        `/payments${qs(search ? { q: search, mode, batchId, courseId, page, pageSize: 50 } : { from, to, mode, batchId, courseId, page, pageSize: 50 })}`,
      ),
    [search, from, to, mode, batchId, courseId, page],
  );

  return (
    <>
      <PageTitle title="Payments" />
      <Card>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setSearch(q.trim());
            }}
          >
            <Field label="Search student">
              <Input
                type="search"
                placeholder="Name, mobile, student ID, receipt"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </Field>
            <Button type="submit">Search</Button>
          </form>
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
              <option value="online">Online</option>
            </Select>
          </Field>
          <Field label="Course">
            <Select value={courseId} onChange={(e) => (setPage(1), setCourseId(e.target.value))}>
              <option value="">All courses</option>
              {courses.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Batch">
            <Select value={batchId} onChange={(e) => (setPage(1), setBatchId(e.target.value))}>
              <option value="">All batches</option>
              {batches.data
                ?.filter((b) => !courseId || b.courses.some((c) => c.id === courseId))
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
            </Select>
          </Field>
          {list.data && (
            <div className="ml-auto text-right">
              <div className="text-xs text-muted">Total collection</div>
              <Money v={list.data.totals.collected} className="text-xl font-semibold text-money" />
            </div>
          )}
        </div>
        {search && (
          <p className="mb-3 text-xs text-muted">
            Showing payments from all dates matching &ldquo;{search}&rdquo;. Clear the search to filter by date.
          </p>
        )}
        {list.error && <Alert>{list.error}</Alert>}
        <Table
          head={['Time', 'Receipt', 'Student', 'Batch', 'Mode', 'Amount', 'Status', '']}
          empty={list.data?.data.length === 0}
        >
          {list.data?.data.map((p) => (
            <tr key={p.id}>
              <Td>{dateTime(p.receivedAt)}</Td>
              <Td className="font-mono text-xs">{p.receiptNo ?? '-'}</Td>
              <Td>
                <StudentCell
                  name={p.student.fullName}
                  code={p.student.studentCode}
                  photoFileId={p.student.photoFileId}
                  href={`/fees/${p.feeAccountId}`}
                />
              </Td>
              <Td>
                {p.batch.name}
                <div className="font-mono text-xs text-muted">{p.batch.code}</div>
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
