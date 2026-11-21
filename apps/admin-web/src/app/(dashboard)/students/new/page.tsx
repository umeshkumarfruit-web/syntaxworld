'use client';

import Link from 'next/link';
import { type FormEvent, useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle, Select } from '@/components/ui';
import { api, ApiError, newKey, type Paged, qs } from '@/lib/api';
import { inr } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Batch, FeePlan } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Result = {
  student: { id: string; studentCode: string; fullName: string };
  feeAccountId: string | null;
  payment: { id: string; amount: string; mode: string; receiptNo: string | null } | null;
  temporaryPassword?: string;
  replayed: boolean;
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Offline admission: EK request (POST /admissions) - backend ek transaction mein student, Student ID,
 * enrollment, fee account, discount aur pehli payment banata hai. Beech mein error = kuch save nahi.
 */
export default function AdmissionPage() {
  const me = useMe();
  const [f, setF] = useState({
    fullName: '',
    phone: '',
    email: '',
    dob: '',
    gender: '',
    address: '',
    gName: '',
    gPhone: '',
    gRelation: 'father',
    batchId: '',
    admissionDate: today(),
    feePlanId: '',
    discKind: '',
    discValue: '',
    discReason: '',
    payAmount: '',
    payMode: 'cash',
    upiRef: '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [confirm, setConfirm] = useState(false);
  const [dupConfirm, setDupConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Result | null>(null);
  const key = useRef(newKey()); // retry/double-click par wahi key -> dobara admission nahi

  const batches = useLoad(
    () =>
      api<Paged<Batch>>(`/batches${qs({ pageSize: 100 })}`).then((r) =>
        r.data.filter((b) => ['upcoming', 'running'].includes(b.status)),
      ),
    [],
  );
  const batch = batches.data?.find((b) => b.id === f.batchId);
  const courseId = batch?.courses[0]?.id;
  const plans = useLoad(
    () =>
      courseId
        ? api<Paged<FeePlan>>(`/fee-plans${qs({ courseId, isActive: true, pageSize: 100 })}`).then((r) => r.data)
        : Promise.resolve([] as FeePlan[]),
    [courseId],
  );
  const plan = plans.data?.find((p) => p.id === f.feePlanId);
  const full = batch && batch.capacity && batch.enrolledCount >= batch.capacity;

  const body = useMemo(
    () => ({
      student: {
        fullName: f.fullName.trim(),
        ...(f.phone.trim() ? { phone: f.phone.trim() } : {}),
        ...(f.email.trim() ? { email: f.email.trim() } : {}),
        ...(f.dob ? { dob: f.dob } : {}),
        ...(f.gender ? { gender: f.gender } : {}),
        ...(f.address.trim() ? { address: f.address.trim() } : {}),
        ...(f.gName.trim() && f.gPhone.trim()
          ? { guardian: { name: f.gName.trim(), phone: f.gPhone.trim(), relation: f.gRelation } }
          : {}),
      },
      batchId: f.batchId,
      admissionDate: f.admissionDate,
      ...(f.feePlanId ? { feePlanId: f.feePlanId } : {}),
      ...(f.feePlanId && f.discKind && f.discValue
        ? { discount: { kind: f.discKind, value: Number(f.discValue), reason: f.discReason.trim() } }
        : {}),
      ...(f.feePlanId && f.payAmount
        ? {
            payment: {
              amount: Number(f.payAmount),
              mode: f.payMode,
              ...(f.payMode === 'upi' ? { upiReference: f.upiRef.trim() } : {}),
            },
          }
        : {}),
    }),
    [f],
  );

  function review(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!f.phone.trim() && !f.email.trim()) return setError('Either phone or email is required');
    if (f.payAmount && !f.feePlanId) return setError('Select a fee plan to take a payment');
    if (f.discKind && f.discReason.trim().length < 3) return setError('Enter a reason for the discount');
    setConfirm(true);
  }

  async function submit(confirmDuplicate = false) {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ data: Result }>('/admissions', {
        method: 'POST',
        body: { ...body, ...(confirmDuplicate ? { confirmDuplicate: true } : {}) },
        headers: body.payment ? { 'Idempotency-Key': key.current } : {},
      });
      setDone(r.data);
      setConfirm(false);
      setDupConfirm(false);
    } catch (e) {
      setConfirm(false);
      if (e instanceof ApiError && e.code === 'POSSIBLE_DUPLICATE') {
        setDupConfirm(true);
        setError(e.message);
      } else {
        setError((e as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <>
        <PageTitle title="Admission completed" />
        <Card>
          <div className="space-y-3 text-sm">
            <p>
              <b>{done.student.fullName}</b> · Student ID{' '}
              <span className="font-mono font-semibold">{done.student.studentCode}</span>
            </p>
            {done.payment && (
              <p>
                Payment: <span className="money">{inr(done.payment.amount)}</span> ({done.payment.mode.toUpperCase()}) ·
                Receipt <span className="font-mono">{done.payment.receiptNo}</span>{' '}
                <a
                  className="text-indigo underline"
                  href={`/api/proxy/payments/${done.payment.id}/receipt.pdf`}
                  target="_blank"
                  rel="noreferrer"
                >
                  PDF
                </a>
              </p>
            )}
            {done.temporaryPassword && (
              <Alert tone="success">
                Temporary app login password (shown only once):{' '}
                <span className="font-mono font-semibold">{done.temporaryPassword}</span>
              </Alert>
            )}
            <div className="flex flex-wrap gap-2">
              <Link href={`/students/${done.student.id}`}>
                <Button>Profile kholein</Button>
              </Link>
              {done.feeAccountId && (
                <Link href={`/fees/${done.feeAccountId}`}>
                  <Button variant="ghost">Fee account</Button>
                </Link>
              )}
              <Button variant="ghost" onClick={() => location.reload()}>
                New admission
              </Button>
            </div>
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageTitle title="Offline admission" />
      <form onSubmit={review} className="grid gap-6 xl:grid-cols-2">
        <Card title="1. Student details">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Full name *">
                <Input value={f.fullName} onChange={set('fullName')} required minLength={2} maxLength={120} />
              </Field>
            </div>
            <Field label="Phone">
              <Input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="+91..." />
            </Field>
            <Field label="Email">
              <Input type="email" value={f.email} onChange={set('email')} />
            </Field>
            <Field label="Date of birth">
              <Input type="date" value={f.dob} onChange={set('dob')} max={today()} />
            </Field>
            <Field label="Gender">
              <Select value={f.gender} onChange={set('gender')}>
                <option value="">-</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <div className="sm:col-span-2">
              <Field label="Address">
                <Input value={f.address} onChange={set('address')} maxLength={500} />
              </Field>
            </div>
            <Field label="Guardian name">
              <Input value={f.gName} onChange={set('gName')} />
            </Field>
            <Field label="Guardian phone">
              <Input value={f.gPhone} onChange={set('gPhone')} inputMode="tel" />
            </Field>
            <Field label="Relation">
              <Select value={f.gRelation} onChange={set('gRelation')}>
                <option value="father">Father</option>
                <option value="mother">Mother</option>
                <option value="guardian">Guardian</option>
                <option value="other">Other</option>
              </Select>
            </Field>
          </div>
        </Card>
        <div className="space-y-6">
          <Card title="2. Course & batch">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Batch * (branch is taken from the batch)">
                  <Select
                    value={f.batchId}
                    onChange={(e) => setF((x) => ({ ...x, batchId: e.target.value, feePlanId: '' }))}
                    required
                  >
                    <option value="">Select</option>
                    {batches.data?.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.branch.code} · {b.code} · {b.name} ({b.courses.map((c) => c.code).join(', ')}) —{' '}
                        {b.enrolledCount}
                        {b.capacity ? `/${b.capacity}` : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                {full && <Alert>This batch is full. The backend will block the admission.</Alert>}
              </div>
              <Field label="Admission date">
                <Input type="date" value={f.admissionDate} onChange={set('admissionDate')} max={today()} required />
              </Field>
            </div>
          </Card>
          <Card title="3. Fees">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Fee plan">
                  <Select value={f.feePlanId} onChange={set('feePlanId')} disabled={!batch}>
                    <option value="">Not now</option>
                    {plans.data?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {inr(p.totalAmount)} · {p.installmentCount} EMI
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              {can(me, 'fees.discount.apply') && f.feePlanId && (
                <>
                  <Field label="Discount">
                    <Select value={f.discKind} onChange={set('discKind')}>
                      <option value="">Nahi</option>
                      <option value="percent">% percent</option>
                      <option value="flat">₹ flat</option>
                    </Select>
                  </Field>
                  {f.discKind && (
                    <>
                      <Field label={f.discKind === 'percent' ? 'Percent' : 'Rupees'}>
                        <Input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={f.discValue}
                          onChange={set('discValue')}
                          required
                        />
                      </Field>
                      <div className="sm:col-span-2">
                        <Field
                          label="Discount reason"
                          hint="A discount above the limit waits for Super Admin approval."
                        >
                          <Input value={f.discReason} onChange={set('discReason')} required minLength={3} />
                        </Field>
                      </div>
                    </>
                  )}
                </>
              )}
              {can(me, 'fees.collect') && f.feePlanId && (
                <>
                  <Field label="Pehli payment (₹, optional)">
                    <Input type="number" min="1" step="0.01" value={f.payAmount} onChange={set('payAmount')} />
                  </Field>
                  {f.payAmount && (
                    <Field label="Mode">
                      <Select value={f.payMode} onChange={set('payMode')}>
                        <option value="cash">Cash</option>
                        <option value="upi">UPI</option>
                      </Select>
                    </Field>
                  )}
                  {f.payAmount && f.payMode === 'upi' && (
                    <div className="sm:col-span-2">
                      <Field label="UPI reference (UTR)">
                        <Input value={f.upiRef} onChange={set('upiRef')} required pattern="[A-Za-z0-9-]{6,60}" />
                      </Field>
                    </div>
                  )}
                </>
              )}
            </div>
            <p className="mt-3 text-xs text-muted">
              Total, discount and balance are calculated by the backend. Card number / CVV is never collected.
            </p>
          </Card>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" className="w-full" disabled={busy || !f.batchId}>
            Review
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirm}
        title="Confirm admission"
        confirmLabel="Yes, complete admission"
        busy={busy}
        onClose={() => setConfirm(false)}
        onConfirm={() => submit(false)}
        message={
          <ul className="space-y-1">
            <li>
              Student: <b>{f.fullName}</b> ({f.phone || f.email})
            </li>
            <li>
              Batch: <b>{batch ? `${batch.code} · ${batch.name}` : '-'}</b> · branch {batch?.branch.code}
            </li>
            <li>Admission date: {f.admissionDate}</li>
            <li>Fee plan: {plan ? `${plan.name} (${inr(plan.totalAmount)})` : 'not now'}</li>
            {body.discount && (
              <li>
                Discount: {f.discKind === 'percent' ? `${f.discValue}%` : inr(f.discValue)} — {f.discReason}
              </li>
            )}
            {body.payment && (
              <li>
                Payment: {inr(f.payAmount)} {f.payMode.toUpperCase()} {f.payMode === 'upi' && `(${f.upiRef})`}
              </li>
            )}
            <li className="pt-2 text-xs text-muted">
              Everything is saved together; if any step fails, nothing is saved.
            </li>
          </ul>
        }
      />
      <ConfirmDialog
        open={dupConfirm}
        title="Possible duplicate student"
        message={error}
        confirmLabel="Admit anyway"
        danger
        busy={busy}
        onClose={() => setDupConfirm(false)}
        onConfirm={() => submit(true)}
      />
    </>
  );
}
