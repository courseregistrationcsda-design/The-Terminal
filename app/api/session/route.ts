import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { STAFF_SESSION_COOKIE, verifyStaffSession } from '@/lib/staffAuth';

export const dynamic = 'force-dynamic';

function getAdminSupabase() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && serviceKey ? createClient(url, serviceKey, { auth: { persistSession: false } }) : null;
}

function clearSessionCookie(response: NextResponse) {
  response.cookies.set(STAFF_SESSION_COOKIE, '', {
    maxAge: 0,
    expires: new Date(0),
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get(STAFF_SESSION_COOKIE)?.value || '';
  const session = verifyStaffSession(token);
  if (!session) return NextResponse.json({ ok: false }, { status: 401, headers: { 'Cache-Control': 'no-store' } });

  if (session.role !== 'Owner') {
    if (!session.staffId || !Number.isSafeInteger(session.sessionVersion) || Number(session.sessionVersion) < 1) {
      const response = NextResponse.json({ ok: false, error: 'Session revoked.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
      clearSessionCookie(response);
      return response;
    }
    const supabase = getAdminSupabase();
    if (!supabase) return NextResponse.json({ ok: false, error: 'Session verification is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    const { data: staff, error } = await supabase.from('terminal_staff').select('is_active,session_version').eq('id', session.staffId).maybeSingle();
    if (error) return NextResponse.json({ ok: false, error: 'Session verification is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    if (!staff || staff.is_active !== true || Number(staff.session_version) !== Number(session.sessionVersion)) {
      const response = NextResponse.json({ ok: false, error: 'Session revoked.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
      clearSessionCookie(response);
      return response;
    }
  }

  return NextResponse.json({ ok: true, user: { fullName: session.fullName, email: session.email, role: session.role }, last_activity: session.last_activity }, { headers: { 'Cache-Control': 'no-store' } });
}
