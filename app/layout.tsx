import './globals.css';
import Script from 'next/script';
import TactileFeedbackProvider from '@/components/TactileFeedbackProvider';
import AutoUpdateWatcher from '@/components/AutoUpdateWatcher';

// Creator & Concept: Niño Jose B. Seriosa — Cordillera School of Digital Arts, Inc.
export const metadata = {
  title: 'The Terminal',
  description: 'A calm, unified submissions workspace',
  authors: [{ name: 'Niño Jose B. Seriosa' }],
  creator: 'Niño Jose B. Seriosa',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/terminal-emblem.svg?v=2.8.38', type: 'image/svg+xml' },
      { url: '/terminal-emblem.webp?v=2.8.38', sizes: '512x512', type: 'image/webp' },
    ],
    shortcut: [{ url: '/terminal-emblem.svg?v=2.8.38', type: 'image/svg+xml' }],
    apple: [{ url: '/terminal-emblem.webp?v=2.8.38', sizes: '512x512', type: 'image/webp' }],
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#06090E',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <TactileFeedbackProvider />
        {children}
        <AutoUpdateWatcher />
        <Script id="pwa-service-worker" strategy="afterInteractive">
          {`if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); }); }`}
        </Script>
      </body>
    </html>
  );
}
