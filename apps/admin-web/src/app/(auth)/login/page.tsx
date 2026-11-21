'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';

function LoginForm() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const [slug, setSlug] = useState(process.env.NEXT_PUBLIC_INSTITUTE_SLUG ?? 'syntax-world');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf': '1' },
        body: JSON.stringify({
          instituteSlug: slug.trim(),
          identifier: identifier.trim(),
          password,
        }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as {
          error?: { code?: string; message?: string };
        };
        setError(
          j.error?.code === 'RATE_LIMITED'
            ? 'Too many attempts. Please try again in 1 minute.'
            : (j.error?.message ?? 'Login failed'),
        );
        return;
      }
      // sirf apne app ke andar wapas jaao (open redirect nahi)
      router.replace(next?.startsWith('/') && !next.startsWith('//') ? next : '/dashboard');
    } catch {
      setError('Could not connect to the server');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Institute">
        <Input value={slug} onChange={(e) => setSlug(e.target.value)} required autoComplete="organization" />
      </Field>
      <Field label="Email or phone">
        <Input
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          required
          autoComplete="username"
          autoFocus
        />
      </Field>
      <Field label="Password">
        <Input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
        />
      </Field>
      {error && <Alert>{error}</Alert>}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? 'Signing in...' : 'Login'}
      </Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-midnight to-midnight-2 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-card p-8 shadow-2xl">
        <div className="mb-6">
          <div className="font-display text-xl font-semibold">Syntax World</div>
          <div className="text-sm text-muted">Admin panel</div>
        </div>
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
