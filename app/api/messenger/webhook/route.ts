import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

function validSignature(rawBody: string, signature: string, secret: string): boolean {
  const match = signature.match(/^sha256=([a-f0-9]{64})$/i);
  if (!match) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const supplied = Buffer.from(match[1], 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function referenceFromEvent(event: any): string {
  const referral = event?.referral?.ref || event?.message?.referral?.ref || event?.postback?.referral?.ref || '';
  const sources = [referral, event?.message?.text, event?.postback?.title, event?.postback?.payload]
    .filter((value): value is string => typeof value === 'string');
  for (const source of sources) {
    const match = source.match(/\b([A-Z]+-\d{4}-[A-Z0-9]{8})\b/i);
    if (match) return match[1].toUpperCase();
  }
  return '';
}

function safePayload(value: unknown): Record<string, any> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value === 'string') {
    try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; }
  }
  return {};
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mode = params.get('hub.mode');
  const verifyToken = process.env.META_VERIFY_TOKEN;
  const suppliedToken = params.get('hub.verify_token');
  const challenge = params.get('hub.challenge');
  if (mode !== 'subscribe' || !verifyToken || suppliedToken !== verifyToken || !challenge) {
    return NextResponse.json({ error: 'Webhook verification failed.' }, { status: 403 });
  }
  return new Response(challenge, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export async function POST(request: NextRequest) {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret) return NextResponse.json({ error: 'Messenger webhook signature verification is not configured.' }, { status: 503 });
  const rawBody = await request.text();
  const signature = request.headers.get('x-hub-signature-256') || '';
  if (!validSignature(rawBody, signature, appSecret)) return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });

  let payload: any;
  try { payload = JSON.parse(rawBody); } catch { return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 }); }
  if (payload?.object !== 'page' || !Array.isArray(payload.entry)) return NextResponse.json({ received: true, ignored: true });

  let processed = 0;
  for (const entry of payload.entry) {
    if (!Array.isArray(entry?.messaging)) continue;
    for (const event of entry.messaging) {
      if (event?.message?.is_echo) continue;
      const psid = typeof event?.sender?.id === 'string' ? event.sender.id.trim() : '';
      if (!psid || (!event?.message && !event?.postback && !event?.referral)) continue;
      const referenceId = referenceFromEvent(event);
      if (!referenceId) continue;

      const { data: submission, error: lookupError } = await supabase.from('submissions')
        .select('id,app_id,reference_id,raw_payload')
        .or(`reference_id.eq.${referenceId},raw_payload->>reference_id.eq.${referenceId},raw_payload->>referenceId.eq.${referenceId}`)
        .maybeSingle();
      if (lookupError) return NextResponse.json({ error: 'Unable to look up the inquiry reference.' }, { status: 500 });
      if (!submission) continue;
      const rawPayload = safePayload(submission.raw_payload);
      const submissionType = String(rawPayload.submission_type || rawPayload.submissionType || '').trim().toLowerCase();
      const term = String(rawPayload.term || '').trim().toLowerCase();
      if (String(submission.app_id || '').toLowerCase() !== 'social-inquiries' && submissionType !== 'inquiry' && !term.startsWith('quick inquiry')) continue;

      const receivedAt = typeof event.timestamp === 'number' ? new Date(event.timestamp).toISOString() : new Date().toISOString();
      const messageText = String(event?.message?.text || event?.postback?.title || event?.postback?.payload || '[Messenger interaction]').slice(0, 1000);
      const { error: updateError } = await supabase.from('submissions').update({
        raw_payload: { ...rawPayload, messenger_psid: psid, messenger_latest_message: messageText, messenger_received_at: receivedAt },
        is_read: false,
      }).eq('id', submission.id);
      if (updateError) return NextResponse.json({ error: 'Unable to save the Messenger contact.' }, { status: 500 });

      const messageId = typeof event?.message?.mid === 'string' ? `messenger:${event.message.mid}` : `messenger:${psid}:${event.timestamp || receivedAt}`;
      const { data: existing, error: existingError } = await supabase.from('submission_emails')
        .select('id').eq('submission_id', submission.id).eq('message_id', messageId).maybeSingle();
      if (existingError) return NextResponse.json({ error: 'Unable to check the Messenger thread.' }, { status: 500 });
      if (!existing) {
        const { error: insertError } = await supabase.from('submission_emails').insert({
          submission_id: submission.id,
          direction: 'inbound',
          sender_email: `messenger:${psid}`,
          recipient_email: 'Cordillera School of Digital Arts',
          subject: `Messenger inquiry · Ref ${referenceId}`,
          body: messageText,
          message_id: messageId,
          is_read: false,
          sent_at: receivedAt,
        });
        if (insertError) return NextResponse.json({ error: 'Unable to add the Messenger message to the inquiry thread.' }, { status: 500 });
      }
      processed += 1;
    }
  }
  return NextResponse.json({ received: true, processed });
}
