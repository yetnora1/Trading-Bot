import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'trench observer',
  description:
    'Read-only dashboard for a personal Solana memecoin observer & paper-first trading system. Risk scores are estimates, not guarantees.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
