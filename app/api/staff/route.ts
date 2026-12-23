import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { createClient } from '@supabase/supabase-js';
import { generateWeeklyStaffCode, hashWeeklyStaffCode, STAFF_CODE_TTL_MS, STAFF_SESSION_COOKIE, verifyStaffSession, verifyWeeklyStaffCode } from '@/lib/staffAuth';

import { safeDateFormat } from '@/lib/safeDateFormat';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PUBLIC_STAFF_FIELDS = 'id,full_name,email,role,is_active,otp_expires_at,last_login_at,created_at';

function getAdminSupabase() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && serviceKey ? createClient(url, serviceKey, { auth: { persistSession: false } }) : null;
}

async function ownerContext(request: NextRequest) {
  const token = request.cookies.get(STAFF_SESSION_COOKIE)?.value || '';
  const session = verifyStaffSession(token);
  if (!session || session.role !== 'Owner') return { response: NextResponse.json({ ok: false, error: 'Forbidden.' }, { status: 403 }), supabase: null };
  const supabase = getAdminSupabase();
  if (!supabase) return { response: NextResponse.json({ ok: false, error: 'Staff roster service is not configured.' }, { status: 503 }), supabase: null };
  return { response: null, supabase };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

async function emailWeeklyCode(email: string, fullName: string, code: string, expiresAt: Date, welcome = false) {
  const formattedExpiry = safeDateFormat(expiresAt, { dateStyle: 'full', timeStyle: 'short', timeZone: 'Asia/Manila' }, 'en-PH', '');
  const subject = welcome ? 'Welcome to The Terminal — Your Weekly Access Code' : 'CSDA Terminal — Your New Weekly Access Code';
  const text = `${welcome ? `Welcome to The Terminal, ${fullName}.` : `Hello ${fullName},`}\n\nYour Weekly Terminal Access Code is ${code}. It expires ${formattedExpiry} Philippine Time.\n\nIf you did not expect this message, contact the CSDA Owner.`;
  const safeName = escapeHtml(fullName);
  const safeExpiry = escapeHtml(formattedExpiry);
  const html = `<div style="margin:0;background:#f8fafc;padding:32px 16px;font-family:Arial,sans-serif;color:#0f172a"><div style="max-width:520px;margin:0 auto;border:1px solid #e2e8f0;border-radius:16px;background:#fff;padding:28px"><div style="font-size:12px;font-weight:700;letter-spacing:1px;color:#64748b">CORDILLERA SCHOOL OF DIGITAL ARTS</div><h1 style="margin:20px 0 8px;font-size:22px">Weekly Terminal Access Code</h1><p>${welcome ? `Welcome to The Terminal, ${safeName}.` : `Hello ${safeName},`}</p><div style="margin:20px 0;border-radius:12px;background:#f1f5f9;padding:18px;text-align:center;font-size:32px;font-weight:700;letter-spacing:8px">${code}</div><p style="font-size:14px;line-height:1.6">Your code expires <strong>${safeExpiry} Philippine Time</strong>.</p><p style="font-size:13px;color:#64748b">If you did not expect this message, contact the CSDA Owner.</p></div></div>`;
  const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
  const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (smtpUser && smtpPass) {
    const port = Number(process.env.SMTP_PORT || 465);
    const transporter = nodemailer.createTransport({ host: (process.env.SMTP_HOST || 'smtp.gmail.com').replace(/^https?:\/\//i, ''), port, secure: process.env.SMTP_SECURE === 'true' || port === 465, auth: { user: smtpUser, pass: smtpPass } });
    await transporter.sendMail({ from: `"CSDA Terminal" <${smtpUser}>`, to: email, subject, text, html });
    return true;
  }
  if (process.env.RESEND_API_KEY) {
    const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL || 'CSDA Terminal <onboarding@resend.dev>', to: [email], subject, text, html }) });
    if (!response.ok) throw new Error('Email delivery failed.');
    return true;
  }
  throw new Error('Email delivery is not configured.');
}

type StaffCodeRow = { id: string; full_name: string; email: string; weekly_otp_hash?: string | null; otp_expires_at?: string | null; session_version?: number | null; last_otp_rotation_request_id?: string | null; last_otp_rotation_email_sent?: boolean | null };

