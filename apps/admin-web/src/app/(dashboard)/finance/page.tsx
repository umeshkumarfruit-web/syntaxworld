'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BarChart, monthLabel } from '@/components/ui/charts';
import { ConfirmDialog, Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Money,
  PageTitle,
  Pager,
  StatCard,
  StatusChip,
  Table,
  Td,
} from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { date, dateTime, inr } from '@/lib/format';
import { type Finance, num } from '@/lib/reports';
import { can, useMe } from '@/lib/session-context';
import { useLoad } from '@/lib/use-load';

type Refund = {
  id: string;
  amount: string;
  reason: string;
  status: string;
  createdAt: string;
  requestedBy: { email: string | null; phone: string | null } | null;
  payment: {
    id: string;
    feeAccountId: string;
    amount: string;
    mode: string;
    receiptNo: string | null;
    student: { userId: string; fullName: string; studentCode: string };
  };
};
type Discount = {
  id: string;
  kind: string;
  value: string;
  amount: string;
  reason: string;
  status: string;
  createdAt: string;
  feeAccount: { id: string; grossAmount: string };
  student: { id: string; fullName: string; studentCode: string };
};

const monthStart = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
};
const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

type Decision = {
  kind: 'refund' | 'discount';
  id: string;
  action: 'approve' | 'reject' | 'mark-paid';
  label: string;
};

