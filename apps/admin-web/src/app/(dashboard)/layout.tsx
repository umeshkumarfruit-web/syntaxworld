'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { can, type Me, MeContext } from '@/lib/session-context';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', perm: null },
  { href: '/students', label: 'Students', perm: 'students.read' },
  { href: '/fees', label: 'Fees & EMI', perm: 'fees.read' },
  { href: '/payments', label: 'Payments', perm: 'payments.read' },
] as const;

const STAFF_ROLES = ['super_admin', 'branch_admin'];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [denied, setDenied] = useState(false);
  const path = usePathname();
  const router = useRouter();

  useEffect(() => {
    api<{ data: Me }>('/auth/me')
      .then((r) => {
        if (!r.data.roles.some((x) => STAFF_ROLES.includes(x.key))) setDenied(true);
        setMe(r.data);
      })
      .catch(() => router.replace('/login'));
  }, [router]);

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-csrf': '1' } });
    router.replace('/login');
  }

  if (!me) return <div className="p-10 text-sm text-muted">Load ho raha hai...</div>;
  if (denied) {
    return (
      <div className="p-10">
        <p className="mb-4 text-sm">Yeh panel sirf Super Admin aur Branch Admin ke liye hai. Mobile app use karein.</p>
        <button className="text-indigo underline" onClick={logout}>
          Logout
        </button>
      </div>
    );
  }

  const roleLabel = me.roles
    .map((r) => (r.branch ? `${r.name} · ${r.branch.code}` : r.name))
    .join(', ');

  return (
    <MeContext.Provider value={me}>
      <div className="flex min-h-screen">
        <aside className="hidden w-60 shrink-0 flex-col bg-gradient-to-b from-midnight to-midnight-2 p-5 text-white md:flex">
          <div className="mb-8">
            <div className="font-display text-lg font-semibold">Syntax World</div>
            <div className="text-xs text-white/60">{me.institute.name}</div>
          </div>
          <nav className="flex-1 space-y-1">
            {NAV.filter((n) => !n.perm || can(me, n.perm)).map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className={`block rounded-lg px-3 py-2 text-sm ${
                  path.startsWith(n.href) ? 'bg-white/15 font-medium' : 'text-white/75 hover:bg-white/10'
                }`}
              >
                {n.label}
              </Link>
            ))}
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between gap-3 border-b border-line bg-white px-4 py-3 md:px-8">
            <nav className="flex gap-3 text-sm md:hidden">
              {NAV.filter((n) => !n.perm || can(me, n.perm)).map((n) => (
                <Link key={n.href} href={n.href} className={path.startsWith(n.href) ? 'font-semibold' : ''}>
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-4 text-sm">
              <div className="text-right">
                <div className="font-medium">{me.user.email ?? me.user.phone}</div>
                <div className="text-xs text-muted">{roleLabel}</div>
              </div>
              <button onClick={logout} className="rounded-lg border border-line px-3 py-1.5 hover:bg-pearl">
                Logout
              </button>
            </div>
          </header>
          <main className="flex-1 p-4 md:p-8">{children}</main>
        </div>
      </div>
    </MeContext.Provider>
  );
}
