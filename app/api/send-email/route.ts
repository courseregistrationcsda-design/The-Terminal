import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_REPLY_TO = 'horizonenrollments.csda@gmail.com';

export async function POST(request: NextRequest) {
  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: 'Invalid JSON request.' }, { status: 400 });
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON request.' }, { status: 400 });
  }

  const to = typeof payload.to === 'string' ? payload.to.trim() : '';
  const subject = typeof payload.subject === 'string' ? payload.subject.trim() : '';
  const body = typeof payload.body === 'string' ? payload.body.trim() : '';
  const requestedReplyTo = typeof payload.replyTo === 'string' ? payload.replyTo.trim() : '';
  const replyTo = EMAIL_PATTERN.test(requestedReplyTo) ? requestedReplyTo : DEFAULT_REPLY_TO;
  const appName = typeof payload.appName === 'string' ? payload.appName.trim() : '';

  if (!EMAIL_PATTERN.test(to)) {
    return NextResponse.json({ ok: false, error: 'A valid recipient email address is required.' }, { status: 400 });
  }
  if (!subject || !body) {
    return NextResponse.json({ ok: false, error: 'Subject and message body are required.' }, { status: 400 });
  }

  const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
  const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (smtpUser && smtpPass) {
    const smtpHost = (process.env.SMTP_HOST || 'https://gmail.com').replace(/^https?:\/\//, '');
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      await transporter.sendMail({
        from: `Cordillera School of Digital Arts <${smtpUser}>`,
        to,
        subject,
        text: body,
        replyTo,
        ...(appName ? { headers: { 'X-CSDA-App': appName } } : {}),
      });
      return NextResponse.json({ ok: true });
    } catch (error) {
      console.error('Registrar SMTP delivery failed:', error);
      return NextResponse.json({ ok: false, error: 'Unable to send email through the configured SMTP account.' }, { status: 502 });
    }
  }

  if (process.env.RESEND_API_KEY) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL || 'CSDA Registrar <onboarding@resend.dev>',
          to: [to],
          subject,
          text: body,
          reply_to: replyTo,
        }),
      });
      if (!response.ok) {
        console.error('Registrar Resend delivery failed:', await response.text());
        return NextResponse.json({ ok: false, error: 'Unable to send email through the configured sender.' }, { status: 502 });
      }
      return NextResponse.json({ ok: true });
    } catch (error) {
      console.error('Registrar Resend request failed:', error);
      return NextResponse.json({ ok: false, error: 'Unable to reach the configured email sender.' }, { status: 502 });
    }
  }

  return NextResponse.json({
    ok: false,
    error: 'Email sender credentials not configured in Vercel environment variables.',
  }, { status: 503 });
}