export default function FinancePage() {
  const me = useMe();
  const toast = useToast();
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayYmd());
  const [range, setRange] = useState({ from: monthStart(), to: todayYmd() });
  const [tab, setTab] = useState<'refunds' | 'discounts'>('refunds');
  const [rPage, setRPage] = useState(1);
  const [dPage, setDPage] = useState(1);
  const [decide, setDecide] = useState<Decision | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const f = useLoad(
    () => api<{ data: Finance }>(`/reports/finance${qs(range)}`).then((r) => r.data),
    [range.from, range.to],
  );
  const refunds = useLoad(
    () =>
      can(me, 'refunds.request')
        ? api<Paged<Refund>>(`/refunds${qs({ status: 'requested', page: rPage, pageSize: 10 })}`).then(async (r) => {
            // approved (paisa dena baaki) bhi dikhayein
            const ap = await api<Paged<Refund>>(`/refunds${qs({ status: 'approved', pageSize: 50 })}`);
            return { ...r, data: [...ap.data, ...r.data] };
          })
        : Promise.resolve(null),
    [rPage],
  );
  const discounts = useLoad(
    () =>
      can(me, 'fees.discount.apply')
        ? api<Paged<Discount>>(`/discounts${qs({ status: 'pending', page: dPage, pageSize: 10 })}`)
        : Promise.resolve(null),
    [dPage],
  );
  const d = f.data;

  async function doDecide() {
    if (!decide) return;
    setBusy(true);
    try {
      const path =
        decide.kind === 'refund'
          ? `/refunds/${decide.id}/${decide.action}`
          : `/discounts/${decide.id}/${decide.action}`;
      await api(path, {
        method: 'POST',
        body: decide.action === 'reject' ? { reason: reason.trim() } : undefined,
      });
      toast(`${decide.label}: done`);
      setDecide(null);
      setReason('');
      refunds.reload();
      discounts.reload();
      f.reload();
      window.dispatchEvent(new Event('sw-notifications'));
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    if (!d) return;
    downloadCsv(
      `finance-${d.from}-to-${d.to}`,
      ['Section', 'Item', 'Amount (INR)', 'Count'],
      [
        ['Summary', 'Collected', d.collected.amount, d.collected.count],
        ['Summary', 'Refunded (paid)', d.refundedPaid, ''],
        ['Summary', 'Net collection', d.netCollection, ''],
        ['Summary', 'Voided', d.voided.amount, d.voided.count],
        ['Summary', 'Pending fees (now)', d.pendingFees.amount, d.pendingFees.accounts],
        ['Summary', 'Overdue (now)', d.overdue.amount, d.overdue.installments],
        ...d.byMode.map((m) => ['By mode', m.mode, m.amount, m.count]),
        ...d.byBranch.map((b) => ['By branch', `${b.branch.code} ${b.branch.name}`, b.amount, b.count]),
        ...d.monthly.map((m) => ['Monthly', m.month, m.amount, m.count]),
        ...d.refunds.map((r) => ['Refunds', r.status, r.amount, r.count]),
        ...d.discounts.map((x) => ['Discounts', x.status, x.amount, x.count]),
        ...d.installments.map((i) => ['EMI', i.status, i.due, i.count]),
      ],
    );
  }

  return (
    <>
      <PageTitle
        title="Financial overview"
        action={
          <div className="flex gap-2">
            <a
              className="rounded-lg bg-indigo px-3 py-2 text-sm font-medium text-white"
              href={`/api/proxy/reports/finance/export.xlsx${qs({ from: range.from, to: range.to })}`}
              title="Summary, payments, student fees, EMIs, expenses, refunds and discounts for the selected period"
            >
              Download Excel
            </a>
            <Button variant="ghost" onClick={exportCsv} disabled={!d}>
              CSV export
            </Button>
          </div>
        }
      />
      <Card>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setRange({ from, to });
          }}
        >
          <Field label="From">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
          </Field>
          <Field label="To">
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} required />
          </Field>
          <Button type="submit">Apply</Button>
          <span className="text-xs text-muted">All totals are calculated by the backend (Asia/Kolkata days).</span>
        </form>
      </Card>
      <div className="mt-6 space-y-6">
        {f.error && <Alert>{f.error}</Alert>}
        {f.loading && !d && <Skeleton rows={5} />}
        {d && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Collected" value={d.collected.amount} money sub={`${d.collected.count} payments`} />
              <StatCard label="Refunded (paid)" value={d.refundedPaid} money />
              <StatCard label="Net collection" value={d.netCollection} money />
              <StatCard label="Voided" value={d.voided.amount} money sub={`${d.voided.count} payments`} />
              <StatCard
                label="Pending fees (now)"
                value={d.pendingFees.amount}
                money
                sub={`${d.pendingFees.accounts} accounts`}
              />
              <StatCard label="Overdue (now)" value={d.overdue.amount} money sub={`${d.overdue.installments} EMI`} />
            </div>
            <div className="grid gap-6 xl:grid-cols-2">
              <Card title="Monthly collection">
                <BarChart
                  money
                  data={d.monthly.map((m) => ({
                    label: monthLabel(m.month),
                    value: num(m.amount),
                    display: inr(m.amount),
                  }))}
                />
              </Card>
              <Card title="Branch-wise collection">
                <BarChart
                  money
                  data={d.byBranch.map((b) => ({
                    label: b.branch.code,
                    value: num(b.amount),
                    display: inr(b.amount),
                  }))}
                />
              </Card>
              <Card title="Payment mode">
                <Table head={['Mode', 'Amount', 'Count']} empty={d.byMode.length === 0}>
                  {d.byMode.map((m) => (
                    <tr key={m.mode}>
                      <Td className="uppercase">{m.mode}</Td>
                      <Td>
                        <Money v={m.amount} />
                      </Td>
                      <Td>{m.count}</Td>
                    </tr>
                  ))}
                </Table>
              </Card>
              <Card title="EMI status (now)">
                <Table head={['Status', 'EMI', 'Due', 'Paid']} empty={d.installments.length === 0}>
                  {d.installments.map((i) => (
                    <tr key={i.status}>
                      <Td>
                        <StatusChip status={i.status} />
                      </Td>
                      <Td>{i.count}</Td>
                      <Td>
                        <Money v={i.due} />
                      </Td>
                      <Td>
                        <Money v={i.paid} />
                      </Td>
                    </tr>
                  ))}
                </Table>
              </Card>
            </div>
          </>
        )}

        <Card title="Approvals">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'refunds', label: 'Refunds' },
              { key: 'discounts', label: 'Discounts (pending)' },
            ]}
          />
          {tab === 'refunds' &&
            (refunds.data ? (
              <>
                <Table
                  head={['Request', 'Student', 'Receipt', 'Amount', 'Reason', 'Status', '']}
                  empty={refunds.data.data.length === 0}
                >
                  {refunds.data.data.map((r) => (
                    <tr key={r.id}>
                      <Td className="text-xs">
                        {dateTime(r.createdAt)}
                        <div className="text-muted">{r.requestedBy?.email ?? r.requestedBy?.phone}</div>
                      </Td>
                      <Td>
                        <Link href={`/fees/${r.payment.feeAccountId}`} className="text-indigo">
                          {r.payment.student.fullName}
                        </Link>
                      </Td>
                      <Td className="font-mono text-xs">{r.payment.receiptNo ?? '-'}</Td>
                      <Td>
                        <Money v={r.amount} />
                        <div className="text-xs text-muted">of {inr(r.payment.amount)}</div>
                      </Td>
                      <Td className="max-w-48 text-xs">{r.reason}</Td>
                      <Td>
                        <StatusChip status={r.status} />
                      </Td>
                      <Td className="whitespace-nowrap">
                        {can(me, 'refunds.approve') && r.status === 'requested' && (
                          <>
                            <button
                              className="mr-3 text-success"
                              onClick={() =>
                                setDecide({
                                  kind: 'refund',
                                  id: r.id,
                                  action: 'approve',
                                  label: 'Approve refund',
                                })
                              }
                            >
                              Approve
                            </button>
                            <button
                              className="text-danger"
                              onClick={() =>
                                setDecide({
                                  kind: 'refund',
                                  id: r.id,
                                  action: 'reject',
                                  label: 'Reject refund',
                                })
                              }
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {can(me, 'refunds.approve') && r.status === 'approved' && (
                          <button
                            className="text-indigo"
                            onClick={() =>
                              setDecide({
                                kind: 'refund',
                                id: r.id,
                                action: 'mark-paid',
                                label: 'Mark refund paid',
                              })
                            }
                          >
                            Mark as paid
                          </button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </Table>
                <Pager {...refunds.data.meta} onPage={setRPage} />
              </>
            ) : refunds.loading ? (
              <Skeleton />
            ) : (
              <p className="text-sm text-muted">You do not have permission to view refunds.</p>
            ))}
          {tab === 'discounts' &&
            (discounts.data ? (
              <>
                <Table
                  head={['When', 'Account', 'Discount', 'Amount', 'Reason', '']}
                  empty={discounts.data.data.length === 0}
                >
                  {discounts.data.data.map((x) => (
                    <tr key={x.id}>
                      <Td className="text-xs">{date(x.createdAt)}</Td>
                      <Td>
                        <Link href={`/fees/${x.feeAccount.id}`} className="text-indigo">
                          {x.student.fullName}
                        </Link>
                      </Td>
                      <Td className="text-xs">{x.kind === 'percent' ? `${x.value}%` : inr(x.value)}</Td>
                      <Td>
                        <Money v={x.amount} />
                      </Td>
                      <Td className="max-w-48 text-xs">{x.reason}</Td>
                      <Td className="whitespace-nowrap">
                        {can(me, 'fees.discount.approve') && (
                          <>
                            <button
                              className="mr-3 text-success"
                              onClick={() =>
                                setDecide({
                                  kind: 'discount',
                                  id: x.id,
                                  action: 'approve',
                                  label: 'Approve discount',
                                })
                              }
                            >
                              Approve
                            </button>
                            <button
                              className="text-danger"
                              onClick={() =>
                                setDecide({
                                  kind: 'discount',
                                  id: x.id,
                                  action: 'reject',
                                  label: 'Reject discount',
                                })
                              }
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </Td>
                    </tr>
                  ))}
                </Table>
                <Pager {...discounts.data.meta} onPage={setDPage} />
              </>
            ) : discounts.loading ? (
              <Skeleton />
            ) : (
              <p className="text-sm text-muted">You do not have permission to view discounts.</p>
            ))}
        </Card>
      </div>
      <ConfirmDialog
        open={!!decide}
        title={`${decide?.label ?? ''}?`}
        message={
          decide?.action === 'mark-paid'
            ? 'Has the money been returned to the student? The backend will adjust the EMI/balance. This cannot be undone.'
            : decide?.action === 'approve'
              ? 'The record stays in the audit log even after approval.'
              : 'A reason is required to reject (saved in the audit log).'
        }
        danger={decide?.action === 'reject'}
        busy={busy || (decide?.action === 'reject' && reason.trim().length < 3)}
        onConfirm={doDecide}
        onClose={() => (setDecide(null), setReason(''))}
      >
        {decide?.action === 'reject' && (
          <Field label="Reason (min 3 letters)">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </Field>
        )}
      </ConfirmDialog>
    </>
  );
}
