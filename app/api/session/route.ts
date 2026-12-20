import { NextRequest, NextResponse } from 'next/server';
import { STAFF_SESSION_COOKIE, verifyStaffSession } from '@/lib/staffAuth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const token = request.cookies.get(STAFF_SESSION_COOKIE)?.value || '';
  const session = verifyStaffSession(token);
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true, user: { fullName: session.fullName, email: session.email, role: session.role }, last_activity: session.last_activity }, { headers: { 'Cache-Control': 'no-store' } });
}
