import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { normalizeSubmission } from '@/lib/submissions';

export const dynamic = 'force-dynamic';

type InquiryRow = { id: string; app_id: string; status: string | null; raw_payload: unknown; created_at?: string };
type MessengerAttachment = { type?: string; payload?: { url?: string; sticker_id?: number } };
type MessengerEvent = {
  sender?: { id?: string };
  timestamp?: number;
  message?: { mid?: string; text?: string; is_echo?: boolean; attachments?: MessengerAttachment[] };
  postback?: { mid?: string; title?: string; payload?: string; ref?: string; referral?: { ref?: string } };
  referral?: { ref?: string };
};

type StoredMessage = { direction: string; text: string; mid: string; timestamp: string; attachments?: Array<{ type: string; url?: string; sticker_id?: number }> };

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

function bindingProof(psid: string, secret: string) {
  return `v1:${createHmac('sha256', secret).update(`messenger-binding:${psid}`).digest('hex')}`;
}

function referenceCode(value: string) {
  return value.match(/\bCSDA-2027-[A-F0-9]{8}\b/i)?.[0]?.toUpperCase() || '';
}

function stableMessages(messages: Array<Record<string, unknown>>) {
  return messages.sort((a, b) => {
    const time = Date.parse(String(a.timestamp || '')) - Date.parse(String(b.timestamp || ''));
    return (Number.isFinite(time) ? time : 0) || String(a.mid || '').localeCompare(String(b.mid || ''));
  });
}

async function findInquiry(field: 'messenger_link_token' | 'reference_id' | 'messenger_psid', value: string) {
  const { data, error } = await supabase.from('submissions')
    .select('id,app_id,status,raw_payload,created_at')
    .eq(`raw_payload->>${field}`, value)
    .limit(2);
  if (error) throw error;
  if (!Array.isArray(data) || data.length !== 1) return null;
  return data[0] as InquiryRow;
}

async function loadInquiry(id: string) {
  const { data, error } = await supabase.from('submissions')
    .select('id,app_id,status,raw_payload,created_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data as InquiryRow | null;
}

async function appendIncoming(row: InquiryRow, psid: string, message: StoredMessage, secret: string) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const current = attempt === 0 ? row : await loadInquiry(row.id);
    if (!current) return false;
    const raw = payloadRecord(current.raw_payload);
    const boundPsid = typeof raw.messenger_psid === 'string' ? raw.messenger_psid : '';
    if (boundPsid && boundPsid !== psid) return false;
    const messages = Array.isArray(raw.messenger_messages) ? raw.messenger_messages.filter(item => item && typeof item === 'object') as Array<Record<string, unknown>> : [];
    if (messages.some(item => item.mid === message.mid)) return true;
    const nextPayload = {
      ...raw,
      messenger_psid: psid,
      messenger_binding_proof: bindingProof(psid, secret),
      messenger_messages: stableMessages([...messages, message]),
    };
    const revision = Number.isSafeInteger(Number(raw.messenger_revision)) && Number(raw.messenger_revision) >= 0 ? Number(raw.messenger_revision) : 0;
    const hasRevision = raw.messenger_revision !== undefined && raw.messenger_revision !== null;
    const versionedPayload = { ...nextPayload, messenger_revision: revision + 1 };
    let update = supabase.from('submissions').update({ raw_payload: versionedPayload, is_read: false }).eq('id', current.id);
    update = hasRevision
      ? update.eq('raw_payload->>messenger_revision', String(raw.messenger_revision))
      : update.is('raw_payload->>messenger_revision', null);
    const { data, error } = await update.select('id').maybeSingle();
    if (error) throw error;
    if (data) return true;
  }
  return false;
}

async function newReferenceId() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const reference = `CSDA-2027-${randomBytes(4).toString('hex').toUpperCase()}`;
    const { data, error } = await supabase.from('submissions').select('id').eq('raw_payload->>reference_id', reference).limit(1);
    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) return reference;
  }
  throw new Error('Unable to allocate an inquiry reference.');
}

