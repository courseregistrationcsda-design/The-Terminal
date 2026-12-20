import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { verifyActiveSession } from '@/lib/staffAuth';
import { getPublicVapidKey, isTrustedPushEndpoint } from '@/lib/webPush';

export const dynamic = 'force-dynamic';

function adminClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

export async function GET() {
  return NextResponse.json({ publicKey: getPublicVapidKey() }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  const { session, status } = await verifyActiveSession(request);
  if (!session) return NextResponse.json({ error: 'Unauthorized.' }, { status });
  const supabase = adminClient();
  if (!supabase) return NextResponse.json({ error: 'Push storage is not configured.' }, { status: 503 });
  let body: { action?: unknown; endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown }; transferOwnership?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid subscription.' }, { status: 400 }); }
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
  if (body.action === 'check') {
    if (!isTrustedPushEndpoint(endpoint)) return NextResponse.json({ error: 'Invalid endpoint.' }, { status: 400 });
    const { data, error } = await supabase.from('terminal_push_subscriptions')
      .select('actor_email,actor_session_version').eq('endpoint', endpoint).maybeSingle();
    if (error) return NextResponse.json({ error: 'Unable to check this device subscription.' }, { status: 500 });
    return NextResponse.json({ ok: true, ownedByCurrentUser: Boolean(data && data.actor_email === session.email
      && (session.role === 'Owner' || Number(data.actor_session_version) === Number(session.sessionVersion))) });
  }
  const p256dh = typeof body.keys?.p256dh === 'string' ? body.keys.p256dh : '';
  const auth = typeof body.keys?.auth === 'string' ? body.keys.auth : '';
  const transferOwnership = body.transferOwnership === true;
  if (endpoint.length > 4096 || !p256dh || p256dh.length > 512 || !auth || auth.length > 512 || !isTrustedPushEndpoint(endpoint)) {
    return NextResponse.json({ error: 'Invalid push subscription endpoint or keys.' }, { status: 400 });
  }
  const { data: saved, error: saveError } = await supabase.rpc('save_terminal_push_subscription', {
    p_endpoint: endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_actor_id: session.staffId || null,
    p_actor_name: session.fullName,
    p_actor_email: session.email,
    p_actor_role: session.role,
    p_actor_session_version: session.sessionVersion || null,
    p_transfer_ownership: transferOwnership,
  });
  if (saveError) {
    if (saveError.message.includes('STAFF_SESSION_REVOKED')) return NextResponse.json({ error: 'Session revoked.' }, { status: 401 });
    console.error('[push] subscription save failed:', saveError.message);
    return NextResponse.json({ error: 'Unable to save push subscription.' }, { status: 500 });
  }
  if (saved !== true) return NextResponse.json({ error: 'This browser subscription belongs to another staff account.', transferOwnershipRequired: true }, { status: 409 });
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function DELETE(request: NextRequest) {
  const { session, status } = await verifyActiveSession(request);
  if (!session) return NextResponse.json({ error: 'Unauthorized.' }, { status });
  const supabase = adminClient();
  if (!supabase) return NextResponse.json({ error: 'Push storage is not configured.' }, { status: 503 });
  let endpoint = '';
  try { endpoint = String((await request.json()).endpoint || ''); } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400 }); }
  if (endpoint.length > 4096 || !isTrustedPushEndpoint(endpoint)) return NextResponse.json({ error: 'Invalid endpoint.' }, { status: 400 });
  const { error } = await supabase.rpc('delete_terminal_push_subscription', {
    p_endpoint: endpoint,
    p_actor_id: session.staffId || null,
    p_actor_email: session.email,
    p_actor_role: session.role,
    p_actor_session_version: session.sessionVersion || null,
  });
  if (error) {
    if (error.message.includes('STAFF_SESSION_REVOKED')) return NextResponse.json({ error: 'Session revoked.' }, { status: 401 });
    console.error('[push] subscription removal failed:', error.message);
    return NextResponse.json({ error: 'Unable to remove push subscription.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
