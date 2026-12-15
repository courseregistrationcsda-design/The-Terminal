import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import nodemailer from 'nodemailer';
import { normalizeSubmission } from '@/lib/submissions';

export async function POST(req: NextRequest) {
  if (!process.env.TERMINAL_INGEST_KEY || req.headers.get('x-terminal-key') !== process.env.TERMINAL_INGEST_KEY) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let payload: Record<string, any>;
  try {
    payload = await req.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Expected a JSON object');
  } catch {
    return NextResponse.json({ error: 'Expected a JSON object' }, { status: 400 });
  }

  const submission = normalizeSubmission(payload);
  const { data, error } = await supabase.from('submissions').insert(submission).select('id').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const host = process.env.SMTP_HOST;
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
      await transporter.sendMail({ from, to: email, subject: process.env.AUTO_REPLY_SUBJECT, text: process.env.AUTO_REPLY_TEXT });
    }
    const { data: settings } = await supabase.from('terminal_settings').select('forward_copy_to_gmail').limit(1).maybeSingle();
    if (settings?.forward_copy_to_gmail && process.env.FORWARD_TO_GMAIL && from) {
      await transporter.sendMail({ from, to: process.env.FORWARD_TO_GMAIL, subject: `New submission · ${submission.app_id}`, text: JSON.stringify(payload, null, 2) });
    }
  }

  return NextResponse.json({ ok: true, id: data.id }, { status: 201 });
}
