'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getToken, getUser, clearAuth } from '../lib/auth';

export default function LayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (pathname === '/login') {
      setReady(true);
      return;
    }
    if (!getToken()) {
      router.replace('/login');
    } else {
      setReady(true);
    }
  }, [pathname, router]);

  if (!ready) return null;

  if (pathname === '/login') return <>{children}</>;

  const user = getUser();

  function logout() {
    clearAuth();
    router.push('/login');
  }

  const navLinks = [
    { href: '/clients', label: 'Clients' },
    { href: '/campaigns', label: 'Campaigns' },
    { href: '/calls', label: 'Calls' },
    { href: '/analytics', label: 'Analytics' },
  ];

  return (
    <>
      <nav className="border-b border-slate-200 bg-white shadow-sm">
        <div className="mx-auto max-w-7xl px-4">
          <div className="flex h-14 items-center justify-between">
            <div className="flex items-center gap-6">
              <Link href="/" className="text-lg font-bold text-brand-600">
                Call Agent
              </Link>
              <div className="flex gap-1 text-sm">
                {navLinks.map(({ href, label }) => (
                  <Link
                    key={href}
                    href={href}
                    className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                      pathname.startsWith(href)
                        ? 'bg-brand-50 text-brand-600'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </Link>
                ))}
              </div>
            </div>
            {user && (
              <div className="flex items-center gap-3 text-sm text-slate-600">
                <span className="hidden sm:inline">{user.name}</span>
                {user.globalRole === 'super_admin' && (
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                    Super Admin
                  </span>
                )}
                <button
                  onClick={logout}
                  className="rounded border border-slate-200 px-3 py-1 text-sm hover:bg-slate-50"
                >
                  Logout
                </button>
              </div>
            )}
          </div>
        </div>
      </nav>
      <div className="mx-auto max-w-7xl px-4 py-6">{children}</div>
    </>
  );
}
