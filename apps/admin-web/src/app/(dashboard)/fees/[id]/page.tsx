'use client';

import { StudentPhoto } from '@/components/student-photo';
import { useParams } from 'next/navigation';
import { type FormEvent, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Money,
  PageTitle,
  Select,
  StatCard,
  StatusChip,
  Table,
  Td,
} from '@/components/ui';
import { ChangeEmiModal } from '@/components/change-emi-modal';
import { api, newKey } from '@/lib/api';
import { date, dateTime } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { FeeAccountDetail, Payment } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

export default function FeeAccountPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const acc = useLoad(() => api<{ data: FeeAccountDetail }>(`/fee-accounts/${id}`).then((r) => r.data), [id]);
  const a = acc.data;
  const [changing, setChanging] = useState(false);
  const openEmis = a ? a.installments.filter((i) => ['pending', 'partial', 'overdue'].includes(i.status)).length : 0;

  return (
    <>
      <PageTitle title={a ? a.student.fullName : 'Fee account'} />
      {acc.error && <Alert>{acc.error}</Alert>}
      {a && (
        <div className="space-y-6">
          <div className="flex items-center gap-4 text-sm text-muted">
            <StudentPhoto fileId={a.student.photoFileId} name={a.student.fullName} size="md" />
            <div>
              <span className="font-mono">{a.student.studentCode}</span> · {a.batch?.name} · {a.branch?.code} ·{' '}
              <StatusChip status={a.status} />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Net fees" value={a.netAmount} money sub={`Discount ₹${a.discountAmount}`} />
            <StatCard label="Paid" value={a.paidAmount} money />
            <StatCard label="Balance" value={a.balanceAmount} money />
            <StatCard label="Overdue EMI" value={String(a.installments.filter((i) => i.status === 'overdue').length)} />
          </div>
          <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
            <Card
              title="EMI schedule"
              action={
                can(me, 'fees.reschedule') &&
                a.status === 'open' &&
                Number(a.balanceAmount) > 0 && (
                  <Button variant="ghost" onClick={() => setChanging(true)}>
                    Change EMIs
                  </Button>
                )
              }
            >
              <Table head={['#', 'Due date', 'Amount', 'Paid', 'Remaining', 'Status']}>
                {a.installments.map((i) => (
                  <tr key={i.id}>
                    <Td>{i.seq}</Td>
                    <Td>{date(i.dueDate)}</Td>
                    <Td>
                      <Money v={i.amountDue} />
                    </Td>
                    <Td>
                      <Money v={i.amountPaid} />
                    </Td>
                    <Td>
                      {['paid', 'waived'].includes(i.status) ? (
                        '-'
                      ) : (
                        <Money
                          v={(Number(i.amountDue) - Number(i.amountPaid)).toFixed(2)}
                          className={Number(i.amountPaid) > 0 ? 'font-semibold text-danger' : ''}
                        />
                      )}
                    </Td>
                    <Td>
                      <StatusChip status={i.status} />
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
            {changing && (
              <ChangeEmiModal
                accountId={a.id}
                pending={a.balanceAmount}
                openCount={openEmis}
                onClose={() => setChanging(false)}
                onSaved={() => {
                  setChanging(false);
                  acc.reload();
                }}
              />
            )}
            {can(me, 'fees.collect') && a.status === 'open' && (
              <CollectForm accountId={a.id} balance={a.balanceAmount} onDone={acc.reload} />
            )}
          </div>
          <Card title="Payments">
            <Table head={['Date', 'Receipt', 'Mode', 'Amount', 'Status', '']} empty={a.payments.length === 0}>
              {a.payments
                .slice()
                .reverse()
                .map((p) => (
                  <tr key={p.id}>
                    <Td>{dateTime(p.receivedAt)}</Td>
                    <Td className="font-mono text-xs">{p.receiptNo ?? '-'}</Td>
                    <Td className="uppercase">{p.mode}</Td>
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
          </Card>
        </div>
      )}
    </>
  );
}

function CollectForm({ accountId, balance, onDone }: { accountId: string; balance: string; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<'cash' | 'upi'>('cash');
  const [upiReference, setUpi] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Payment | null>(null);
  // Ek form submission = ek key. Network fail par retry same key se (double entry nahi).
  const key = useRef(newKey());

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ data: Payment }>('/payments', {
        method: 'POST',
        headers: { 'idempotency-key': key.current },
        body: {
          feeAccountId: accountId,
          amount: Number(amount),
          mode,
          ...(mode === 'upi' ? { upiReference: upiReference.trim() } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      setLast(r.data);
      key.current = newKey();
      setAmount('');
      setUpi('');
      setNote('');
      onDone();
    } catch (err) {
      setError((err as Error).message);
      // server ne saaf mana kiya (4xx) toh agli koshish nayi key se
      if ((err as { status?: number }).status && (err as { status: number }).status < 500) key.current = newKey();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Collect fee">
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Amount (₹)"
          hint={`Balance: ₹${balance}. Any amount is fine: if a student pays less than the EMI, the rest stays pending on that EMI and can be paid later.`}
        >
          <Input
            type="number"
            inputMode="decimal"
            min="1"
            step="0.01"
            max={balance}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </Field>
        <Field label="Mode">
          <Select value={mode} onChange={(e) => setMode(e.target.value as 'cash' | 'upi')}>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
          </Select>
        </Field>
        {mode === 'upi' && (
          <Field label="UPI reference / UTR">
            <Input
              value={upiReference}
              onChange={(e) => setUpi(e.target.value)}
              required
              minLength={6}
              maxLength={60}
            />
          </Field>
        )}
        <Field label="Note (optional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </Field>
        {error && <Alert>{error}</Alert>}
        {last && (
          <Alert tone="success">
            {last.receiptNo} · ₹{last.amount} mil gaye.{' '}
            <a className="underline" href={`/api/proxy/payments/${last.id}/receipt.pdf`} target="_blank" rel="noopener">
              Open receipt
            </a>
          </Alert>
        )}
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Saving...' : 'Save payment'}
        </Button>
      </form>
    </Card>
  );
}
