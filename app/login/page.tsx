'use client';
import { useEffect, useState } from 'react';
import InstallGate from '@/components/InstallGate';

const SESSION_AUTH_KEY = 'terminal_session_auth';
const SESSION_ACTIVITY_KEY = 'terminal_session_last_activity';
const SESSION_TIMEOUT_KEY = 'terminal_session_timeout';
const SESSION_LOCKED_KEY = 'terminal_session_locked';
const SESSION_REVOCATION_KEY = 'terminal_session_revoked';
const SESSION_LOCK_MESSAGE = 'Session locked after 15 minutes of inactivity. Enter your password to continue.';

export default function Login() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sessionMessage, setSessionMessage] = useState('');
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => setLockoutSeconds(seconds => Math.max(0, seconds - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds > 0]);

  useEffect(() => {
    try {
      ['terminal_session', SESSION_AUTH_KEY, SESSION_ACTIVITY_KEY, SESSION_TIMEOUT_KEY, SESSION_LOCKED_KEY].forEach(key => window.localStorage.removeItem(key));
    } catch { /* Storage may be blocked by browser settings. */ }
    try {
      const isTimeout = new URLSearchParams(window.location.search).get('reason') === 'timeout'
        || window.sessionStorage.getItem(SESSION_TIMEOUT_KEY) === '1';
      if (isTimeout) setSessionMessage(SESSION_LOCK_MESSAGE);
      window.sessionStorage.removeItem(SESSION_TIMEOUT_KEY);
      window.sessionStorage.removeItem(SESSION_LOCKED_KEY);
      window.sessionStorage.removeItem('terminal_session');
    } catch { /* The URL reason still shows the timeout notice when storage is unavailable. */ }
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 15_000);
      let response: Response;
      try {
        response = await fetch('/api/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ password }),
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeout);
      }
      const result = await response.json().catch(() => ({}));
      if (response.status === 429) setLockoutSeconds(Math.max(0, Number(result.retryAfter) || Number(response.headers.get('Retry-After')) || 0));
      if (!response.ok) throw new Error(result.error || 'Unable to sign in');
      try {
        window.sessionStorage.setItem(SESSION_AUTH_KEY, 'active');
        window.sessionStorage.setItem(SESSION_ACTIVITY_KEY, String(Date.now()));
        window.sessionStorage.removeItem(SESSION_TIMEOUT_KEY);
        window.sessionStorage.removeItem('terminal_session');
        window.localStorage.removeItem(SESSION_REVOCATION_KEY);
      } catch { /* The HttpOnly server session remains authoritative if storage is unavailable. */ }
      setPassword('');
      window.location.assign('/');
    } catch (caught) {
      setError(caught instanceof DOMException && caught.name === 'AbortError' ? 'Sign-in request timed out. Check your connection and try again.' : caught instanceof Error ? caught.message : 'Unable to sign in');
      setBusy(false);
    }
  }

  return <InstallGate><main className="min-h-screen flex items-center justify-center px-5"><form autoComplete="off" onSubmit={submit} className="login-popout-card w-full max-w-[390px] rounded-2xl border border-[#e5e5ea] bg-white p-9 shadow-sm"><div className="mb-8"><div className="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-[#1d1d1f] text-white font-semibold">T.</div><div className="text-xs font-semibold uppercase tracking-[.14em] text-[#86868b]">Registrar workspace</div><h1 className="mt-2 text-3xl font-semibold tracking-tight">The Terminal</h1><p className="mt-2 text-[#86868b]">Enter your shared access password to continue.</p></div>{sessionMessage&&<p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-5 text-amber-950">{sessionMessage}</p>}<label className="mb-2 block text-sm font-medium" htmlFor="registrar-session-pass">Password</label><input id="registrar-session-pass" name="registrar_session_pass" autoComplete="new-password" required autoFocus type="password" value={password} onChange={event=>setPassword(event.target.value)} className="w-full rounded-xl border border-[#d2d2d7] px-4 py-3 outline-none focus:border-[#0071e3]" placeholder="Enter password"/><button disabled={busy||lockoutSeconds>0} className="mt-4 min-h-11 w-full rounded-xl bg-[#0071e3] py-3 font-medium text-white hover:bg-[#0077ed] disabled:opacity-50">{busy?'Signing in…':'Continue'}</button>{error&&<p role="alert" className="mt-3 text-sm text-red-600">{error}{lockoutSeconds>0&&<span className="mt-1 block font-medium">Login available in {Math.floor(lockoutSeconds/60)}:{String(lockoutSeconds%60).padStart(2,'0')}.</span>}</p>}<p className="mt-6 text-center text-xs text-[#86868b]">Private workspace · Session-only access</p></form><div className="mobile-landscape-guard" role="status" aria-live="polite"><div><span aria-hidden="true">↻</span><h2>Rotate Device to Portrait</h2><p>The Terminal is designed for portrait use on mobile devices.</p></div></div><footer className="login-copyright">Cordillera School of Digital Arts, Inc. All Rights Reserved 2027.</footer></main></InstallGate>;
}
