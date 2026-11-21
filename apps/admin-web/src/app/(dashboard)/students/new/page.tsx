'use client';

import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Input, Money, PageTitle, Select } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import type { Batch, Branch, FeePlan } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Created = {
  student: { id: string; studentCode: string; fullName: string };
  temporaryPassword?: string;
};

/** Admission: student banao -> batch mein enroll (fee plan ke saath fee account + EMI ban jaate hain) */
export default function NewAdmissionPage() {
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const [branchId, setBranchId] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [batchId, setBatchId] = useState('');
  const [planId, setPlanId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [plans, setPlans] = useState<FeePlan[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{
    created: Created;
    feeAccountId: string | null;
  } | null>(null);

  useEffect(() => {
    if (!branchId && branches.data?.length) setBranchId(branches.data[0].id);
  }, [branches.data, branchId]);

  useEffect(() => {
    setBatchId('');
    if (!branchId) return;
    api<Paged<Batch>>(`/batches${qs({ branchId, pageSize: 100 })}`)
      .then((r) => setBatches(r.data.filter((b) => b.status !== 'completed')))
      .catch((e: Error) => setError(e.message));
  }, [branchId]);

  const batch = batches.find((b) => b.id === batchId);
  useEffect(() => {
    setPlanId('');
    setPlans([]);
    const courseIds = batch?.courses.map((c) => c.id) ?? [];
    if (!courseIds.length) return;
    Promise.all(
      courseIds.map((courseId) =>
        api<Paged<FeePlan>>(`/fee-plans${qs({ courseId, isActive: true, pageSize: 100 })}`).then((r) => r.data),
      ),
    )
      .then((xs) => setPlans(xs.flat()))
      .catch((e: Error) => setError(e.message));
  }, [batch]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!phone && !email) {
      setError('Phone ya email mein se ek zaroori hai');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const created = (
        await api<{ data: Created }>('/students', {
          method: 'POST',
          body: {
            branchId,
            fullName: fullName.trim(),
            ...(phone ? { phone: phone.trim() } : {}),
            ...(email ? { email: email.trim() } : {}),
            ...(guardianName && guardianPhone
              ? {
                  guardian: {
                    name: guardianName.trim(),
                    phone: guardianPhone.trim(),
                    relation: 'father',
                    isPrimary: true,
                  },
                }
              : {}),
          },
        })
      ).data;
      let feeAccountId: string | null = null;
      if (batchId) {
        const studentId = created.student.id;
        const en = await api<{ data: { feeAccount?: { id: string } | null } }>('/enrollments', {
          method: 'POST',
          body: {
            studentId,
            batchId,
            ...(planId ? { feePlanId: planId } : {}),
          },
        });
        feeAccountId = en.data.feeAccount?.id ?? null;
      }
      setDone({ created, feeAccountId });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <>
        <PageTitle title="Admission ho gaya" />
        <Card>
          <div className="space-y-2 text-sm">
            <p>
              <b>{done.created.student.fullName}</b> ·{' '}
              <span className="font-mono">{done.created.student.studentCode}</span>
            </p>
            {done.created.temporaryPassword && (
              <Alert tone="success">
                App login ka temporary password:{' '}
                <span className="font-mono font-semibold">{done.created.temporaryPassword}</span>
                <br />
                Yeh sirf ek baar dikhega. Student ko abhi bata dein.
              </Alert>
            )}
            <div className="flex gap-2 pt-2">
              {done.feeAccountId && (
                <Link href={`/fees/${done.feeAccountId}`}>
                  <Button>Fees lein</Button>
                </Link>
              )}
              <Link href="/students">
                <Button variant="ghost">Students list</Button>
              </Link>
            </div>
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageTitle title="Naya admission" />
      <form onSubmit={submit} className="grid max-w-3xl gap-6">
        <Card title="Student">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Branch">
              <Select value={branchId} onChange={(e) => setBranchId(e.target.value)} required>
                {branches.data?.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Poora naam">
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                minLength={2}
                maxLength={120}
              />
            </Field>
            <Field label="Phone" hint="+91 ke saath ya 10 digit">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
            </Field>
            <Field label="Email (optional)">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Guardian ka naam (optional)">
              <Input value={guardianName} onChange={(e) => setGuardianName(e.target.value)} />
            </Field>
            <Field label="Guardian phone">
              <Input value={guardianPhone} onChange={(e) => setGuardianPhone(e.target.value)} inputMode="tel" />
            </Field>
          </div>
        </Card>
        <Card title="Batch aur fees">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Batch (optional)">
              <Select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                <option value="">Abhi nahi</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name} ({b.enrolledCount}/{b.capacity})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Fee plan">
              <Select value={planId} onChange={(e) => setPlanId(e.target.value)} disabled={!batchId}>
                <option value="">Bina plan</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · ₹{p.totalAmount} · {p.installmentCount} EMI
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {plans.find((p) => p.id === planId) && (
            <p className="mt-3 text-sm text-muted">
              Kul fees: <Money v={plans.find((p) => p.id === planId)!.totalAmount} />
            </p>
          )}
        </Card>
        {error && <Alert>{error}</Alert>}
        <div>
          <Button type="submit" disabled={busy || !branchId}>
            {busy ? 'Save ho raha hai...' : 'Admission karein'}
          </Button>
        </div>
      </form>
    </>
  );
}
