import { NextRequest, NextResponse } from 'next/server';
import { SUSPEND_LOGIN_FOR_DEV } from './lib/devMode';
async function digest(value: string) { const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join(''); }
export async function middleware(req: NextRequest) {
 if (req.nextUrl.pathname.startsWith('/api/login') || req.nextUrl.pathname.startsWith('/api/catch') || req.nextUrl.pathname.startsWith('/api/submit-to-terminal') || req.nextUrl.pathname.startsWith('/_next') || req.nextUrl.pathname === '/favicon.ico') return NextResponse.next();
 if (SUSPEND_LOGIN_FOR_DEV) {
  if (req.nextUrl.pathname === '/login') return NextResponse.redirect(new URL('/', req.url));
  return NextResponse.next();
 }
 const expected = process.env.TERMINAL_LOGIN_PASSWORD;
 if (!expected) return NextResponse.next();
 const cookie = req.cookies.get('terminal_session')?.value || ''; const valid = await digest(expected);
 if (cookie === valid) return NextResponse.next();
 if (req.nextUrl.pathname.startsWith('/api/')) return NextResponse.json({ error: 'Unauthorized' }, {status:401});
 return NextResponse.rewrite(new URL('/login', req.url));
}
export const config = { matcher: ['/((?!.*\\.).*)', '/api/:path*'] };