async function issueCode(supabase: NonNullable<ReturnType<typeof getAdminSupabase>>, staff: StaffCodeRow, welcome = false, bumpSessionVersion = false, currentSessionVersion = 1, rotationRequestId?: string) {
  const now = new Date();
  const { data: activeRows, error: activeRowsError } = await supabase.from('terminal_staff').select('id,weekly_otp_hash').eq('role', 'Registrar').eq('is_active', true).gt('otp_expires_at', now.toISOString());
  if (activeRowsError) throw activeRowsError;
  const code = generateWeeklyStaffCode(candidate => (activeRows || []).some(row => row.weekly_otp_hash && verifyWeeklyStaffCode(String(row.id), candidate, String(row.weekly_otp_hash))));
  const otpHash = hashWeeklyStaffCode(staff.id, code);
  const expiresAt = new Date(Date.now() + STAFF_CODE_TTL_MS);
  const nextSessionVersion = bumpSessionVersion ? currentSessionVersion + 1 : currentSessionVersion;
  const updateValues = { weekly_otp_hash: otpHash, otp_expires_at: expiresAt.toISOString(), ...(bumpSessionVersion ? { session_version: nextSessionVersion } : {}), ...(rotationRequestId ? { last_otp_rotation_request_id: rotationRequestId, last_otp_rotation_email_sent: false } : {}) };
  let updateQuery = supabase.from('terminal_staff').update(updateValues).eq('id', staff.id).eq('is_active', true).neq('role', 'Owner');
  if (bumpSessionVersion) updateQuery = updateQuery.eq('session_version', currentSessionVersion);
  const { data: updated, error } = await updateQuery.select('id').maybeSingle();
  if (error || !updated) throw error || new Error('Staff session changed during code rotation; retry the request.');
  try {
    await emailWeeklyCode(staff.email, staff.full_name, code, expiresAt, welcome);
  } catch (deliveryError) {
    const rollbackValues = { weekly_otp_hash: staff.weekly_otp_hash ?? null, otp_expires_at: staff.otp_expires_at ?? null, ...(bumpSessionVersion ? { session_version: currentSessionVersion } : {}), ...(rotationRequestId ? { last_otp_rotation_request_id: staff.last_otp_rotation_request_id ?? null, last_otp_rotation_email_sent: staff.last_otp_rotation_email_sent ?? false } : {}) };
    let rollbackQuery = supabase.from('terminal_staff').update(rollbackValues).eq('id', staff.id).eq('is_active', true).eq('weekly_otp_hash', otpHash).eq('otp_expires_at', expiresAt.toISOString());
    if (bumpSessionVersion) rollbackQuery = rollbackQuery.eq('session_version', nextSessionVersion);
    if (rotationRequestId) rollbackQuery = rollbackQuery.eq('last_otp_rotation_request_id', rotationRequestId);
    const { data: rolledBack, error: rollbackError } = await rollbackQuery.select('id').maybeSingle();
    if (rollbackError || !rolledBack) console.error('[staff] unable to restore prior code after email delivery failure:', rollbackError || 'row changed before rollback');
    throw deliveryError;
  }
  if (rotationRequestId) {
    const { error: statusError } = await supabase.from('terminal_staff').update({ last_otp_rotation_email_sent: true }).eq('id', staff.id).eq('session_version', nextSessionVersion).eq('last_otp_rotation_request_id', rotationRequestId);
    if (statusError) console.error('[staff] unable to persist OTP rotation delivery status:', statusError);
  }
  return { expiresAt: expiresAt.toISOString(), emailSent: true };
}

export async function GET(request: NextRequest) {
  const context = await ownerContext(request);
  if (context.response) return context.response;
  const { data, error } = await context.supabase!.from('terminal_staff').select(PUBLIC_STAFF_FIELDS).order('created_at', { ascending: true });
  if (error) return NextResponse.json({ ok: false, error: 'Unable to load the authorized personnel roster.' }, { status: 500 });
  return NextResponse.json({ ok: true, staff: data || [] });
}

export async function POST(request: NextRequest) {
  const context = await ownerContext(request);
  if (context.response) return context.response;
  let payload: { fullName?: unknown; email?: unknown };
  try { payload = await request.json(); } catch { return NextResponse.json({ ok: false, error: 'Invalid request.' }, { status: 400 }); }
  const fullName = typeof payload.fullName === 'string' ? payload.fullName.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!fullName || fullName.length > 160 || !EMAIL_PATTERN.test(email) || email.length > 254) return NextResponse.json({ ok: false, error: 'Enter a valid full name and email address.' }, { status: 400 });
  const { data: staff, error } = await context.supabase!.from('terminal_staff').insert({ full_name: fullName, email, role: 'Registrar', is_active: true }).select(PUBLIC_STAFF_FIELDS).single();
  if (error || !staff) return NextResponse.json({ ok: false, error: error?.code === '23505' ? 'A staff member with that email already exists.' : 'Unable to onboard this staff member.' }, { status: error?.code === '23505' ? 409 : 500 });
  try {
    const delivery = await issueCode(context.supabase!, staff, true);
    const { data: updated } = await context.supabase!.from('terminal_staff').select(PUBLIC_STAFF_FIELDS).eq('id', staff.id).maybeSingle();
    return NextResponse.json({ ok: true, staff: updated || { ...staff, otp_expires_at: delivery.expiresAt }, emailSent: delivery.emailSent });
  } catch (error) {
    console.error('[staff] code issue failed after onboarding:', error);
    return NextResponse.json({ ok: true, staff, emailSent: false });
  }
}

