import { NextRequest, NextResponse } from 'next/server';
const REGISTRAR_SESSION_COOKIE = 'terminal_session';
const REGISTRAR_SESSION_IDLE_MS = 15 * 60 * 1000;
const SESSION_TIMEOUT_MESSAGE = 'Session expired after 15 minutes of inactivity. Sign in again to continue.';

const PUBLIC_PATHS = new Set([
  '/api/login', '/api/logout', '/api/catch', '/api/version',
  '/sw.js', '/manifest.json', '/csda2027.webp', '/favicon.ico', '/api/export-zip/download',
]);
const encoder = new TextEncoder();
const decodeBase64Url = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')), char => char.charCodeAt(0));
const encodeBase64Url = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
const encodeUtf8Base64Url = (value: string) => encodeBase64Url(new TextEncoder().encode(value));

async function sign(payload: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return encodeBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload))));
}

async function hasValidSession(request: NextRequest, refreshActivity: boolean): Promise<{ valid: boolean; refreshed?: string; expired: boolean }> {
  const secret = process.env.TERMINAL_SESSION_SECRET || process.env.TERMINAL_LOGIN_PASSWORD || '';
  const token = request.cookies.get(REGISTRAR_SESSION_COOKIE)?.value || '';
  if (!secret || !token) return { valid: false, expired: false };
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return { valid: false, expired: false };
  try {
    const expectedSignature = await sign(payload, secret);
    const actual = decodeBase64Url(signature);
    const expected = decodeBase64Url(expectedSignature);
    if (actual.length !== expected.length || !actual.every((byte, index) => byte === expected[index])) return { valid: false, expired: false };
    const parsed = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))) as { last_activity?: number; fullName?: unknown; email?: unknown; role?: unknown; staffId?: unknown; [key: string]: unknown };
    const lastActivity = parsed.last_activity;
    const now = Date.now();
    if (typeof parsed.fullName !== 'string' || typeof parsed.email !== 'string' || typeof parsed.role !== 'string') return { valid: false, expired: false };
    if (parsed.staffId !== undefined && typeof parsed.staffId !== 'string') return { valid: false, expired: false };
    if (!Number.isSafeInteger(lastActivity) || (lastActivity as number) > now + 30_000) return { valid: false, expired: false };
    if (now - (lastActivity as number) > REGISTRAR_SESSION_IDLE_MS) return { valid: false, expired: true };
    if (!refreshActivity) return { valid: true, expired: false };
    const refreshedPayload = encodeUtf8Base64Url(JSON.stringify({ ...parsed, last_activity: now }));
    return { valid: true, refreshed: `${refreshedPayload}.${await sign(refreshedPayload, secret)}`, expired: false };
  } catch { return { valid: false, expired: false }; }
}

export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  if (PUBLIC_PATHS.has(pathname) || pathname.startsWith('/_next/')) return NextResponse.next();
  const refreshActivity = !pathname.startsWith('/api/') || req.headers.get('x-terminal-user-active') === '1';
  const session = await hasValidSession(req, refreshActivity);
  if (session.valid) {
    const response = pathname === '/login' ? NextResponse.redirect(new URL('/', req.url)) : NextResponse.next();
    if (session.refreshed) response.cookies.set(REGISTRAR_SESSION_COOKIE, session.refreshed, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 60 * 60 * 12 });
    return response;
  }
  if (pathname === '/login') {
    const response = NextResponse.next();
    if (session.expired) response.cookies.set(REGISTRAR_SESSION_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0, expires: new Date(0) });
    return response;
  }
  if (pathname.startsWith('/api/')) {
    const response = NextResponse.json({ error: session.expired ? SESSION_TIMEOUT_MESSAGE : 'Unauthorized — registrar login required.' }, { status: 401 });
    if (session.expired) response.cookies.set(REGISTRAR_SESSION_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0, expires: new Date(0) });
    return response;
  }
  const response = NextResponse.redirect(new URL(session.expired ? '/login?reason=timeout' : '/login', req.url));
  if (session.expired) response.cookies.set(REGISTRAR_SESSION_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0, expires: new Date(0) });
  return response;
}

export const config = { matcher: ['/((?!.*\\.).*)', '/api/:path*', '/sw.js', '/manifest.json', '/csda2027.webp'] };
