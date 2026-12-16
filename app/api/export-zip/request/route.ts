import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { createHmac, randomUUID } from 'crypto';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

const VERIFIED_EMAIL = 'courseregistration.csda@gmail.com';
function createToken(): string {
  const payload = Buffer.from(JSON.stringify({ email: VERIFIED_EMAIL, exp: Date.now() + 15 * 60 * 1000, nonce: randomUUID() })).toString('base64url');
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SMTP_PASS || 'csda-terminal-export-secret';
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (!smtpUser || !smtpPass) return NextResponse.json({ error: 'Gmail SMTP is not configured.' }, { status: 503 });

  const token = createToken();
  const downloadUrl = `${request.nextUrl.origin}/api/export-zip/download?token=${encodeURIComponent(token)}`;
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const transporter = nodemailer.createTransport({
    host: (process.env.SMTP_HOST || 'smtp.gmail.com').replace(/^https?:\/\//i, ''),
    port: smtpPort,
    secure: process.env.SMTP_SECURE === 'true' || smtpPort === 465,
    auth: { user: smtpUser, pass: smtpPass },
  });
  try {
    await transporter.sendMail({
      from: `"CSDA Terminal Backup" <${smtpUser}>`,
      to: VERIFIED_EMAIL,
      subject: 'CSDA Terminal — Full Backup (.zip) Verification Link',
      text: `A full CSDA Terminal backup was requested. This one-time download link expires in 15 minutes:\n${downloadUrl}`,
      html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#18181b"><h2>CSDA Terminal Full Backup</h2><p>A full backup was requested. This verification link expires in 15 minutes.</p><p><a href="${downloadUrl}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#18181b;color:#fff;text-decoration:none">Download Full Archive (.zip)</a></p><p>If you did not request this archive, you can ignore this email.</p></div>`,
    });
  } catch (error) {
    console.error('[export-zip] unable to send verification link:', error);
    return NextResponse.json({ error: 'Unable to email the verification link.' }, { status: 502 });
  }
  return NextResponse.json({ ok: true, sentTo: VERIFIED_EMAIL }, { status: 200 });
}
