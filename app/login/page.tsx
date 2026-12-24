'use client';

import { useState, type FormEvent } from 'react';
import Image from 'next/image';

export default function LoginPage() {
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  function toggleCodeForm() {
    setCodeOpen(open => !open);
    setCode('');
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError('');
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
        signal: controller.signal,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.ok !== true) {
        throw new Error(result?.error || 'Unable to sign in. Please try again.');
      }
      try {
        window.sessionStorage.removeItem('terminal_session_timeout');
        window.sessionStorage.removeItem('terminal_session_locked');
        window.sessionStorage.removeItem('terminal_session');
        window.localStorage.removeItem('terminal_session');
        window.localStorage.removeItem('terminal_session_revoked');
      } catch { /* The signed HttpOnly server session remains authoritative. */ }
      window.location.assign('/');
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') {
        setError('Login request timed out. Please try again.');
      } else if (caught instanceof TypeError) {
        setError('Login request failed. Please check your connection and try again.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Unable to sign in. Please try again.');
      }
    } finally {
      window.clearTimeout(timeout);
      setIsSubmitting(false);
    }
  }

  const inputClass = 'min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base tracking-[.35em] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-100';
  const buttonClass = 'inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-50';

  return <main className="flex min-h-screen w-full items-center justify-center overflow-x-hidden bg-[#F8FAFC] px-4 py-8 sm:px-6">
    <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm sm:p-10" aria-labelledby="login-title">
      <button type="button" role="button" aria-label="Enter access code" aria-expanded={codeOpen} onClick={toggleCodeForm} disabled={isSubmitting} className="mx-auto flex min-h-[48px] min-w-[48px] cursor-pointer items-center justify-center rounded-2xl border border-slate-200 bg-white transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-slate-300 disabled:cursor-not-allowed"><Image src="/terminal-emblem.svg" alt="" aria-hidden="true" width={40} height={40} /></button>
      <p className="mt-5 text-[11px] font-semibold uppercase tracking-[.16em] text-slate-500">CORDILLERA SCHOOL OF DIGITAL ARTS</p>
      <h1 id="login-title" className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">The Terminal</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">Secure registrar workspace access</p>

      {codeOpen ? <form onSubmit={submit} className="mt-7 space-y-4">
        <label className="sr-only" htmlFor="access-code">6-digit access code</label>
        <input id="access-code" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" autoFocus required value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className={inputClass} placeholder="Enter 6-digit code" />
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-left text-sm leading-5 text-rose-800">{error}</p>}
        <button type="submit" disabled={isSubmitting || code.length !== 6} className={buttonClass}>{isSubmitting ? 'Signing in…' : 'Continue'}</button>
      </form> : <p className="mt-7 text-xs leading-5 text-slate-500">Authorized personnel access only</p>}
    </section>
  </main>;
}
