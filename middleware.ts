import { NextRequest, NextResponse } from 'next/server';
const PUBLIC_PATHS = new Set([
  '/login', '/api/login', '/api/logout', '/api/catch', '/api/version',
  '/sw.js', '/manifest.json', '/csda2027.webp', '/favicon.ico', '/api/export-zip/download',
]);

async function hasValidSession(request: NextRequest): Promise<boolean> {
  const expected = process.env.TERMINAL_LOGIN_PASSWORD;
  if (!expected) return false;
  const cookie = request.cookies.get('terminal_session')?.value || '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(expected));
  const expectedDigest = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return cookie === expectedDigest;
}

export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  if (PUBLIC_PATHS.has(pathname) || pathname.startsWith('/_next/')) return NextResponse.next();
  if (await hasValidSession(req)) return NextResponse.next();
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  }
  return NextResponse.redirect(new URL('/login', req.url));
}

export const config = { matcher: ['/((?!.*\\.).*)', '/api/:path*', '/sw.js', '/manifest.json', '/csda2027.webp'] };
