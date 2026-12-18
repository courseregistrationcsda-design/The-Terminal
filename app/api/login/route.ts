import { NextRequest, NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'crypto';
import { createRegistrarSession, REGISTRAR_SESSION_COOKIE } from '@/lib/registrarSession';

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
type AttemptState = { failures: number; lockedUntil: number };
const attemptsByClient = new Map<string, AttemptState>();

function clientKey(request: NextRequest) {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || request.headers.get('x-real-ip') || 'unknown-client';
}

export async function POST(req: NextRequest) {
  const key = clientKey(req);
  const now = Date.now();
  const state = attemptsByClient.get(key);
  if (state?.lockedUntil && state.lockedUntil > now) {
    const retryAfter = Math.ceil((state.lockedUntil - now) / 1000);
    return NextResponse.json({ error: `Too many failed attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).`, retryAfter }, { status: 429, headers: { 'Retry-After': String(retryAfter) } });
  }
  if (state?.lockedUntil && state.lockedUntil <= now) attemptsByClient.delete(key);

  let password: unknown;
  try { password = (await req.json())?.password; } catch { return NextResponse.json({ error: 'Invalid login request.' }, { status: 400 }); }
  const expected = process.env.TERMINAL_LOGIN_PASSWORD;
  if (!expected || typeof password !== 'string') return NextResponse.json({ error: 'Login is not configured.' }, { status: 503 });
  const a = createHash('sha256').update(password).digest();
  const b = createHash('sha256').update(expected).digest();
  if (!timingSafeEqual(a, b)) {
    const failures = (attemptsByClient.get(key)?.failures || 0) + 1;
    if (failures >= MAX_ATTEMPTS) {
      const lockedUntil = now + LOCKOUT_MS;
      attemptsByClient.set(key, { failures: MAX_ATTEMPTS, lockedUntil });
      return NextResponse.json({ error: 'Too many failed attempts. Login is locked for 15 minutes.', retryAfter: Math.ceil(LOCKOUT_MS / 1000) }, { status: 429, headers: { 'Retry-After': String(Math.ceil(LOCKOUT_MS / 1000)) } });
    }
    attemptsByClient.set(key, { failures, lockedUntil: 0 });
    return NextResponse.json({ error: `That password did not match. ${MAX_ATTEMPTS - failures} attempt(s) remaining before a 15-minute lockout.` }, { status: 401 });
  }
  attemptsByClient.delete(key);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(REGISTRAR_SESSION_COOKIE, createRegistrarSession(), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 14 });
  return response;
}
