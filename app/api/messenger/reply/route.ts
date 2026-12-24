import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { verifyActiveSession } from '@/lib/staffAuth';

export const dynamic = 'force-dynamic';

function payloadRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

async function authorize(request: NextRequest) {
  const auth = await verifyActiveSession(request);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  return null;
}

export async function GET(request: NextRequest) {
  const denied = await authorize(request);
  if (denied) return denied;
  return NextResponse.json({ configured: Boolean(process.env.META_PAGE_ACCESS_TOKEN) });
}

export async function POST(request: NextRequest) {
  const denied = await authorize(request);
  if (denied) return denied;
  const pageAccessToken = process.env.META_PAGE_ACCESS_TOKEN;
  if (!pageAccessToken) return NextResponse.json({ error: 'Direct Messenger replies are not configured.' }, { status: 503 });

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid request body.');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'A submission and reply message are required.' }, { status: 400 });
  }
  const submissionId = typeof body.submissionId === 'string' ? body.submissionId.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!submissionId || !message || message.length > 2000) {
    return NextResponse.json({ error: 'A submission and a message of 1–2,000 characters are required.' }, { status: 400 });
  }

  const { data: submission, error: lookupError } = await supabase.from('submissions')
    .select('id,app_id,status,raw_payload,registrar_notes')
    .eq('id', submissionId)
    .maybeSingle();
  if (lookupError) return NextResponse.json({ error: 'Unable to load the inquiry.' }, { status: 500 });
  if (!submission) return NextResponse.json({ error: 'Inquiry not found.' }, { status: 404 });
  const raw = payloadRecord(submission.raw_payload);
  const psid = typeof raw.messenger_psid === 'string' ? raw.messenger_psid.trim() : '';
  if (!psid) return NextResponse.json({ error: 'This inquiry has no linked Messenger conversation.' }, { status: 409 });

  let apiResponse: Response;
  try {
    apiResponse = await fetch('https://facebook.com', {
      method: 'POST',
      headers: { Authorization: `Bearer ${pageAccessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text: message } }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return NextResponse.json({ error: 'Messenger could not be reached. The reply was not recorded.' }, { status: 502 });
  }
  const apiResult = await apiResponse.json().catch(() => ({})) as Record<string, unknown>;
  if (!apiResponse.ok) {
    const upstreamError = apiResult.error && typeof apiResult.error === 'object' ? (apiResult.error as Record<string, unknown>).message : null;
    return NextResponse.json({ error: typeof upstreamError === 'string' ? upstreamError.slice(0, 240) : 'Messenger rejected the reply.' }, { status: 502 });
  }
  if (typeof apiResult.message_id !== 'string' || !apiResult.message_id) {
    return NextResponse.json({ error: 'Messenger did not confirm delivery; the reply was not recorded.' }, { status: 502 });
  }

  const sentAt = new Date().toISOString();
  const messages = Array.isArray(raw.messenger_messages) ? raw.messenger_messages.filter(item => item && typeof item === 'object') as Array<Record<string, unknown>> : [];
  const outbound = {
    direction: 'outbound',
    text: message,
    mid: typeof apiResult.message_id === 'string' ? apiResult.message_id : '',
    timestamp: sentAt,
    sender: 'Cordillera School of Digital Arts',
  };
  const nextPayload = { ...raw, messenger_messages: [...messages, outbound] };
  const notes = String(submission.registrar_notes || '').trim();
  const auditNote = `Replied via CSDA Messenger at ${sentAt}`;
  const { data: updated, error: updateError } = await supabase.from('submissions')
    .update({ raw_payload: nextPayload, status: 'Replied', registrar_notes: notes ? `${notes}\n${auditNote}` : auditNote })
    .eq('id', submissionId)
    .eq('raw_payload->>messenger_psid', psid)
    .select('id')
    .maybeSingle();
  if (updateError) return NextResponse.json({ error: 'Messenger delivered the reply, but the inquiry log could not be saved.' }, { status: 500 });
  if (!updated) return NextResponse.json({ error: 'Messenger delivered the reply, but the linked inquiry changed before it could be recorded.' }, { status: 409 });

  return NextResponse.json({ ok: true, status: 'Replied', messageId: outbound.mid });
}
