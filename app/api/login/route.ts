import { NextRequest, NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'crypto';
import { createRegistrarSession, REGISTRAR_SESSION_COOKIE } from '@/lib/registrarSession';
export async function POST(req: NextRequest) {
  const { password } = await req.json(); const expected = process.env.TERMINAL_LOGIN_PASSWORD;
  if (!expected || typeof password !== 'string') return NextResponse.json({ error: 'Login is not configured.' }, { status: 503 });
  const a = createHash('sha256').update(password).digest(); const b = createHash('sha256').update(expected).digest();
  if (!timingSafeEqual(a, b)) return NextResponse.json({ error: 'That password did not match.' }, { status: 401 });
  const response = NextResponse.json({ ok: true }); response.cookies.set(REGISTRAR_SESSION_COOKIE, createRegistrarSession(), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 14 }); return response;
}
