'use client';

import { useRef, useState, type FormEvent } from 'react';
import { GradientFloor } from '@/components/ui/GradientFloor';
import { OtpInput } from '@/components/ui/OtpInput';

export default function LoginPage() {
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [showAccessCode, setShowAccessCode] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const codeRef = useRef('');

  function updateCode(value: string) {
    codeRef.current = value;
    setCode(value);
  }

  function toggleCodeForm() {
    setCodeOpen(open => !open);
    updateCode('');
    setError('');
    setIsVerified(false);
    setShowAccessCode(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setShowAccessCode(false);
    setIsSubmitting(true);
    setError('');
    setIsVerified(false);
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: codeRef.current }),
        signal: AbortSignal.timeout(8_000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.ok !== true) {
        throw new Error(result?.error || 'Unable to sign in. Please try again.');
      }
      setIsVerified(true);
      try {
        window.sessionStorage.removeItem('terminal_session_timeout');
        window.sessionStorage.removeItem('terminal_session_locked');
        window.sessionStorage.removeItem('terminal_session');
        window.localStorage.removeItem('terminal_session');
        window.localStorage.removeItem('terminal_session_revoked');
      } catch { /* The signed HttpOnly server session remains authoritative. */ }
      window.location.assign('/');
    } catch (caught) {
      if (caught instanceof DOMException && ['AbortError', 'TimeoutError'].includes(caught.name)) {
        setError('Login request timed out. Please try again.');
      } else if (caught instanceof TypeError) {
        setError('Login request failed. Please check your connection and try again.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Unable to sign in. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const buttonClass = 'inline-flex min-h-[44px] w-full items-center justify-center rounded-[10px] bg-[#B55923] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#5A332F] focus:outline-none focus:ring-4 focus:ring-[#2B5867]/20 disabled:cursor-not-allowed disabled:opacity-50';

  return <main className="relative isolate flex min-h-screen w-full items-center justify-center overflow-x-hidden bg-transparent px-4 py-8 sm:px-6">
    <GradientFloor />
    <section className="relative z-10 w-full max-w-md rounded-2xl border border-[#322124]/[0.14] bg-white p-8 text-center shadow-[0_20px_50px_-12px_rgba(13,43,62,0.14)] sm:p-10" aria-labelledby="login-title">
      <button type="button" role="button" aria-label="Enter access code" aria-expanded={codeOpen} onClick={toggleCodeForm} disabled={isSubmitting} className="mx-auto flex h-12 w-12 cursor-pointer items-center justify-center border-0 bg-transparent p-0 transition focus:outline-none focus:ring-2 focus:ring-[#2B5867] disabled:cursor-not-allowed"><svg viewBox="0 0 100 100" aria-hidden="true" className="h-12 w-12"><path fill="#06090E" d="M 0 56 A 56 56 0 0 1 56 0 L 56 26 A 30 30 0 0 0 26 56 Z"/><rect x="64" y="0" width="36" height="26" fill="#12303C"/><path fill="#B55923" d="M 35 56 A 21 21 0 0 1 56 35 L 56 100 L 35 100 Z"/><circle cx="80" cy="85" r="14" fill="#B55923"/></svg></button>
      <p className="mt-5 text-[11px] font-semibold uppercase tracking-[.16em] text-[#322124]">CORDILLERA SCHOOL OF DIGITAL ARTS</p>
      <h1 id="login-title" className="mt-2 text-2xl font-semibold tracking-tight text-[#06090E]">The Terminal</h1>
      <p className="mt-2 text-sm leading-6 text-[#322124]">Secure registrar workspace access</p>

      {codeOpen ? <form ref={formRef} onSubmit={submit} className="mt-7 space-y-4">
        <OtpInput
          length={6}
          separator
          autoFocus
          numeric
          masked={!showAccessCode}
          onToggleMask={() => setShowAccessCode(previous => !previous)}
          value={code}
          onChange={updateCode}
          onComplete={completedCode => {
            codeRef.current = completedCode;
            formRef.current?.requestSubmit();
          }}
          status={isVerified ? 'success' : isSubmitting ? 'verifying' : error ? 'error' : 'idle'}
          errorMessage={error}
          disabled={isSubmitting}
          label="6-digit access code"
          className="text-left"
        />
        <button type="submit" disabled={isSubmitting || code.length !== 6} className={buttonClass}>{isSubmitting ? 'Signing in…' : 'Continue'}</button>
      </form> : <p className="mt-7 text-xs leading-5 text-[#322124]">Authorized personnel access only</p>}
    </section>
  </main>;
}
