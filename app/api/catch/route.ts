import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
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

function jsonWithCors(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  let payload: Record<string, any>;
  try {
    payload = await req.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Expected a JSON object');
  } catch {
    return jsonWithCors({ error: 'Expected a JSON object' }, 400);
  }

  const sourceEmail = String(payload.source_email || '').trim().toLowerCase();
  const incomingAppId = String(payload.app_id || payload.app_source || '').trim().toLowerCase();
  const hasContact = ['email', 'client_email', 'parentEmail', 'phone', 'client_phone', 'parentPhone']
    .some((field) => String(payload[field] ?? '').trim().length > 0);
  if (!hasContact) return jsonWithCors({ error: 'At least one contact identifier is required' }, 400);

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

  payload.app_id = incomingAppId || 'unknown';
  const submission = normalizeSubmission(payload);
  const { data, error } = await supabase.from('submissions').insert(submission).select('id').single();
  if (error) return jsonWithCors({ error: error.message }, 400);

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
