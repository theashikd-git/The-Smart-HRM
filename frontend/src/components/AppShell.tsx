'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '@/store/auth';
import { navFor, ROLE_INFO } from '@/lib/nav';
import { usePermissions } from '@/lib/permissions';
import { Logo } from './Logo';
import { ForcePasswordChange } from './ForcePasswordChange';

/**
 * Portal layout used by every signed-in screen: a fixed sidebar on large
 * screens (logo + navigation), a top bar with the page title and account,
 * and the page content in one aligned column. On small screens the sidebar
 * becomes a slide-in menu.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { ready, token, user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const { can } = usePermissions();

  useEffect(() => {
    if (ready && !token) router.replace('/login');
  }, [ready, token, router]);

  useEffect(() => setMenuOpen(false), [pathname]);

  // expired session: sign out and go to the login page
  useEffect(() => {
    const onUnauthorized = () => {
      logout();
      router.replace('/login');
    };
    window.addEventListener('hrm:unauthorized', onUnauthorized);
    return () => window.removeEventListener('hrm:unauthorized', onUnauthorized);
  }, [logout, router]);

  if (!ready || !token || !user) return null;
  const info = { ...ROLE_INFO[user.role], nav: navFor(user.role, can) };
  // the longest matching link wins, so /roster/approvals marks Roster Approvals, not Duty Roster
  const current = info.nav
    .filter((n) => n.href && (pathname === n.href || pathname.startsWith(`${n.href}/`)))
    .sort((a, b) => b.href!.length - a.href!.length)[0];
  const initials = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();

  const nav = (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4">
      <ul className="space-y-1 text-sm">
        {info.nav.map((item) => {
          const active = item === current;
          return (
            <li key={item.label}>
              {item.href ? (
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center rounded-md px-3 py-2 font-medium transition ${
                    active ? 'bg-brand-50 text-brand-700' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </Link>
              ) : (
                <span className="flex items-center justify-between rounded-md px-3 py-2 text-slate-400" title="Coming in a later module">
                  {item.label}
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-400">Soon</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );

  const sidebar = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-16 shrink-0 items-center border-b px-5">
        <Logo size={32} />
      </div>
      {nav}
      <div className="border-t p-4 text-xs text-slate-500">Signed in as {info.label}</div>
    </div>
  );

  return (
    <div className="min-h-screen">
      {/* Sidebar: fixed on large screens */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r lg:block print:!hidden">{sidebar}</aside>

      {/* Sidebar: slide-in menu on small screens */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMenuOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 max-w-[80%] shadow-xl">{sidebar}</aside>
        </div>
      )}

      <div className="flex min-h-screen flex-col lg:pl-64 print:!pl-0">
        <header className="sticky top-0 z-20 flex h-16 print:!hidden shrink-0 items-center gap-3 border-b bg-white/95 px-4 backdrop-blur sm:px-5 lg:px-6">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="-ml-1 rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            aria-label="Open menu"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M3 5h14M3 10h14M3 15h14" />
            </svg>
          </button>
          <div className="lg:hidden">
            <Logo size={28} showText={false} />
          </div>
          <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-slate-800">{current?.label ?? 'Smart HRM'}</h1>
          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <div className="text-sm font-medium text-slate-800">{user.name}</div>
              <div className="text-xs text-slate-500">{info.label}</div>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700" aria-hidden>
              {initials}
            </span>
            <button
              onClick={() => {
                logout();
                router.replace('/login');
              }}
              className="rounded-md border px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
            >
              Log out
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-5 sm:px-5 lg:px-6 print:p-0">
          <div className="w-full max-w-[1600px] print:max-w-none">{user.mustChangePassword ? <ForcePasswordChange /> : children}</div>
        </main>
      </div>
    </div>
  );
}
