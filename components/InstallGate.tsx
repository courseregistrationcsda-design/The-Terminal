'use client';

import { useEffect, useState, type ReactNode } from 'react';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

type NavigatorWithStandalone = Navigator & { standalone?: boolean };

export default function InstallGate({ children }: { children: ReactNode }) {
  const [isStandalone, setIsStandalone] = useState<boolean | null>(null);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as NavigatorWithStandalone).standalone === true;
    setIsStandalone(standalone);

    const capturePrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const installed = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', capturePrompt);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', capturePrompt);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  if (isStandalone === null) {
    return <main className="install-gate-checking" aria-hidden="true" />;
  }

  if (isStandalone) return <>{children}</>;

  const install = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome !== 'accepted') setDeferredPrompt(null);
  };

  return (
    <main className="install-gate-page">
      <section className="login-popout-card install-gate-card" aria-labelledby="install-gate-title">
        <div className="install-gate-icon" aria-hidden="true">T.</div>
        <p className="install-gate-overline">INTERNAL WORKSPACE · INSTALLATION REQUIRED</p>
        <h1 id="install-gate-title">Install The Terminal</h1>
        <p className="install-gate-subtitle">
          This internal registrar workspace must be installed on your device before use.
        </p>
        {deferredPrompt && (
          <button type="button" className="tactile-btn install-gate-install-button" onClick={install}>
            Install The Terminal
          </button>
        )}
        <div className="install-gate-instructions">
          <section>
            <h2>iPhone / iPad (Safari)</h2>
            <p>Tap the Share icon (⎋) ➔ select Add to Home Screen ➔ open The Terminal from your Home Screen.</p>
          </section>
          <section>
            <h2>Desktop / Android (Chrome or Edge)</h2>
            <p>Click the Install icon in the address bar (or browser menu ➔ Install The Terminal) and launch the installed app.</p>
          </section>
        </div>
      </section>
      <footer className="login-copyright">Cordillera School of Digital Arts, Inc. All Rights Reserved 2027.</footer>
      <div className="mobile-landscape-guard" role="status" aria-live="polite">
        <div>
          <span aria-hidden="true">↻</span>
          <h2>Rotate Device to Portrait</h2>
          <p>The Terminal is designed for portrait use on mobile devices.</p>
        </div>
      </div>
    </main>
  );
}
