import { NextRequest, NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'crypto';
import { createRegistrarSession, REGISTRAR_SESSION_COOKIE } from '@/lib/registrarSession';

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const MAX_TRACKED_CLIENTS = 10_000;
type AttemptState = { failures: number; lockedUntil: number; expiresAt: number };
const attemptsByClient = new Map<string, AttemptState>();

function clientKey(request: NextRequest) {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || request.headers.get('x-real-ip') || 'unknown-client';
}

export async function POST(req: NextRequest) {
  let password: unknown;
  try { password = (await req.json())?.password; } catch { return NextResponse.json({ error: 'Invalid login request.' }, { status: 400 }); }
  const expected = process.env.TERMINAL_LOGIN_PASSWORD;
  if (!expected || typeof password !== 'string') return NextResponse.json({ error: 'Login is not configured.' }, { status: 503 });

  const key = clientKey(req);
  const now = Date.now();
  // Keep this pruning + lookup + mutation synchronous so concurrent handlers in
  // this process cannot interleave the check and increment steps.
  for (const [client, attempt] of attemptsByClient) {
    if (attempt.expiresAt <= now) attemptsByClient.delete(client);
  }
  const state = attemptsByClient.get(key);
  if (state && state.lockedUntil > now) {
    const retryAfter = Math.ceil((state.lockedUntil - now) / 1000);
    return NextResponse.json({ error: `Too many failed attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).`, retryAfter }, { status: 429, headers: { 'Retry-After': String(retryAfter) } });
  }

  const a = createHash('sha256').update(password).digest();
  const b = createHash('sha256').update(expected).digest();
  if (!timingSafeEqual(a, b)) {
    const failures = (state?.failures || 0) + 1;
    const lockedUntil = failures >= MAX_ATTEMPTS ? now + LOCKOUT_MS : 0;
    attemptsByClient.delete(key);
    attemptsByClient.set(key, { failures: Math.min(failures, MAX_ATTEMPTS), lockedUntil, expiresAt: lockedUntil || now + LOCKOUT_MS });
    while (attemptsByClient.size > MAX_TRACKED_CLIENTS) {
      const oldestClient = attemptsByClient.keys().next().value;
      if (oldestClient === undefined) break;
      attemptsByClient.delete(oldestClient);
    }
    if (lockedUntil) return NextResponse.json({ error: 'Too many failed attempts. Login is locked for 15 minutes.', retryAfter: Math.ceil(LOCKOUT_MS / 1000) }, { status: 429, headers: { 'Retry-After': String(Math.ceil(LOCKOUT_MS / 1000)) } });
    return NextResponse.json({ error: `That password did not match. ${MAX_ATTEMPTS - failures} attempt(s) remaining before a 15-minute lockout.` }, { status: 401 });
  }
  attemptsByClient.delete(key);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(REGISTRAR_SESSION_COOKIE, createRegistrarSession(), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 14 });
  return response;
}
