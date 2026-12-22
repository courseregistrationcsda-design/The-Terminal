import { NextRequest, NextResponse } from 'next/server';
const REGISTRAR_SESSION_COOKIE = 'terminal_session';
const REGISTRAR_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const SESSION_TIMEOUT_MESSAGE = 'Session expired. Sign in again to continue.';

const PUBLIC_PATHS = new Set([
  '/api/login', '/api/logout', '/api/catch', '/api/inquire', '/api/version',
  '/sw.js', '/manifest.json', '/csda2027.webp', '/favicon.ico', '/api/export-zip/download', '/api/push/subscribe',
]);
const encoder = new TextEncoder();
const decodeBase64Url = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')), char => char.charCodeAt(0));
const encodeBase64Url = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

async function sign(payload: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return encodeBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload))));
}

async function hasValidSession(request: NextRequest): Promise<{ valid: boolean; expired: boolean; revoked?: boolean; verificationUnavailable?: boolean }> {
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
    if (parsed.role !== 'Owner') {
      if (typeof parsed.staffId !== 'string' || !Number.isSafeInteger(parsed.sessionVersion) || Number(parsed.sessionVersion) < 1) return { valid: false, expired: false, revoked: true };
      const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!supabaseUrl || !serviceKey) return { valid: false, expired: false, verificationUnavailable: true };
      let response: Response;
      try {
        const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/terminal_staff?id=eq.${encodeURIComponent(parsed.staffId)}&select=is_active,session_version`;
        response = await fetch(url, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, cache: 'no-store' });
      } catch { return { valid: false, expired: false, verificationUnavailable: true }; }
      if (!response.ok) return { valid: false, expired: false, verificationUnavailable: true };
      let rows: Array<{ is_active?: unknown; session_version?: unknown }>;
      try { rows = await response.json() as Array<{ is_active?: unknown; session_version?: unknown }>; }
      catch { return { valid: false, expired: false, verificationUnavailable: true }; }
      const staff = Array.isArray(rows) ? rows[0] : undefined;
      if (!staff || staff.is_active !== true || Number(staff.session_version) !== Number(parsed.sessionVersion)) return { valid: false, expired: false, revoked: true };
    }
    return { valid: true, expired: false };
  } catch { return { valid: false, expired: false }; }
}

export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  if (pathname === '/icon-192.png') return NextResponse.rewrite(new URL('/icons/icon-192.png', req.url));
  if (PUBLIC_PATHS.has(pathname) || pathname.startsWith('/c/') || pathname.startsWith('/_next/')) return NextResponse.next();
  const session = await hasValidSession(req);
  if (session.valid) {
    const locallySignedOut = pathname === '/login' && req.nextUrl.searchParams.has('local-signout');
    if (pathname === '/login' && !locallySignedOut) return NextResponse.redirect(new URL('/', req.url));
    return NextResponse.next();
  }
  if (pathname === '/login') return NextResponse.next();
  if (pathname.startsWith('/api/')) {
    if (pathname === '/api/session' && session.revoked) return NextResponse.next();
    if (session.verificationUnavailable) return NextResponse.json({ error: 'Session verification is temporarily unavailable.' }, { status: 503 });
    return NextResponse.json({ error: session.revoked ? 'Session revoked.' : session.expired ? SESSION_TIMEOUT_MESSAGE : 'Unauthorized — registrar login required.' }, { status: 401 });
  }
  const reason = session.verificationUnavailable ? 'verification' : session.revoked ? 'revoked' : session.expired ? 'timeout' : '';
  return NextResponse.redirect(new URL(reason ? `/login?reason=${reason}` : '/login', req.url));
}

export const config = { matcher: ['/((?!.*\\.).*)', '/api/:path*', '/sw.js', '/manifest.json', '/csda2027.webp', '/icon-192.png'] };
