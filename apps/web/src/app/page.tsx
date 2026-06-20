import Link from 'next/link';

const sections = [
  { href: '/clients', title: 'Clients', desc: 'Create and manage businesses you call for.' },
  { href: '/campaigns', title: 'Campaigns', desc: 'Build Hindi IVR campaigns under a client.' },
  { href: '/calls', title: 'Call logs', desc: 'Browse calls, DTMF responses, recordings.' },
  { href: '/analytics', title: 'Analytics', desc: 'Per-campaign and per-client metrics.' },
];

export default function Home() {
  return (
    <main className="space-y-8">
      <header>
        <h1 className="text-3xl font-semibold">IVRFlow</h1>
        <p className="text-slate-600">
          Open-source outbound IVR campaigns: upload contacts, place calls, capture DTMF, automate follow-ups.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {sections.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-500 hover:shadow"
          >
            <h2 className="text-lg font-medium">{s.title}</h2>
            <p className="mt-1 text-sm text-slate-600">{s.desc}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
