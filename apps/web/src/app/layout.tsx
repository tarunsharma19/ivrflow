import type { Metadata } from 'next';
import './globals.css';
import Providers from './providers';
import LayoutShell from '../components/LayoutShell';

export const metadata: Metadata = {
  title: 'IVRFlow — Outbound IVR Campaigns',
  description: 'Open-source outbound IVR campaign platform with Plivo/Twilio, DTMF capture, and WhatsApp/SMS automations.',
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
