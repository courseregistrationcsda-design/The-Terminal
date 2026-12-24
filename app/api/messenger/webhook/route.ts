import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { normalizeSubmission } from '@/lib/submissions';

export const dynamic = 'force-dynamic';

type InquiryRow = { id: string; app_id: string; status: string | null; raw_payload: unknown };
type MessengerEvent = {
  sender?: { id?: string };
  timestamp?: number;
  message?: { mid?: string; text?: string; is_echo?: boolean };
  postback?: { mid?: string; title?: string; payload?: string; ref?: string; referral?: { ref?: string } };
  referral?: { ref?: string };
};

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function payloadRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function referenceCode(value: string) {
  return value.match(/\bCSDA-2027-[A-F0-9]{8}\b/i)?.[0]?.toUpperCase() || '';
}

function newReferenceId() {
  return `CSDA-2027-${randomBytes(4).toString('hex').toUpperCase()}`;
}

async function findInquiry(field: 'messenger_link_token' | 'reference_id' | 'messenger_psid', value: string) {
  const { data, error } = await supabase.from('submissions')
    .select('id,app_id,status,raw_payload')
    .eq(`raw_payload->>${field}`, value)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as InquiryRow | null;
}

async function insertMessengerInquiry(psid: string, text: string, mid: string, timestamp: string) {
  const reference = newReferenceId();
  const record = normalizeSubmission({
    app_id: 'social-inquiries',
    status: 'New',
    submission_type: 'Inquiry',
    reference_id: reference,
    channel: 'Messenger',
    preferred_channel: 'Messenger',
    preferred_reply_channel: 'Messenger',
    messenger_link_token: randomUUID(),
    messenger_psid: psid,
    messenger_messages: [{ direction: 'inbound', text, mid, timestamp }],
    question: text,
    social_source: 'Facebook Messenger',
  });
  const { data, error } = await supabase.from('submissions').insert(record).select('id').single();
  if (error) throw error;
  return data.id;
}

async function appendIncoming(row: InquiryRow, psid: string, message: { direction: string; text: string; mid: string; timestamp: string }) {
  const raw = payloadRecord(row.raw_payload);
  const boundPsid = typeof raw.messenger_psid === 'string' ? raw.messenger_psid : '';
  if (boundPsid && boundPsid !== psid) return false;
  const messages = Array.isArray(raw.messenger_messages) ? raw.messenger_messages.filter(item => item && typeof item === 'object') as Array<Record<string, unknown>> : [];
  if (message.mid && messages.some(item => item.mid === message.mid)) return true;
  const nextPayload = { ...raw, messenger_psid: boundPsid || psid, messenger_messages: [...messages, message] };
  let query = supabase.from('submissions').update({ raw_payload: nextPayload, is_read: false }).eq('id', row.id);
  query = boundPsid
    ? query.eq('raw_payload->>messenger_psid', psid)
    : query.or('raw_payload->>messenger_psid.is.null,raw_payload->>messenger_psid.eq.');
  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw error;
  if (data) return true;
  const { data: latest, error: latestError } = await supabase.from('submissions').select('id,app_id,status,raw_payload').eq('id', row.id).maybeSingle();
  if (latestError) throw latestError;
  const latestRow = latest as InquiryRow | null;
  const latestPsid = String(payloadRecord(latestRow?.raw_payload).messenger_psid || '');
  if (latestRow && latestPsid === psid) return appendIncoming(latestRow, psid, message);
  return false;
}

async function handleEvent(event: MessengerEvent) {
  const psid = typeof event.sender?.id === 'string' ? event.sender.id.trim() : '';
  if (!psid || event.message?.is_echo) return false;
  const text = String(event.message?.text || event.postback?.title || '').trim().slice(0, 2000);
  const referral = String(event.referral?.ref || event.postback?.referral?.ref || event.postback?.ref || '').trim().slice(0, 200);
  const refCode = referenceCode(referral) || referenceCode(text);
  const textToken = text.match(/\b(?:token|ref)\s*[:=]\s*([A-Za-z0-9_-]{12,200})\b/i)?.[1] || text.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i)?.[0] || '';
  const lookupToken = referral && !referenceCode(referral) ? referral : textToken;
  const mid = String(event.message?.mid || event.postback?.mid || '').slice(0, 250);
  const eventTime = Number(event.timestamp);
  const timestamp = Number.isFinite(eventTime) && Math.abs(eventTime) < 8.64e15 ? new Date(eventTime).toISOString() : new Date().toISOString();
  const message = { direction: 'inbound', text: text || (referral ? '[Messenger referral]' : '[Non-text Messenger event]'), mid, timestamp };

  let inquiry: InquiryRow | null = null;
  if (lookupToken) inquiry = await findInquiry('messenger_link_token', lookupToken);
  if (!inquiry && refCode) inquiry = await findInquiry('reference_id', refCode);
  if (!inquiry) inquiry = await findInquiry('messenger_psid', psid);
  if (inquiry && await appendIncoming(inquiry, psid, message)) return true;
  if (lookupToken || refCode) {
    const alreadyBoundForSender = await findInquiry('messenger_psid', psid);
    if (alreadyBoundForSender && await appendIncoming(alreadyBoundForSender, psid, message)) return true;
  }
  await insertMessengerInquiry(psid, message.text, mid, timestamp);
  return true;
}

export async function GET(request: NextRequest) {
  const mode = request.nextUrl.searchParams.get('hub.mode') || '';
  const supplied = request.nextUrl.searchParams.get('hub.verify_token') || '';
  const challenge = request.nextUrl.searchParams.get('hub.challenge') || '';
  const expected = process.env.META_VERIFY_TOKEN || '';
  if (mode !== 'subscribe' || !expected || !safeEqual(supplied, expected)) {
    return NextResponse.json({ error: 'Webhook verification failed.' }, { status: expected ? 403 : 503 });
  }
  return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const appSecret = process.env.META_APP_SECRET;
  if (appSecret) {
    const signature = request.headers.get('x-hub-signature-256') || '';
    const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
    if (!/^sha256=[a-f0-9]{64}$/i.test(signature) || !safeEqual(signature.toLowerCase(), expected)) {
      return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
    }
  }
  let body: { entry?: Array<{ messaging?: MessengerEvent[] }> };
  try {
    body = JSON.parse(rawBody);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid webhook payload.');
  } catch {
    return NextResponse.json({ error: 'Invalid webhook payload.' }, { status: 400 });
  }
  try {
    let processed = 0;
    for (const entry of Array.isArray(body.entry) ? body.entry : []) {
      for (const event of Array.isArray(entry.messaging) ? entry.messaging : []) {
        if (await handleEvent(event)) processed += 1;
      }
    }
    return NextResponse.json({ ok: true, processed });
  } catch (error) {
    console.error('[messenger-webhook] event processing failed:', error);
    return NextResponse.json({ error: 'Unable to process Messenger event.' }, { status: 500 });
  }
}
