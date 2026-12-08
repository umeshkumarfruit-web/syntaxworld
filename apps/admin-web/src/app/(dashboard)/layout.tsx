'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ToastProvider } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { applyBrandColor } from '@/lib/brand-theme';
import { can, type Me, MeContext } from '@/lib/session-context';

type NavItem = {
  href: string;
  label: string;
  perm: string | null;
  saOnly?: boolean;
  /** Sirf ek-branch wale admin (SA Branches page se karta hai) */
  branchOnly?: boolean;
};

/** Menu chhupana security nahi hai - har API backend par permission check karti hai */
const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', perm: 'dashboard.read' },
      { href: '/reports', label: 'Reports', perm: 'reports.academic' },
    ],
  },
  {
    group: 'Organisation',
    items: [
      { href: '/staff', label: 'Staff & Employees', perm: 'staff.read' },
      { href: '/roles', label: 'Roles & Permissions', perm: 'roles.read' },
    ],
  },
  {
    group: 'Academics',
    items: [
      { href: '/students/new', label: 'New admission', perm: 'students.create' },
      { href: '/students', label: 'Students', perm: 'students.read' },
      { href: '/courses', label: 'Courses', perm: 'courses.read' },
      { href: '/batches', label: 'Batches', perm: 'batches.read' },
      { href: '/attendance', label: 'Student attendance', perm: 'attendance.read' },
      { href: '/student-requests', label: 'Student requests', perm: 'attendance.read' },
      { href: '/learning', label: 'Learning reports', perm: 'lms.reports.read' },
    ],
  },
  {
    group: 'Finance',
    items: [
      {
        href: '/finance',
        label: 'Financial overview',
        perm: 'reports.finance',
      },
      { href: '/fees', label: 'Fees & EMI', perm: 'fees.read' },
      { href: '/payments', label: 'Payments', perm: 'payments.read' },
    ],
  },
  {
    group: 'Operations',
    items: [
      { href: '/staff-attendance', label: 'Staff attendance', perm: 'attendance.staff.read' },
      { href: '/holidays', label: 'Holidays', perm: 'holidays.manage' },
      { href: '/attendance-zones', label: 'Attendance zones', perm: 'attendance.zones.manage' },
      { href: '/announcements', label: 'Announcements', perm: 'announcements.create' },
      { href: '/expenses', label: 'Expenses', perm: 'expenses.read' },
    ],
  },
  {
    group: 'Monitoring',
    items: [
      { href: '/activity', label: 'Admin activity', perm: 'audit.read' },
      { href: '/notifications', label: 'Notifications', perm: null },
    ],
  },
  {
    group: 'Developer',
    items: [{ href: '/dev', label: 'Developer console ↗', perm: 'developer.console' }],
  },
  {
    // Sabse last: Super Admin ko Branches, Branch Admin ko apni Branch settings
    group: 'Settings',
    items: [
      { href: '/settings/payment-gateway', label: 'Payment gateway', perm: 'finance.gateway.read' },
      { href: '/branches', label: 'Branches', perm: 'branches.read', saOnly: true },
      { href: '/branch-settings', label: 'Branch settings', perm: 'branches.profile.update', branchOnly: true },
    ],
  },
];

const STAFF_ROLES = ['super_admin', 'branch_admin', 'accountant', 'developer'];

