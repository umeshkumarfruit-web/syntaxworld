'use client';

import { useState } from 'react';
import { Modal, useToast } from '@/components/ui/overlay';
import { Alert, Button, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';

type Row = { dueDate: string; amount: string };

const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** ymd + n mahine (31 tarikh wale mahine ke aakhri din par aa jaate hain) */
function addMonths(ymd: string, n: number) {
  const [y, m, d] = ymd.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  const t = new Date(Date.UTC(y, m - 1 + n, Math.min(d, last)));
  return t.toISOString().slice(0, 10);
}

/** Paise mein barabar; bacha hua aakhri EMI mein */
function split(pending: number, count: number, first: string, everyMonths: number): Row[] {
  const paise = Math.round(pending * 100);
  const each = Math.floor(paise / count);
  return Array.from({ length: count }, (_, i) => ({
    dueDate: addMonths(first, i * everyMonths),
    amount: ((i === count - 1 ? paise - each * (count - 1) : each) / 100).toFixed(2),
  }));
}

/**
 * Sirf is student ki bachi hui fees ki nayi EMI. Jama paisa aur doosre students par asar nahi.
 */
export function ChangeEmiModal({
  accountId,
  pending,
  openCount,
  onClose,
  onSaved,
}: {
  accountId: string;
  /** Bacha hua balance (rupees) */
  pending: string;
  openCount: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const total = Number(pending) || 0;
  const [count, setCount] = useState(String(Math.max(openCount, 1)));
  const [first, setFirst] = useState(todayYmd());
  const [every, setEvery] = useState('1');
  const [rows, setRows] = useState<Row[]>(() => split(total, Math.max(openCount, 1), todayYmd(), 1));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function reshape(c: string, f: string, e: string) {
    setCount(c);
    setFirst(f);
    setEvery(e);
    const n = Math.min(Math.max(Number(c) || 1, 1), 60);
    if (f) setRows(split(total, n, f, Math.max(Number(e) || 0, 0)));
  }

  const sum = rows.reduce((s, r) => s + Math.round((Number(r.amount) || 0) * 100), 0) / 100;
  const sumOk = Math.abs(sum - total) < 0.005;

  async function save() {
    setError('');
    if (!sumOk) return setError(`EMIs add up to ₹${sum.toFixed(2)}, but the pending fee is ₹${total.toFixed(2)}`);
    if (rows.some((r) => !r.dueDate)) return setError('Every EMI needs a due date');
    if (reason.trim().length < 3) return setError('Enter a reason (saved in the activity log)');
    setBusy(true);
    try {
      await api(`/fee-accounts/${accountId}/schedule`, {
        method: 'PUT',
        body: {
          installments: rows.map((r) => ({ dueDate: r.dueDate, amount: Number(r.amount) })),
          reason: reason.trim(),
        },
      });
      toast('EMI schedule updated');
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const setRow = (i: number, k: keyof Row, v: string) => setRows(rows.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  return (
    <Modal open wide title="Change EMIs for this student" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          The pending fee of <b className="text-ink">₹{total.toFixed(2)}</b> is split into new EMIs. Money already paid
          stays as it is, and other students on the same plan are not affected.
        </p>
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Number of EMIs">
            <Input
              type="number"
              min="1"
              max="60"
              value={count}
              onChange={(e) => reshape(e.target.value, first, every)}
            />
          </Field>
          <Field label="First EMI on">
            <Input type="date" min={todayYmd()} value={first} onChange={(e) => reshape(count, e.target.value, every)} />
          </Field>
          <Field label="Every (months)">
            <Input
              type="number"
              min="0"
              max="12"
              value={every}
              onChange={(e) => reshape(count, first, e.target.value)}
            />
          </Field>
        </div>
        <div className="space-y-1">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[4rem_1fr_1fr_2rem] items-center gap-2 text-sm">
              <span className="text-muted">EMI {i + 1}</span>
              <Input
                type="date"
                min={todayYmd()}
                value={r.dueDate}
                onChange={(e) => setRow(i, 'dueDate', e.target.value)}
              />
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={r.amount}
                onChange={(e) => setRow(i, 'amount', e.target.value)}
              />
              <button
                type="button"
                className="text-danger disabled:opacity-30"
                title="Remove this EMI"
                disabled={rows.length === 1}
                onClick={() => (setRows(rows.filter((_, j) => j !== i)), setCount(String(rows.length - 1)))}
              >
                ✕
              </button>
            </div>
          ))}
          <button
            type="button"
            className="text-xs text-indigo"
            onClick={() => {
              const last = rows[rows.length - 1]?.dueDate || first;
              setRows([...rows, { dueDate: addMonths(last, 1), amount: '0' }]);
              setCount(String(rows.length + 1));
            }}
          >
            + Add EMI
          </button>
          <p className={`text-xs ${sumOk ? 'text-muted' : 'text-danger'}`}>
            EMIs total ₹{sum.toFixed(2)} of ₹{total.toFixed(2)}
            {!sumOk && ` (${sum > total ? 'over' : 'short'} by ₹${Math.abs(sum - total).toFixed(2)})`}
          </p>
        </div>
        <Field label="Reason">
          <Input
            value={reason}
            maxLength={300}
            placeholder="e.g. Parent asked for smaller monthly EMIs"
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Saving…' : 'Save EMIs'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
