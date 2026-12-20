'use client';

import { useEffect, useState, type FormEvent } from 'react';

type LoginMode = 'owner' | 'staff';

export default function LoginPage() {
  const [ownerMode, setOwnerMode] = useState(false);
  const [code, setCode] = useState('');
  const [hasActiveStaff, setHasActiveStaff] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5_000);
    fetch('/api/login', { method: 'GET', signal: controller.signal })
      .then(response => response.ok ? response.json() : { hasActiveStaff: false })
      .then(result => setHasActiveStaff(result?.hasActiveStaff === true))
      .catch(() => setHasActiveStaff(false))
      .finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  function toggleOwnerMode() {
    setOwnerMode(current => !current);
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
      const mode: LoginMode = ownerMode ? 'owner' : 'staff';
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode, code }),
        signal: controller.signal,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.ok !== true) {
        throw new Error(result?.error || 'Unable to sign in. Please try again.');
      }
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

  const inputClass = 'mt-2 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-slate-900 focus:ring-4 focus:ring-slate-100';
  const buttonClass = 'inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-700 focus:outline-none focus:ring-4 focus:ring-slate-300 disabled:cursor-not-allowed disabled:opacity-50';

  return <main className="flex min-h-screen w-full items-center justify-center overflow-x-hidden bg-[#F8FAFC] px-4 py-8 sm:px-6">
    <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8" aria-labelledby="login-title">
      <header className="mb-8 text-center">
        <button type="button" role="button" aria-label="The Terminal" onClick={toggleOwnerMode} className="mx-auto flex min-h-[48px] min-w-[48px] items-center justify-center rounded-2xl bg-slate-900 text-base font-semibold text-white transition hover:bg-slate-700 focus:outline-none focus:ring-4 focus:ring-slate-300 cursor-pointer">T.</button>
        <p className="mt-5 text-xs font-semibold uppercase tracking-[.14em] text-slate-500">Cordillera School of Digital Arts</p>
        <h1 id="login-title" className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">The Terminal</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">Secure registrar workspace access</p>
      </header>

      {ownerMode || hasActiveStaff ? <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-medium text-slate-700">{ownerMode ? 'Access code' : 'Weekly access code'}
          <input type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" autoFocus={ownerMode} required value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className={`${inputClass} tracking-[.35em]`} placeholder={ownerMode ? 'Enter 6-digit code' : 'Enter 6-digit weekly code'} />
        </label>
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm leading-5 text-rose-800">{error}</p>}
        <button type="submit" disabled={isSubmitting || code.length !== 6} className={buttonClass}>{isSubmitting ? 'Signing in…' : 'Continue'}</button>
        {!ownerMode && <p className="text-center text-xs leading-5 text-slate-500">Weekly access codes expire after 7 days.</p>}
      </form> : <div className="py-2 text-center">
        {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm leading-5 text-rose-800">{error}</p>}
        <p role="status" className="text-sm text-slate-600">Authorized personnel access only</p>
      </div>}
    </section>
  </main>;
}