function applyTheme(t: 'light' | 'dark') {
  document.documentElement.classList.toggle('dark', t === 'dark');
  try {
    localStorage.setItem('sw-theme', t);
  } catch {
    /* private mode */
  }
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [denied, setDenied] = useState(false);
  // Logo file na mile toh toota image nahi, initials
  const [logoFailed, setLogoFailed] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const path = usePathname();
  const router = useRouter();

  useEffect(() => {
    let t: 'light' | 'dark' = 'light';
    try {
      t = (localStorage.getItem('sw-theme') as 'light' | 'dark') ?? 'light';
    } catch {
      /* ignore */
    }
    setTheme(t);
    applyTheme(t);
    api<{ data: Me }>('/auth/me')
      .then((r) => {
        if (!r.data.roles.some((x) => STAFF_ROLES.includes(x.key))) setDenied(true);
        setMe(r.data);
      })
      .catch(() => router.replace('/login'));
  }, [router]);

  const loadUnread = useCallback(() => {
    api<{ data: { unreadCount: number } }>('/me/notifications/unread-count')
      .then((r) => setUnread(r.data.unreadCount))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!me) return;
    loadUnread();
    const t = setInterval(loadUnread, 60_000);
    window.addEventListener('sw-notifications', loadUnread);
    return () => {
      clearInterval(t);
      window.removeEventListener('sw-notifications', loadUnread);
    };
  }, [me, loadUnread]);

  useEffect(() => {
    setMenuOpen(false);
    setProfileOpen(false);
  }, [path]);

  async function logout() {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'x-csrf': '1' },
    });
    router.replace('/login');
  }

  // Sirf-developer account ka admin panel mein kaam nahi - apna alag /dev panel
  const devOnly = !!me && can(me, 'developer.console') && !can(me, 'dashboard.read');
  useEffect(() => {
    if (devOnly) router.replace('/dev');
  }, [devOnly, router]);

  useEffect(() => {
    if (me?.branding) document.title = `${me.branding.name} Admin`;
    applyBrandColor(me?.branding?.color);
  }, [me]);

  if (!me || devOnly) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-muted">Loading...</div>;
  }
  if (denied) {
    return (
      <div className="p-10">
        <p className="mb-4 text-sm">
          This panel is only for office staff (Admin, Accountant). Trainers and students should use the mobile app.
        </p>
        <button className="text-indigo underline" onClick={logout}>
          Logout
        </button>
      </div>
    );
  }

  const isSA = me.roles.some((r) => r.key === 'super_admin');
  const panel = isSA
    ? 'Super Admin'
    : me.roles.some((r) => r.key === 'branch_admin')
      ? 'Admin'
      : me.roles.some((r) => r.key === 'developer')
        ? 'Developer'
        : 'Staff';
  // Branch Admin ke liye Branches section band (URL se bhi)
  const saOnlyPage = NAV.some((g) =>
    g.items.some((n) => n.saOnly && (path === n.href || path.startsWith(`${n.href}/`))),
  );
  const roleLabel = me.roles.map((r) => (r.branch ? `${r.name} · ${r.branch.code}` : r.name)).join(', ');
  // Branch ki apni branding (Super Admin set karta hai) - warna institute ka naam
  const brandName = me.branding?.name ?? me.institute.name;
  const logoId = me.branding?.logoFileId ?? null;
  const brandLogo = logoId && logoFailed !== logoId ? logoId : null;
  const initials = brandName
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const sidebar = (
    <>
      <div className="mb-6 flex items-center gap-3">
        {brandLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/proxy/files/${brandLogo}/content`}
            onError={() => setLogoFailed(brandLogo)}
            alt={brandName}
            className="h-10 w-10 shrink-0 rounded-xl bg-white object-contain p-0.5"
          />
        ) : (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold font-display font-bold text-midnight">
            {initials}
          </div>
        )}
        <div className="min-w-0">
          <div className="truncate font-display text-base font-semibold">{brandName}</div>
          <div className="text-xs text-white/60">{panel} panel</div>
        </div>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto">
        {NAV.map((g) => {
          const items = g.items.filter(
            (n) => (!n.perm || can(me, n.perm)) && (!n.saOnly || isSA) && (!n.branchOnly || !isSA),
          );
          if (!items.length) return null;
          return (
            <div key={g.group}>
              <div className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-white/40">
                {g.group}
              </div>
              {items.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm ${
                    path === n.href || (path.startsWith(`${n.href}/`) && path !== '/students/new')
                      ? 'bg-white/15 font-medium text-white'
                      : 'text-white/75 hover:bg-white/10'
                  }`}
                >
                  {n.label}
                  {n.href === '/notifications' && unread > 0 && (
                    <span className="rounded-full bg-gold px-1.5 text-[11px] font-semibold text-midnight">
                      {unread}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          );
        })}
      </nav>
    </>
  );

  return (
    <MeContext.Provider value={me}>
      <ToastProvider>
        <div className="flex min-h-screen">
          <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-gradient-to-b from-midnight to-midnight-2 p-5 text-white lg:flex">
            {sidebar}
          </aside>
          {menuOpen && (
            <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setMenuOpen(false)}>
              <aside
                className="flex h-full w-72 flex-col bg-gradient-to-b from-midnight to-midnight-2 p-5 text-white"
                onClick={(e) => e.stopPropagation()}
              >
                {sidebar}
              </aside>
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-card px-4 py-3 md:px-8">
              <button
                className="rounded-lg border border-line px-2.5 py-1.5 lg:hidden"
                aria-label="Open menu"
                onClick={() => setMenuOpen(true)}
              >
                ☰
              </button>
              <div className="hidden font-display text-sm font-semibold text-muted sm:block">
                {brandName} ERP · {panel}
              </div>
              <div className="ml-auto flex items-center gap-2 text-sm">
                <button
                  className="rounded-lg border border-line px-2.5 py-1.5"
                  aria-label="Toggle theme"
                  title="Light / dark"
                  onClick={() => {
                    const t = theme === 'dark' ? 'light' : 'dark';
                    setTheme(t);
                    applyTheme(t);
                  }}
                >
                  {theme === 'dark' ? '☀' : '☾'}
                </button>
                <Link
                  href="/notifications"
                  aria-label={`Notifications (${unread} unread)`}
                  className="relative rounded-lg border border-line px-2.5 py-1.5"
                >
                  🔔
                  {unread > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 rounded-full bg-danger px-1.5 text-[10px] font-semibold text-white">
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )}
                </Link>
                <div className="relative">
                  <button
                    className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5"
                    aria-haspopup="menu"
                    aria-expanded={profileOpen}
                    onClick={() => setProfileOpen((x) => !x)}
                  >
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo text-xs font-semibold text-white">
                      {(me.user.fullName ?? me.user.email ?? me.user.phone ?? '?')[0].toUpperCase()}
                    </span>
                    <span className="hidden max-w-40 truncate md:inline">
                      {me.user.fullName ?? me.user.email ?? me.user.phone}
                    </span>
                  </button>
                  {profileOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 mt-2 w-64 rounded-xl border border-line bg-card p-2 shadow-xl"
                    >
                      <div className="border-b border-line px-3 py-2">
                        <div className="truncate font-medium">{me.user.fullName ?? me.user.email ?? me.user.phone}</div>
                        {me.user.fullName && (
                          <div className="truncate text-xs text-muted">{me.user.email ?? me.user.phone}</div>
                        )}
                        <div className="text-xs text-muted">{roleLabel}</div>
                      </div>
                      <Link role="menuitem" href="/profile" className="block rounded-lg px-3 py-2 hover:bg-pearl">
                        Profile & password
                      </Link>
                      <button
                        role="menuitem"
                        onClick={logout}
                        className="block w-full rounded-lg px-3 py-2 text-left text-danger hover:bg-pearl"
                      >
                        Logout
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </header>
            <main className="flex-1 p-4 md:p-8">
              {saOnlyPage && !isSA ? (
                <div className="text-sm text-muted">This section is available only to Super Admin.</div>
              ) : (
                children
              )}
            </main>
          </div>
        </div>
      </ToastProvider>
    </MeContext.Provider>
  );
}
