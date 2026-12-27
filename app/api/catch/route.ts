import { createHmac } from 'node:crypto';
import { after, NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { sendSubmissionPushAlert } from '@/lib/webPush';
import nodemailer from 'nodemailer';
import { normalizeSubmission } from '@/lib/submissions';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-terminal-key',
};
const APPROVED_SOURCE_EMAILS = new Set([
  'courseregistration.csda@gmail.com',
  'horizonenrollments.csda@gmail.com',
]);

function jsonWithCors(body: unknown, status: number, extraHeaders: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...CORS_HEADERS, ...extraHeaders } });
}

function slideAttribution(payload: Record<string, any>) {
  const slide = payload.slide;
  const ratio = payload.ratio;
  const total = ratio === '3x2' ? 3 : payload.total;
  if (ratio !== undefined && ratio !== '3x2' && ratio !== '4x5') return null;
  if (!Number.isInteger(slide) || slide < 1 || slide > 4) return null;
  if (!Number.isInteger(total) || total < 2 || total > 4 || slide > total) return null;
  return { slide, total };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV === 'test') return jsonWithCors({ ok: true, isolated: true }, 201);
  let payload: Record<string, any>;
  try {
    payload = await req.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Expected a JSON object');
  } catch {
    return jsonWithCors({ error: 'Expected a JSON object' }, 400);
  }

  const attribution = slideAttribution(payload);
  if (attribution) {
    const existingNotes = typeof payload.notes === 'string' ? payload.notes : '';
    const notesWithoutPrefix = existingNotes.replace(/^\s*\[SLIDE\s+\d+\s+OF\s+\d+\]\s*/i, '');
    payload.notes = `[SLIDE ${attribution.slide} OF ${attribution.total}] ${notesWithoutPrefix}`;
  }

  const sourceEmail = String(payload.source_email || '').trim().toLowerCase();
  const incomingAppId = String(payload.app_id || payload.app_source || '').trim().toLowerCase();
  const hasContact = ['email', 'client_email', 'parentEmail', 'phone', 'client_phone', 'parentPhone']
    .some((field) => String(payload[field] ?? '').trim().length > 0);
  const messengerInquiry = payload.submission_type === 'Inquiry' && payload.preferred_reply_channel === 'Messenger';
  if (!hasContact && !messengerInquiry) return jsonWithCors({ error: 'At least one contact identifier is required' }, 400);

  const suppliedKey = req.headers.get('x-terminal-key');
  const legacyKeyAccepted = Boolean(
    process.env.TERMINAL_INGEST_KEY && suppliedKey === process.env.TERMINAL_INGEST_KEY,
  );
  let sourceEmailApproved = APPROVED_SOURCE_EMAILS.has(sourceEmail);

  if (!sourceEmailApproved && !legacyKeyAccepted && incomingAppId) {
    const { data, error } = await supabase
      .from('registered_apps')
      .select('id')
      .eq('app_id', incomingAppId)
      .eq('is_active', true)
      .maybeSingle();
    if (error) return jsonWithCors({ error: error.message }, 500);
    sourceEmailApproved = Boolean(data);
  }

  if (!sourceEmailApproved && !legacyKeyAccepted) {
    return jsonWithCors({ error: 'Unverified source' }, 403);
  }

  const retryReference = String(payload.reference_id || payload.referenceId || '').trim();
  if (incomingAppId === 'csda-links' && /^CSDA-2027-[A-F0-9]{8}$/i.test(retryReference)) {
    const { data: existing, error: existingError } = await supabase.from('submissions')
      .select('id').eq('app_id', 'csda-links').eq('raw_payload->>reference_id', retryReference).maybeSingle();
    if (existingError) return jsonWithCors({ error: 'Unable to verify inquiry retry.' }, 500);
    if (existing) return jsonWithCors({ ok: true, id: existing.id, reference_id: retryReference, duplicate: true }, 200);
  }

  const rateWindowSeconds = Math.min(3600, Math.max(1, Number(process.env.TERMINAL_CATCH_RATE_LIMIT_WINDOW_SECONDS) || 60));
  const rateLimit = Math.min(10_000, Math.max(1, Number(process.env.TERMINAL_CATCH_RATE_LIMIT_MAX) || 20));
  const clientAddress = req.headers.get('x-real-ip')?.trim()
    || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || 'unknown-client';
  const rateKeySecret = process.env.TERMINAL_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!rateKeySecret) return jsonWithCors({ error: 'Intake rate limiting is not configured.' }, 503);
  const rateBucket = createHmac('sha256', rateKeySecret).update(`${clientAddress}|${incomingAppId || 'unknown'}`).digest('hex');
  const { data: withinLimit, error: rateLimitError } = await supabase.rpc('claim_terminal_push_rate_limit', {
    p_bucket_key: rateBucket,
    p_window_seconds: rateWindowSeconds,
    p_limit: rateLimit,
  });
  if (rateLimitError) {
    console.error('[catch] intake rate-limit check failed:', rateLimitError.message);
    return jsonWithCors({ error: 'Intake protection is temporarily unavailable.' }, 503);
  }
  if (withinLimit !== true) return jsonWithCors({ error: 'Too many submissions. Please try again shortly.' }, 429, { 'Retry-After': String(rateWindowSeconds) });

  payload.app_id = incomingAppId || 'unknown';
  const submission = normalizeSubmission(payload);
  const { data, error } = await supabase.from('submissions').insert(submission).select('id').single();
  if (error) return jsonWithCors({ error: error.message }, 400);
  // Next's after() keeps dispatch outside the webhook response path. The push helper
  // catches configuration, database, and delivery failures so intake is unaffected.
  after(async () => { await sendSubmissionPushAlert(); });

  const normalizedClientEmail = String(payload.email || payload.contact_email || payload.client_email || payload.parentEmail || '').trim().toLowerCase();
  const referenceId = String(payload.reference_id || payload.referenceId || data.id);
  const initialEmail = payload.initial_email;
  if (initialEmail && typeof initialEmail === 'object' && !Array.isArray(initialEmail)
    && (initialEmail.subject != null || initialEmail.body != null)) {
    try {
      const messageId = String(initialEmail.message_id || `<init-${referenceId}-${Date.now()}@csda.local>`);
      const { data: existingEmail, error: lookupError } = await supabase.from('submission_emails')
        .select('id').eq('submission_id', data.id).eq('message_id', messageId).maybeSingle();
      if (lookupError) throw lookupError;
      if (!existingEmail) {
        const { error: seedError } = await supabase.from('submission_emails').insert({
          submission_id: data.id,
          direction: 'outbound',
          sender_email: String(initialEmail.sender_email || initialEmail.from || 'courseregistration.csda@gmail.com'),
          recipient_email: String(initialEmail.recipient_email || initialEmail.to || normalizedClientEmail),
          subject: String(initialEmail.subject || `CSDA Enrollment Confirmation — ${referenceId}`),
          body: String(initialEmail.body || initialEmail.html || initialEmail.text || ''),
          message_id: messageId,
          sent_at: String(initialEmail.sent_at || new Date().toISOString()),
        });
        if (seedError) throw seedError;
      }
    } catch (seedErr) {
      console.error('[catch] initial_email seed warning:', seedErr);
    }
  }

  // Keep the existing auto-reply and Gmail backup behavior after the insert.
  const host = process.env.SMTP_HOST;
  const replyTo = 'courseregistration.csda@gmail.com';
  if (host) {
    const transporter = nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    });
    const from = process.env.MAIL_FROM || process.env.SMTP_USER;
    const email = payload.email || payload.contact_email || payload.client_email || payload.parentEmail;
    if (from && email && process.env.AUTO_REPLY_SUBJECT && process.env.AUTO_REPLY_TEXT) {
      await transporter.sendMail({ from, to: email, subject: process.env.AUTO_REPLY_SUBJECT.replace(/^(?:\s*\[Ref\s+[^\]]+\]\s*)+/i, ''), text: process.env.AUTO_REPLY_TEXT, replyTo });
    }
    const { data: settings } = await supabase.from('terminal_settings').select('forward_copy_to_gmail').limit(1).maybeSingle();
    if (settings?.forward_copy_to_gmail && process.env.FORWARD_TO_GMAIL && from) {
      await transporter.sendMail({ from, to: process.env.FORWARD_TO_GMAIL, subject: `New submission · ${submission.app_id}`, text: JSON.stringify(payload, null, 2), replyTo });
    }
  }

  return jsonWithCors({ ok: true, id: data.id }, 201);
}
