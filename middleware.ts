import { NextRequest, NextResponse } from 'next/server';
const REGISTRAR_SESSION_COOKIE = 'terminal_session';
const REGISTRAR_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const SESSION_TIMEOUT_MESSAGE = 'Session expired. Sign in again to continue.';

const PUBLIC_PATHS = new Set([
  '/api/login', '/api/logout', '/api/catch', '/api/version',
  '/sw.js', '/manifest.json', '/csda2027.webp', '/favicon.ico', '/api/export-zip/download',
]);
const encoder = new TextEncoder();
const decodeBase64Url = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')), char => char.charCodeAt(0));
const encodeBase64Url = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

async function sign(payload: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return encodeBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload))));
}

async function hasValidSession(request: NextRequest): Promise<{ valid: boolean; expired: boolean }> {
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
    if (now - (lastActivity as number) > REGISTRAR_SESSION_MAX_AGE_MS) return { valid: false, expired: true };
    return { valid: true, expired: false };
  } catch { return { valid: false, expired: false }; }
}

export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  if (PUBLIC_PATHS.has(pathname) || pathname.startsWith('/_next/')) return NextResponse.next();
  const session = await hasValidSession(req);
  if (session.valid) {
    const locallySignedOut = pathname === '/login' && req.nextUrl.searchParams.has('local-signout');
    if (pathname === '/login' && !locallySignedOut) return NextResponse.redirect(new URL('/', req.url));
    return NextResponse.next();
  }
  if (pathname === '/login') return NextResponse.next();
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: session.expired ? SESSION_TIMEOUT_MESSAGE : 'Unauthorized — registrar login required.' }, { status: 401 });
  }
  return NextResponse.redirect(new URL(session.expired ? '/login?reason=timeout' : '/login', req.url));
}

export const config = { matcher: ['/((?!.*\\.).*)', '/api/:path*', '/sw.js', '/manifest.json', '/csda2027.webp'] };
