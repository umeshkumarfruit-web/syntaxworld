'use client';

import { type FormEvent, useState } from 'react';
import { useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session-context';

export default function ProfilePage() {
  const me = useMe();
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (next !== again) return setError('Dono naye password same nahi hain');
    setBusy(true);
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: { currentPassword: cur, newPassword: next },
      });
      setCur('');
      setNext('');
      setAgain('');
      toast('Password badal gaya. Baaki devices se logout ho gaye.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle title="Profile" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Account">
          <dl className="grid grid-cols-[120px_1fr] gap-y-2 text-sm">
            <dt className="text-muted">Email</dt>
            <dd>{me.user.email ?? '-'}</dd>
            <dt className="text-muted">Phone</dt>
            <dd>{me.user.phone ?? '-'}</dd>
            <dt className="text-muted">Institute</dt>
            <dd>{me.institute.name}</dd>
            <dt className="text-muted">Roles</dt>
            <dd>{me.roles.map((r) => (r.branch ? `${r.name} (${r.branch.code})` : r.name)).join(', ')}</dd>
          </dl>
        </Card>
        <Card title="Password badlein">
          <form onSubmit={submit} className="space-y-4">
            <Field label="Abhi ka password">
              <Input
                type="password"
                autoComplete="current-password"
                value={cur}
                onChange={(e) => setCur(e.target.value)}
                required
              />
            </Field>
            <Field label="Naya password" hint="Kam se kam 10 characters; backend policy check karta hai.">
              <Input
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                required
                minLength={10}
              />
            </Field>
            <Field label="Naya password dobara">
              <Input
                type="password"
                autoComplete="new-password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                required
              />
            </Field>
            {error && <Alert>{error}</Alert>}
            <Button type="submit" disabled={busy}>
              {busy ? 'Badal raha hai...' : 'Password badlein'}
            </Button>
          </form>
        </Card>
      </div>
    </>
  );
}
