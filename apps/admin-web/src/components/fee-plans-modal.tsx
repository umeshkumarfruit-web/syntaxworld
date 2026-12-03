'use client';

import { useState } from 'react';
import { Modal, useToast } from '@/components/ui/overlay';
import { Alert, Button, Field, Input, Money } from '@/components/ui';
import { api, type Paged } from '@/lib/api';
import { useLoad } from '@/lib/use-load';

type Plan = {
  id: string;
  name: string;
  totalAmount: string;
  installmentCount: number;
  isActive: boolean;
  installments: { seq: number; dueAfterDays: number; amount: string }[];
};

type Row = { dueAfterDays: string; amount: string };

/** Paise mein barabar baanto; bacha hua aakhri EMI mein */
function split(total: number, count: number, gapDays: number): Row[] {
  const paise = Math.round(total * 100);
  const each = Math.floor(paise / count);
  return Array.from({ length: count }, (_, i) => ({
    dueAfterDays: String(i * gapDays),
    amount: ((i === count - 1 ? paise - each * (count - 1) : each) / 100).toFixed(2),
  }));
}

/** Course ke fee plans: Full payment / EMI. Admission form mein yahi plans dikhte hain. */
export function FeePlansModal({
  course,
  canManage,
  onClose,
}: {
  course: { id: string; code: string; title: string; baseFee: string; durationDays?: number | null };
  canManage: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const plans = useLoad(
    () => api<Paged<Plan>>(`/fee-plans?courseId=${course.id}&pageSize=100`).then((r) => r.data),
    [course.id],
  );
  const [form, setForm] = useState<null | { name: string; total: string; count: string; gap: string; rows: Row[] }>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function newPlan(count: number) {
    const total = Number(course.baseFee) || 0;
    setError('');
    setForm({
      name: count === 1 ? 'Full payment' : `${count} EMI`,
      total: total ? total.toFixed(2) : '',
      count: String(count),
      gap: '30',
      rows: split(total, count, 30),
    });
  }

  /** Total / EMI count / gap badle toh EMI dobara barabar baanto */
  function reshape(patch: Partial<{ total: string; count: string; gap: string }>) {
    if (!form) return;
    const next = { ...form, ...patch };
    const count = Math.min(Math.max(Number(next.count) || 1, 1), 60);
    next.rows = split(Number(next.total) || 0, count, Math.max(Number(next.gap) || 0, 0));
    if (patch.count !== undefined && /^(Full payment|\d+ EMI)$/.test(form.name)) {
      next.name = count === 1 ? 'Full payment' : `${count} EMI`;
    }
    setForm(next);
  }

  const sum = form ? form.rows.reduce((s, r) => s + Math.round((Number(r.amount) || 0) * 100), 0) / 100 : 0;
  const totalNum = form ? Number(form.total) || 0 : 0;
  const sumOk = form ? Math.abs(sum - totalNum) < 0.005 : true;

  async function save() {
    if (!form) return;
    setError('');
    if (form.name.trim().length < 2) return setError('Enter a plan name');
    if (!(totalNum > 0)) return setError('Enter the total fee');
    if (!sumOk) return setError(`EMIs add up to ₹${sum.toFixed(2)}, but the total is ₹${totalNum.toFixed(2)}`);
    setBusy(true);
    try {
      await api('/fee-plans', {
        method: 'POST',
        body: {
          courseId: course.id,
          name: form.name.trim(),
          totalAmount: totalNum,
          installments: form.rows.map((r, i) => ({
            seq: i + 1,
            dueAfterDays: Number(r.dueAfterDays) || 0,
            amount: Number(r.amount),
          })),
        },
      });
      toast('Fee plan created');
      setForm(null);
      plans.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(p: Plan) {
    try {
      await api(`/fee-plans/${p.id}`, { method: 'PATCH', body: { isActive: !p.isActive } });
      toast(p.isActive ? 'Plan turned off' : 'Plan turned on');
      plans.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Modal open wide title={`Fee plans: ${course.code} · ${course.title}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-xs text-muted">
          Active plans appear in the admission form. Changing a plan does not change the EMIs of students who are
          already enrolled.
        </p>
        {error && <Alert>{error}</Alert>}
        {plans.error && <Alert>{plans.error}</Alert>}

        <div className="space-y-2">
          {plans.data?.length === 0 && <p className="text-sm text-muted">No fee plans yet. Add one below.</p>}
          {plans.data?.map((p) => (
            <div key={p.id} className={`rounded-lg border border-line p-3 ${p.isActive ? '' : 'opacity-60'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium">
                  {p.name} · <Money v={p.totalAmount} /> · {p.installmentCount}{' '}
                  {p.installmentCount === 1 ? 'payment' : 'EMIs'}
                  {!p.isActive && <span className="ml-2 text-xs text-muted">(off)</span>}
                </div>
                {canManage && (
                  <button className="text-xs text-indigo" onClick={() => toggle(p)}>
                    {p.isActive ? 'Turn off' : 'Turn on'}
                  </button>
                )}
              </div>
              {p.installmentCount > 1 && (
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                  {p.installments.map((i) => (
                    <span key={i.seq}>
                      EMI {i.seq}: ₹{i.amount} · {i.dueAfterDays === 0 ? 'at admission' : `day ${i.dueAfterDays}`}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {canManage && !form && (
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => newPlan(1)}>
              + Full payment
            </Button>
            <Button
              onClick={() =>
                newPlan(course.durationDays ? Math.min(Math.max(Math.round(course.durationDays / 30), 2), 60) : 3)
              }
            >
              + EMI plan
            </Button>
          </div>
        )}
        {!canManage && (
          <p className="text-xs text-muted">This course is shared by all branches; only Super Admin can add plans.</p>
        )}

        {form && (
          <div className="space-y-3 rounded-lg border border-line p-3">
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Plan name">
                <Input value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Field>
              <Field label="Total fee (₹)">
                <Input
                  type="number"
                  min="1"
                  step="0.01"
                  value={form.total}
                  onChange={(e) => reshape({ total: e.target.value })}
                />
              </Field>
              <Field label="Number of EMIs">
                <Input
                  type="number"
                  min="1"
                  max="60"
                  value={form.count}
                  onChange={(e) => reshape({ count: e.target.value })}
                />
              </Field>
              <Field label="Days between EMIs">
                <Input
                  type="number"
                  min="0"
                  max="365"
                  value={form.gap}
                  onChange={(e) => reshape({ gap: e.target.value })}
                />
              </Field>
            </div>
            <div className="space-y-1">
              {form.rows.map((r, i) => (
                <div key={i} className="grid grid-cols-[4rem_1fr_1fr] items-center gap-2 text-sm">
                  <span className="text-muted">EMI {i + 1}</span>
                  <Input
                    type="number"
                    min="0"
                    max="3650"
                    title="Due after (days from admission)"
                    value={r.dueAfterDays}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rows: form.rows.map((x, j) => (j === i ? { ...x, dueAfterDays: e.target.value } : x)),
                      })
                    }
                  />
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    title="Amount (₹)"
                    value={r.amount}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rows: form.rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)),
                      })
                    }
                  />
                </div>
              ))}
              <p className="text-xs text-muted">
                Left: due after N days from admission (0 = at admission). Right: amount.
              </p>
              <p className={`text-xs ${sumOk ? 'text-muted' : 'text-danger'}`}>
                EMIs total ₹{sum.toFixed(2)} of ₹{totalNum.toFixed(2)}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setForm(null)}>
                Cancel
              </Button>
              <Button onClick={save} disabled={busy}>
                {busy ? 'Saving…' : 'Save plan'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
