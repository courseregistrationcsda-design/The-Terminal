'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Image from 'next/image';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

type NavigatorWithStandalone = Navigator & { standalone?: boolean };

// TODO (Production Restore): Set to false to re-enable the Option A Strict Install-Only Gate
const SUSPEND_INSTALL_GATE_FOR_DEV = false;

export default function InstallGate({ children }: { children: ReactNode }) {
  if (SUSPEND_INSTALL_GATE_FOR_DEV) return <>{children}</>;
  return <EnforcedInstallGate>{children}</EnforcedInstallGate>;
}

function EnforcedInstallGate({ children }: { children: ReactNode }) {
  const [isStandalone, setIsStandalone] = useState<boolean | null>(null);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installFeedback, setInstallFeedback] = useState('');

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
    if (!deferredPrompt) {
      setInstallFeedback(/iPad|iPhone|iPod/.test(navigator.userAgent)
        ? "Tap Safari's Share icon (⎋) → Add to Home Screen, then open The Terminal."
        : 'In Safari: File → Add to Dock (or use your browser\'s Install icon in the address bar).');
      return;
    }
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  };

  return (
    <main className="install-gate-page">
      <section className="login-popout-card install-gate-card" aria-labelledby="install-gate-title">
        <div className="install-gate-icon !bg-white" aria-hidden="true"><Image src="/terminal-emblem.svg" alt="" aria-hidden="true" width={56} height={56} className="h-14 w-14" /></div>
        <p className="install-gate-overline">INTERNAL WORKSPACE · INSTALLATION REQUIRED</p>
        <h1 id="install-gate-title">Install The Terminal</h1>
        <p className="install-gate-subtitle">
          This internal registrar workspace must be installed on your device before use.
        </p>
        <button type="button" className="tactile-btn install-gate-install-button" onClick={install}>
          Install The Terminal
        </button>
        {installFeedback && <p className="install-gate-feedback" role="status">{installFeedback}</p>}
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
