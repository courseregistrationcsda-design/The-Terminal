import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { verifyActiveSession } from '@/lib/staffAuth';

export const dynamic = 'force-dynamic';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function rawPayload(value: unknown): Record<string, any> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value === 'string') {
    try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; }
  }
  return {};
}

async function authorized(request: NextRequest) {
  const auth = await verifyActiveSession(request);
  if (!auth.session) return { error: NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status }) };
  if (!isAuthorizedRegistrarRequest(request)) return { error: NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 }) };
  return { session: auth.session };
}

export async function GET(request: NextRequest) {
  const auth = await authorized(request);
  if (auth.error) return auth.error;
  const submissionId = request.nextUrl.searchParams.get('submissionId') || '';
  if (!UUID_PATTERN.test(submissionId)) return NextResponse.json({ ready: false, error: 'A valid submission is required.' }, { status: 400 });
  const { data: submission, error } = await supabase.from('submissions').select('id,raw_payload').eq('id', submissionId).maybeSingle();
  if (error) return NextResponse.json({ ready: false, error: 'Unable to check Messenger reply availability.' }, { status: 500 });
  const payload = rawPayload(submission?.raw_payload);
  const ready = Boolean(process.env.META_PAGE_ACCESS_TOKEN && typeof payload.messenger_psid === 'string' && payload.messenger_psid.trim());
  return NextResponse.json({ ready });
}

export async function POST(request: NextRequest) {
  const auth = await authorized(request);
  if (auth.error) return auth.error;
  const token = process.env.META_PAGE_ACCESS_TOKEN;
  if (!token) return NextResponse.json({ ok: false, unavailable: true, error: 'Direct Messenger replies are not configured. Open the CSDA Page Inbox instead.' }, { status: 503 });

  let payload: Record<string, unknown>;
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Invalid JSON request.' }, { status: 400 });
    payload = body as Record<string, unknown>;
  } catch { return NextResponse.json({ error: 'Invalid JSON request.' }, { status: 400 }); }

  const submissionId = typeof payload.submissionId === 'string' ? payload.submissionId.trim() : '';
  const requestedPsid = typeof payload.psid === 'string' ? payload.psid.trim() : '';
  const message = typeof payload.message === 'string' ? payload.message.trim() : '';
  if (!UUID_PATTERN.test(submissionId) || (requestedPsid && !/^[A-Za-z0-9._-]{3,200}$/.test(requestedPsid)) || !message || message.length > 2000) {
    return NextResponse.json({ error: 'A valid submission, Messenger recipient, and message (up to 2,000 characters) are required.' }, { status: 400 });
  }

  const { data: submission, error: lookupError } = await supabase.from('submissions')
    .select('id,reference_id,raw_payload,registrar_notes')
    .eq('id', submissionId).maybeSingle();
  if (lookupError) return NextResponse.json({ error: 'Unable to validate the inquiry before sending.' }, { status: 500 });
  if (!submission) return NextResponse.json({ error: 'Inquiry not found.' }, { status: 404 });
  const storedPayload = rawPayload(submission.raw_payload);
  const psid = typeof storedPayload.messenger_psid === 'string' ? storedPayload.messenger_psid.trim() : '';
  if (!psid || (requestedPsid && requestedPsid !== psid)) return NextResponse.json({ error: 'This Messenger recipient is not linked to the selected inquiry.' }, { status: 403 });

  const version = (process.env.META_GRAPH_API_VERSION || 'v22.0').trim();
  if (!/^v\d+\.\d+$/.test(version)) return NextResponse.json({ error: 'Invalid Meta Graph API version configuration.' }, { status: 500 });
  let graphResult: any;
  try {
    const response = await fetch(`https://graph.facebook.com/${version}/me/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text: message } }),
      signal: AbortSignal.timeout(12000),
    });
    graphResult = await response.json().catch(() => ({}));
    if (!response.ok || graphResult?.error) {
      return NextResponse.json({ error: graphResult?.error?.message || 'Meta could not deliver the Messenger reply.' }, { status: 502 });
    }
  } catch {
    return NextResponse.json({ error: 'Unable to reach the Meta Messenger Send API.' }, { status: 502 });
  }

  const sentAt = new Date().toISOString();
  const remoteMessageId = typeof graphResult?.message_id === 'string' ? graphResult.message_id : `sent-${Date.now()}`;
  const threadMessageId = `messenger:${remoteMessageId}`;
  const { error: threadError } = await supabase.from('submission_emails').insert({
    submission_id: submissionId,
    direction: 'outbound',
    sender_email: 'Cordillera School of Digital Arts on Messenger',
    recipient_email: `messenger:${psid}`,
    subject: `Messenger reply · Ref ${submission.reference_id || submissionId}`,
    body: message,
    message_id: threadMessageId,
    is_read: true,
    sent_at: sentAt,
  });

  const previousNotes = String(submission.registrar_notes || '');
  const note = `Replied via CSDA Messenger at ${sentAt}`;
  const { error: updateError } = await supabase.from('submissions').update({
    status: 'Replied',
    registrar_notes: previousNotes ? `${previousNotes}\n${note}` : note,
  }).eq('id', submissionId);

  if (threadError || updateError) {
    console.error('Messenger delivery succeeded but inquiry reconciliation failed:', { threadError, updateError });
    return NextResponse.json({ ok: true, sent: true, reconciled: false, message: 'Reply sent from Cordillera School of Digital Arts on Messenger, but the inquiry record could not be fully updated.' });
  }
  return NextResponse.json({ ok: true, sent: true, reconciled: true, message: 'Reply sent from Cordillera School of Digital Arts on Messenger.' });
}