export async function PATCH(request: NextRequest) {
  const context = await ownerContext(request);
  if (context.response) return context.response;
  let payload: { id?: unknown; action?: unknown; is_active?: unknown; requestId?: unknown };
  try { payload = await request.json(); } catch { return NextResponse.json({ ok: false, error: 'Invalid request.' }, { status: 400 }); }
  const id = typeof payload.id === 'string' ? payload.id : '';
  if (!id) return NextResponse.json({ ok: false, error: 'Staff id is required.' }, { status: 400 });
  const { data: staff, error: lookupError } = await context.supabase!.from('terminal_staff').select('id,full_name,email,role,is_active,session_version,weekly_otp_hash,otp_expires_at,last_otp_rotation_request_id,last_otp_rotation_email_sent').eq('id', id).maybeSingle();
  if (lookupError) return NextResponse.json({ ok: false, error: 'Unable to load this staff member.' }, { status: 500 });
  if (!staff) return NextResponse.json({ ok: false, error: 'Staff member not found.' }, { status: 404 });
  if (staff.role === 'Owner') return NextResponse.json({ ok: false, error: 'The Owner record cannot be changed here.' }, { status: 403 });
  if (payload.action === 'rotate-otp') {
    const requestId = typeof payload.requestId === 'string' ? payload.requestId : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) return NextResponse.json({ ok: false, error: 'A valid rotation request id is required.' }, { status: 400 });
    if (staff.last_otp_rotation_request_id === requestId) {
      const { data: currentStaff, error } = await context.supabase!.from('terminal_staff').select(PUBLIC_STAFF_FIELDS).eq('id', id).maybeSingle();
      if (error || !currentStaff) return NextResponse.json({ ok: false, error: 'Unable to load the completed rotation.' }, { status: 500 });
      if (staff.last_otp_rotation_email_sent !== true) return NextResponse.json({ ok: false, error: 'This rotation request is still being completed; retry with the same request.' }, { status: 409 });
      return NextResponse.json({ ok: true, staff: currentStaff, emailSent: true, replayed: true });
    }
    try {
      const delivery = await issueCode(context.supabase!, staff, false, true, Number(staff.session_version ?? 1), requestId);
      const { data: updated, error } = await context.supabase!.from('terminal_staff').select(PUBLIC_STAFF_FIELDS).eq('id', id).maybeSingle();
      if (error) return NextResponse.json({ ok: false, error: 'Code was issued, but the roster could not be refreshed.' }, { status: 500 });
      return NextResponse.json({ ok: true, staff: updated, emailSent: delivery.emailSent });
    } catch (error) {
      console.error('[staff] code rotation failed:', error);
      return NextResponse.json({ ok: false, error: 'Unable to issue a new weekly code.' }, { status: 500 });
    }
  }
  if (payload.action === 'toggle-active') {
    const isActive = typeof payload.is_active === 'boolean' ? payload.is_active : !staff.is_active;
    const currentSessionVersion = Number(staff.session_version ?? 1);
    const updateQuery = context.supabase!.from('terminal_staff').update({ is_active: isActive, ...(!isActive ? { session_version: currentSessionVersion + 1 } : {}) }).eq('id', id).neq('role', 'Owner').eq('session_version', currentSessionVersion);
    const { data: updated, error } = await updateQuery.select(PUBLIC_STAFF_FIELDS).maybeSingle();
    if (error || !updated) return NextResponse.json({ ok: false, error: 'Unable to update this staff member.' }, { status: 500 });
    return NextResponse.json({ ok: true, staff: updated });
  }
  return NextResponse.json({ ok: false, error: 'Unsupported staff action.' }, { status: 400 });
}

export async function DELETE(request: NextRequest) {
  const context = await ownerContext(request);
  if (context.response) return context.response;
  let payload: { id?: unknown };
  try { payload = await request.json(); } catch { return NextResponse.json({ ok: false, error: 'Invalid request.' }, { status: 400 }); }
  const id = typeof payload.id === 'string' ? payload.id : '';
  if (!id) return NextResponse.json({ ok: false, error: 'Staff id is required.' }, { status: 400 });
  const { data: staff, error: lookupError } = await context.supabase!.from('terminal_staff').select('id,role').eq('id', id).maybeSingle();
  if (lookupError) return NextResponse.json({ ok: false, error: 'Unable to load this staff member.' }, { status: 500 });
  if (!staff) return NextResponse.json({ ok: false, error: 'Staff member not found.' }, { status: 404 });
  if (staff.role === 'Owner') return NextResponse.json({ ok: false, error: 'The Owner record cannot be removed.' }, { status: 403 });
  const { error } = await context.supabase!.from('terminal_staff').delete().eq('id', id).neq('role', 'Owner');
  if (error) return NextResponse.json({ ok: false, error: 'Unable to remove this staff member.' }, { status: 500 });
  return NextResponse.json({ ok: true, removedId: id });
}
