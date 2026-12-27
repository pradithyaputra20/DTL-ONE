import type { Metadata, Viewport } from 'next';
import { Inter, Plus_Jakarta_Sans, Spline_Sans_Mono } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const splineMono = Spline_Sans_Mono({
  subsets: ['latin'],
  weight: ['500'],
  variable: '--font-spline-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'DTL ONE | Personal Finance Platform',
    template: '%s | DTL ONE',
  },
  description:
    'Record transactions, manage multi-currency wallets, track budgets, goals, debts, and export CSV or XLSX reports in one workspace.',
  manifest: '/manifest.json',
  icons: {
    icon: '/brand/logo-dithsya.png',
    apple: '/brand/logo-dithsya.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#11130F',
};

const themeInitScript = `
(function(){
  try {
    var t = localStorage.getItem('dtl-one-theme');
    if (t === 'dark') document.documentElement.classList.add('dark');
  } catch(e){}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${plusJakarta.variable} ${splineMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..24,300..600,0..1,0&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="bg-surface-container text-on-surface antialiased min-h-screen">
        {children}
      </body>
    </html>
  );
}
