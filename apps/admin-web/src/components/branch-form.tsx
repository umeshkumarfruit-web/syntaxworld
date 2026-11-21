'use client';

import { type FormEvent, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';

export type BranchFull = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
};

export function BranchForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial?: BranchFull;
  onSaved: (b: BranchFull) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState(initial?.code ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = {
        ...(initial ? {} : { code: code.trim().toUpperCase() }),
        name: name.trim(),
        ...(address.trim() ? { address: address.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
      };
      const r = initial
        ? await api<{ data: BranchFull }>(`/branches/${initial.id}`, {
            method: 'PATCH',
            body,
          })
        : await api<{ data: BranchFull }>('/branches', {
            method: 'POST',
            body,
          });
      onSaved(r.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {!initial && (
        <Field label="Branch code" hint="2-10 letters/numbers, jaise BR02. Baad mein nahi badalta.">
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            minLength={2}
            maxLength={10}
            pattern="[A-Za-z0-9]+"
          />
        </Field>
      )}
      <Field label="Branch ka naam">
        <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} />
      </Field>
      <Field label="Address">
        <Input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} />
      </Field>
      <Field label="Contact number">
        <Input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} inputMode="tel" />
      </Field>
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? 'Save ho raha hai...' : 'Save'}
        </Button>
      </div>
    </form>
  );
}
