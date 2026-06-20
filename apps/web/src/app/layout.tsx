import type { Metadata } from 'next';
import './globals.css';
import Providers from './providers';
import LayoutShell from '../components/LayoutShell';

export const metadata: Metadata = {
  title: 'Call Agent — Outbound Voice Campaigns',
  description: 'Multi-client outbound calling platform (Plivo, Hindi IVR).',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <Providers>
          <LayoutShell>{children}</LayoutShell>
        </Providers>
      </body>
    </html>
  );
}
