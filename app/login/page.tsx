'use client';

import { useEffect, useState, type FormEvent } from 'react';

type LoginMode = 'staff' | 'owner';
const SESSION_AUTH_KEY = 'terminal_session_auth';
const SESSION_ACTIVITY_KEY = 'terminal_session_last_activity';
const SESSION_TIMEOUT_KEY = 'terminal_session_timeout';
const SESSION_LOCKED_KEY = 'terminal_session_locked';
const SESSION_REVOCATION_KEY = 'terminal_session_revoked';
const SESSION_LOCK_MESSAGE = 'Session locked after 15 minutes of inactivity. Enter your access code to continue.';

export default function Login() {
  const [mode, setMode] = useState<LoginMode>('staff');
  const [email, setEmail] = useState('');
  const [staffCode, setStaffCode] = useState('');
  const [ownerCode, setOwnerCode] = useState('');
  const [showOwnerCode, setShowOwnerCode] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [requestingCode, setRequestingCode] = useState(false);
  const [sessionMessage, setSessionMessage] = useState('');
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  useEffect(() => {
    try {
      ['terminal_session', SESSION_AUTH_KEY, SESSION_ACTIVITY_KEY, SESSION_TIMEOUT_KEY, SESSION_LOCKED_KEY].forEach(key => window.localStorage.removeItem(key));
      const timedOut = new URLSearchParams(window.location.search).get('reason') === 'timeout'
        || window.sessionStorage.getItem(SESSION_TIMEOUT_KEY) === '1';
      if (timedOut) setSessionMessage(SESSION_LOCK_MESSAGE);
      window.sessionStorage.removeItem(SESSION_TIMEOUT_KEY);
      window.sessionStorage.removeItem(SESSION_LOCKED_KEY);
      window.sessionStorage.removeItem('terminal_session');
    } catch { /* The URL reason still shows the notice when storage is unavailable. */ }
  }, []);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => setLockoutSeconds(seconds => Math.max(0, seconds - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds > 0]);

  function setSixDigitCode(value: string, setter: (value: string) => void) {
    setter(value.replace(/\D/g, '').slice(0, 6));
  }

  async function requestWeeklyCode(emailValue: string) {
    if (requestingCode || !emailValue.trim()) return;
    setRequestingCode(true);
    setError('');
    setSuccess('');
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'request-code', email: emailValue }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Unable to request an access code.');
      setSuccess(result.message || 'If your email is on the authorized staff roster, your 7-day access code has been sent.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to request an access code.');
    } finally {
      setRequestingCode(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || lockoutSeconds > 0) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8_000);
      let response: Response;
      let result: { error?: string; retryAfter?: number; message?: string };
      try {
        response = await fetch('/api/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(mode === 'staff' ? { mode, email, code: staffCode } : { mode, code: ownerCode }),
          signal: controller.signal,
        });
        result = await response.json().catch(() => ({}));
      } finally {
        window.clearTimeout(timeout);
      }
      if (response.status === 429) setLockoutSeconds(Math.max(0, Number(result.retryAfter) || Number(response.headers.get('Retry-After')) || 0));
      if (!response.ok) throw new Error(result.error || 'Unable to sign in.');
      try {
        window.sessionStorage.setItem(SESSION_AUTH_KEY, 'active');
        window.sessionStorage.setItem(SESSION_ACTIVITY_KEY, String(Date.now()));
        window.sessionStorage.removeItem(SESSION_TIMEOUT_KEY);
        window.sessionStorage.removeItem('terminal_session');
        window.localStorage.removeItem(SESSION_REVOCATION_KEY);
      } catch { /* The signed HttpOnly server session remains authoritative. */ }
      setStaffCode('');
      setOwnerCode('');
      window.location.assign('/');
    } catch (caught) {
      setError(caught instanceof DOMException && caught.name === 'AbortError'
        ? 'Login request timed out. Please try again.'
        : caught instanceof TypeError
          ? 'Login request failed. Please check your connection and try again.'
          : caught instanceof Error ? caught.message : 'Unable to sign in.');
      setBusy(false);
    }
  }

  const accessInputClass = 'mt-2 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-100';
  const primaryButtonClass = 'inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-700 focus:outline-none focus:ring-4 focus:ring-slate-300 disabled:cursor-not-allowed disabled:opacity-50';

  return <main className="flex min-h-screen w-full flex-col items-center justify-center overflow-x-hidden bg-[#F8FAFC] px-4 py-8 sm:px-6">
    <section className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <header className="mb-6 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-base font-semibold text-white">T.</div><p className="mt-5 text-xs font-semibold uppercase tracking-[.14em] text-slate-500">Cordillera School of Digital Arts</p><h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">The Terminal</h1><p className="mt-2 text-sm leading-6 text-slate-600">Secure registrar workspace access</p></header>
      <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Choose login type">
        <button type="button" role="tab" aria-selected={mode === 'staff'} onClick={() => { setMode('staff'); setError(''); setSuccess(''); }} className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-blue-500 ${mode === 'staff' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>Staff Access</button>
        <button type="button" role="tab" aria-selected={mode === 'owner'} onClick={() => { setMode('owner'); setError(''); setSuccess(''); }} className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-blue-500 ${mode === 'owner' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>Owner Access</button>
      </div>
      {sessionMessage && <p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-5 text-amber-950">{sessionMessage}</p>}
      {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm leading-5 text-rose-800">{error}{lockoutSeconds > 0 && <span className="mt-1 block font-semibold">Try again in {Math.floor(lockoutSeconds / 60)}:{String(lockoutSeconds % 60).padStart(2, '0')}.</span>}</p>}
      {success && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm leading-5 text-emerald-800">{success}</p>}

      {mode === 'owner' && <p className="mb-4 text-sm font-semibold text-slate-800">Owner Access · Niño Jose Seriosa</p>}
      {mode === 'staff' ? <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-medium text-slate-700">Staff email<input type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} className={accessInputClass} placeholder="Enter authorized staff email" /></label>
        <button type="button" disabled={requestingCode || !email.trim()} onClick={event => { const form = event.currentTarget.form; const emailInput = form?.querySelector('input[type="email"]') as HTMLInputElement | null; if (emailInput?.reportValidity()) void requestWeeklyCode(email); }} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-50">{requestingCode ? 'Sending code…' : 'Email My Weekly Code'}</button>
        <label className="block text-sm font-medium text-slate-700">6-digit weekly code<input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={staffCode} onChange={event => setSixDigitCode(event.target.value, setStaffCode)} className={`${accessInputClass} tracking-[.35em]`} placeholder="Enter 6-digit weekly code" /></label>
        <button type="submit" disabled={busy || lockoutSeconds > 0} className={primaryButtonClass}>{busy ? 'Signing in…' : 'Sign In'}</button>
      </form> : <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-medium text-slate-700">Owner permanent code<span className="relative mt-2 block"><input type={showOwnerCode ? 'text' : 'password'} inputMode="numeric" autoComplete="current-password" pattern="[0-9]{6}" maxLength={6} required value={ownerCode} onChange={event => setSixDigitCode(event.target.value, setOwnerCode)} className={`${accessInputClass} pr-20 tracking-[.35em]`} placeholder="Enter 6-digit Owner code" /><button type="button" aria-label={showOwnerCode ? 'Hide owner code' : 'Show owner code'} aria-pressed={showOwnerCode} onClick={() => setShowOwnerCode(show => !show)} className="absolute inset-y-0 right-2 my-auto min-h-11 rounded-lg px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500">{showOwnerCode ? 'Hide' : 'Show'}</button></span></label>
        <button type="submit" disabled={busy || lockoutSeconds > 0} className={primaryButtonClass}>{busy ? 'Signing in…' : 'Sign In as Owner'}</button>
      </form>}
      <p className="mt-6 text-center text-xs leading-5 text-slate-500">{mode === 'staff' ? 'Weekly access codes expire after 7 days.' : 'Owner access code is managed securely by the server.'}</p>
    </section>
    <footer className="mt-6 px-4 text-center text-[11px] text-slate-400">Cordillera School of Digital Arts · Baguio City, Philippines</footer>
  </main>;
}
