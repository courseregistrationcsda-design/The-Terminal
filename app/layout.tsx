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
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#18181B',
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