function deterministicInquiryId(psid: string) {
  const bytes = createHash('sha256').update(`csda-messenger-inquiry:${psid}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function insertMessengerInquiry(psid: string, message: StoredMessage, secret: string, sourceReference = '') {
  const reference = await newReferenceId();
  const linkToken = randomUUID();
  const normalized = normalizeSubmission({
    app_id: 'social-inquiries',
    status: 'New',
    submission_type: 'Inquiry',
    reference_id: reference,
    channel: 'Messenger',
    preferred_channel: 'Messenger',
    preferred_reply_channel: 'Messenger',
    messenger_link_token: linkToken,
    messenger_psid: psid,
    messenger_binding_proof: bindingProof(psid, secret),
    messenger_source_reference_id: sourceReference || undefined,
    messenger_messages: [message],
    question: message.text,
    social_source: 'Facebook Messenger',
  });
  const id = deterministicInquiryId(psid);
  const { data, error } = await supabase.from('submissions').insert({ ...normalized, id }).select('id').single();
  if (!error) return data.id;
  if (error.code === '23505') {
    const existing = await loadInquiry(id);
    const existingPayload = payloadRecord(existing?.raw_payload);
    if (existing && existingPayload.messenger_psid === psid && await appendIncoming(existing, psid, message, secret)) return existing.id;
  }
  throw error;
}

function toStoredMessage(event: MessengerEvent): StoredMessage {
  const text = String(event.message?.text || event.postback?.title || '').trim().slice(0, 2000);
  const attachments = (event.message?.attachments || []).slice(0, 10).map(attachment => ({
    type: String(attachment.type || 'file').slice(0, 80),
    ...(typeof attachment.payload?.url === 'string' ? { url: attachment.payload.url.slice(0, 2000) } : {}),
    ...(typeof attachment.payload?.sticker_id === 'number' ? { sticker_id: attachment.payload.sticker_id } : {}),
  }));
  const attachmentText = attachments.map(item => `[Attachment: ${item.type}${item.url ? ` ${item.url}` : ''}${item.sticker_id ? ` sticker ${item.sticker_id}` : ''}]`).join('\n');
  const canonicalEvent = JSON.stringify(event);
  const mid = String(event.message?.mid || event.postback?.mid || `evt_${createHash('sha256').update(canonicalEvent).digest('hex')}`).slice(0, 250);
  const eventTime = Number(event.timestamp);
  const timestamp = Number.isFinite(eventTime) && Math.abs(eventTime) < 8.64e15 ? new Date(eventTime).toISOString() : new Date().toISOString();
  return {
    direction: 'inbound',
    text: [text, attachmentText].filter(Boolean).join('\n').slice(0, 4000) || '[Messenger postback]',
    mid,
    timestamp,
    ...(attachments.length ? { attachments } : {}),
  };
}

async function handleEvent(event: MessengerEvent, secret: string) {
  const psid = typeof event.sender?.id === 'string' ? event.sender.id.trim() : '';
  if (!psid || event.message?.is_echo || (!event.message && !event.postback)) return false;
  const message = toStoredMessage(event);
  const referral = String(event.referral?.ref || event.postback?.referral?.ref || event.postback?.ref || '').trim().slice(0, 200);
  const text = String(event.message?.text || event.postback?.title || '').trim();
  const refCode = referenceCode(referral) || referenceCode(text);
  const textToken = text.match(/\b(?:token|ref)\s*[:=]\s*([A-Za-z0-9_-]{12,200})\b/i)?.[1] || text.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i)?.[0] || '';
  const linkToken = (referral && !referenceCode(referral) ? referral : textToken).slice(0, 200);

  // A previously authenticated sender's binding always wins over a new referral.
  const { data: senderMatches, error: senderError } = await supabase.from('submissions')
    .select('id,app_id,status,raw_payload,created_at')
    .eq('raw_payload->>messenger_psid', psid)
    .limit(2);
  if (senderError) throw senderError;
  if (Array.isArray(senderMatches) && senderMatches.length > 1) return false;
  const existingSender = Array.isArray(senderMatches) && senderMatches.length === 1 ? senderMatches[0] as InquiryRow : null;
  if (existingSender) {
    const raw = payloadRecord(existingSender.raw_payload);
    if (raw.messenger_binding_proof !== bindingProof(psid, secret)) return false;
    return appendIncoming(existingSender, psid, message, secret);
  }

  // The random Messenger link token is a capability; a public reference code is not proof of ownership.
  if (linkToken && !referenceCode(linkToken)) {
    const linkedInquiry = await findInquiry('messenger_link_token', linkToken);
    if (linkedInquiry) {
      const raw = payloadRecord(linkedInquiry.raw_payload);
      if (!raw.messenger_psid || raw.messenger_psid === psid) {
        const linked = await appendIncoming(linkedInquiry, psid, message, secret);
        if (linked) return true;
      }
    }
  }

  // Reference-only greetings become their own inquiry and never claim the referenced submission.
  await insertMessengerInquiry(psid, message, secret, refCode);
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
  if (!appSecret) return NextResponse.json({ error: 'Messenger webhook signature validation is not configured.' }, { status: 503 });
  const signature = request.headers.get('x-hub-signature-256') || '';
  const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  if (!/^sha256=[a-f0-9]{64}$/i.test(signature) || !safeEqual(signature.toLowerCase(), expected)) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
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
        if (await handleEvent(event, appSecret)) processed += 1;
      }
    }
    return NextResponse.json({ ok: true, processed });
  } catch (error) {
    console.error('[messenger-webhook] event processing failed:', error);
    return NextResponse.json({ error: 'Unable to process Messenger event.' }, { status: 500 });
  }
}
