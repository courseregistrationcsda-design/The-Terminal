import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { createClient } from '@supabase/supabase-js';
import {
  createStaffSession,
  generateWeeklyStaffCode,
  hashWeeklyStaffCode,
  hasStaffSessionSigningKey,
  STAFF_CODE_TTL_MS,
  STAFF_SESSION_COOKIE,
  verifyOwnerCode,
  verifyWeeklyStaffCode,
} from '@/lib/staffAuth';
import { safeDateFormat } from '@/lib/safeDateFormat';

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const MAX_TRACKED_CLIENTS = 10_000;
const OWNER = { fullName: 'Niño Jose Seriosa', email: 'courseregistration.csda@gmail.com', role: 'Owner' };
const STAFF_CODE_NOTICE = 'If your email is on the authorized staff roster, your 7-day access code has been sent.';
type AttemptState = { failures: number; lockedUntil: number; expiresAt: number };
const attemptsByClient = new Map<string, AttemptState>();
const staffCodeQueues = new Map<string, Promise<void>>();
const codeRequests = new Map<string, number>();
const CODE_REQUEST_INTERVAL_MS = 60_000;
const ROSTER_STATUS_CACHE_MS = 15_000;
let rosterStatusCache: { hasActiveStaff: boolean; expiresAt: number } | null = null;
let rosterStatusCheck: Promise<boolean> | null = null;

async function serializeStaffCodeRequest<T>(email: string, task: () => Promise<T>): Promise<T> {
  const previous = staffCodeQueues.get(email) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>(resolve => { release = resolve; });
  staffCodeQueues.set(email, current);
  await previous.catch(() => {});
  try { return await task(); }
  finally {
    release();
    if (staffCodeQueues.get(email) === current) staffCodeQueues.delete(email);
  }
}

function clientKey(request: NextRequest) {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown-client';
}

function getAdminSupabase() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && serviceKey ? createClient(url, serviceKey, { auth: { persistSession: false } }) : null;
}

export async function GET() {
  const now = Date.now();
  if (rosterStatusCache && rosterStatusCache.expiresAt > now) {
    return NextResponse.json({ hasActiveStaff: rosterStatusCache.hasActiveStaff }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const supabase = getAdminSupabase();
  if (!supabase) return NextResponse.json({ hasActiveStaff: false, statusUnavailable: true }, { status: 503 });
  if (!rosterStatusCheck) {
    rosterStatusCheck = (async () => {
      const { count, error } = await supabase.from('terminal_staff').select('id', { count: 'exact', head: true }).eq('role', 'Registrar').eq('is_active', true);
      if (error) throw error;
      const hasActiveStaff = (count || 0) > 0;
      rosterStatusCache = { hasActiveStaff, expiresAt: Date.now() + ROSTER_STATUS_CACHE_MS };
      return hasActiveStaff;
    })();
  }
  try {
    const hasActiveStaff = await rosterStatusCheck;
    return NextResponse.json({ hasActiveStaff }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[login] active registrar status check failed:', error);
    return NextResponse.json({ hasActiveStaff: false, statusUnavailable: true }, { status: 503 });
  } finally {
    rosterStatusCheck = null;
  }
}

function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(STAFF_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 12,
  });
}

function lockedOut(key: string, now: number) {
  for (const [client, state] of attemptsByClient) if (state.expiresAt <= now) attemptsByClient.delete(client);
  const state = attemptsByClient.get(key);
  if (!state || state.lockedUntil <= now) return null;
  return Math.ceil((state.lockedUntil - now) / 1000);
}

function recordFailure(key: string, now: number) {
  const failures = (attemptsByClient.get(key)?.failures || 0) + 1;
  const lockedUntil = failures >= MAX_ATTEMPTS ? now + LOCKOUT_MS : 0;
  attemptsByClient.delete(key);
  attemptsByClient.set(key, { failures: Math.min(failures, MAX_ATTEMPTS), lockedUntil, expiresAt: lockedUntil || now + LOCKOUT_MS });
  while (attemptsByClient.size > MAX_TRACKED_CLIENTS) {
    const oldest = attemptsByClient.keys().next().value;
    if (oldest === undefined) break;
    attemptsByClient.delete(oldest);
  }
  return lockedUntil;
}

function unauthorized(retryAfter?: number) {
  if (retryAfter) return NextResponse.json({ error: `Too many failed attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).`, retryAfter }, { status: 429, headers: { 'Retry-After': String(retryAfter) } });
  return NextResponse.json({ error: 'Invalid email or access code.' }, { status: 401 });
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

async function sendStaffCode(email: string, fullName: string, code: string, expiresAt: Date) {
  const expiration = safeDateFormat(expiresAt, { dateStyle: 'full', timeStyle: 'short', timeZone: 'Asia/Manila' }, 'en-PH', '');
  const subject = 'CSDA Terminal — Weekly Terminal Access Code';
  const text = `Hello ${fullName},\n\nYour Weekly Terminal Access Code is ${code}. It is valid until ${expiration} Philippine Time.\n\nIf you did not request this code, you can ignore this message.`;
  const safeName = escapeHtml(fullName);
  const html = `<div style="margin:0;background:#f8fafc;padding:32px 16px;font-family:Arial,sans-serif;color:#0f172a"><div style="max-width:520px;margin:0 auto;border:1px solid #e2e8f0;border-radius:16px;background:#fff;padding:28px"><div style="font-size:12px;font-weight:700;letter-spacing:1px;color:#64748b">CORDILLERA SCHOOL OF DIGITAL ARTS</div><h1 style="margin:20px 0 8px;font-size:22px">Weekly Terminal Access Code</h1><p>Hello ${safeName},</p><div style="margin:20px 0;border-radius:12px;background:#f1f5f9;padding:18px;text-align:center;font-size:32px;font-weight:700;letter-spacing:8px">${code}</div><p style="font-size:14px;line-height:1.6">This code expires on <strong>${escapeHtml(expiration)} Philippine Time</strong>.</p><p style="font-size:13px;color:#64748b">If you did not request this code, you can ignore this message.</p></div></div>`;
  const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
  const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (smtpUser && smtpPass) {
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    const transporter = nodemailer.createTransport({ host: (process.env.SMTP_HOST || 'smtp.gmail.com').replace(/^https?:\/\//i, ''), port: smtpPort, secure: process.env.SMTP_SECURE === 'true' || smtpPort === 465, auth: { user: smtpUser, pass: smtpPass }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 });
    await transporter.sendMail({ from: `"CSDA Terminal" <${smtpUser}>`, to: email, subject, text, html });
    return;
  }
  if (process.env.RESEND_API_KEY) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL || 'CSDA Terminal <onboarding@resend.dev>', to: [email], subject, text, html }),
    });
    if (!response.ok) throw new Error('Staff code email delivery failed.');
    return;
  }
  throw new Error('Staff code email delivery is not configured.');
}

async function requestStaffCode(emailValue: unknown, request: NextRequest) {
  const email = typeof emailValue === 'string' ? emailValue.trim().toLowerCase() : '';
  try {
    const supabase = getAdminSupabase();
    if (supabase && email) {
      const now = Date.now();
      for (const [key, at] of codeRequests) if (now - at >= CODE_REQUEST_INTERVAL_MS) codeRequests.delete(key);
      const client = clientKey(request);
      const requestKey = `${client}:${email}`;
      if (codeRequests.has(requestKey)) return NextResponse.json({ ok: true, message: STAFF_CODE_NOTICE });
      codeRequests.set(requestKey, now);
      await serializeStaffCodeRequest(email, async () => {
        const { data: staff, error } = await supabase.from('terminal_staff').select('id,full_name,email,role,is_active,weekly_otp_hash,otp_expires_at,session_version').eq('email', email).eq('is_active', true).neq('role', 'Owner').maybeSingle();
        if (error) throw error;
        if (!staff) return;
        const currentExpiry = staff.otp_expires_at ? new Date(staff.otp_expires_at).getTime() : 0;
        if (staff.weekly_otp_hash && Number.isFinite(currentExpiry) && currentExpiry > Date.now()) return;
        const { data: activeRows, error: activeRowsError } = await supabase.from('terminal_staff').select('id,weekly_otp_hash').eq('role', 'Registrar').eq('is_active', true).gt('otp_expires_at', new Date().toISOString());
        if (activeRowsError) throw activeRowsError;
        const code = generateWeeklyStaffCode(candidate => (activeRows || []).some(row => row.weekly_otp_hash && verifyWeeklyStaffCode(String(row.id), candidate, String(row.weekly_otp_hash))));
        const otpHash = hashWeeklyStaffCode(String(staff.id), code);
        const expiresAt = new Date(Date.now() + STAFF_CODE_TTL_MS);
        const currentSessionVersion = Number(staff.session_version ?? 1);
        const nextSessionVersion = currentSessionVersion + 1;
        let updateQuery = supabase.from('terminal_staff').update({ weekly_otp_hash: otpHash, otp_expires_at: expiresAt.toISOString(), session_version: nextSessionVersion }).eq('id', staff.id).eq('is_active', true).neq('role', 'Owner').eq('session_version', currentSessionVersion);
        updateQuery = staff.weekly_otp_hash == null ? updateQuery.is('weekly_otp_hash', null) : updateQuery.eq('weekly_otp_hash', staff.weekly_otp_hash);
        updateQuery = staff.otp_expires_at == null ? updateQuery.is('otp_expires_at', null) : updateQuery.eq('otp_expires_at', staff.otp_expires_at);
        const { data: updated, error: updateError } = await updateQuery.select('id,weekly_otp_hash,otp_expires_at,session_version').maybeSingle();
        if (!updateError && !updated) throw new Error('Weekly code changed during issuance; retry the request.');
        if (updateError || !updated || updated.weekly_otp_hash !== otpHash || new Date(updated.otp_expires_at).getTime() !== expiresAt.getTime() || Number(updated.session_version) !== nextSessionVersion) throw updateError || new Error('Weekly code update did not return the issued code.');
        try {
          await sendStaffCode(String(staff.email), String(staff.full_name), code, expiresAt);
        } catch (deliveryError) {
          const { data: rolledBack, error: rollbackError } = await supabase.from('terminal_staff').update({ weekly_otp_hash: staff.weekly_otp_hash, otp_expires_at: staff.otp_expires_at, session_version: currentSessionVersion }).eq('id', staff.id).eq('is_active', true).eq('session_version', nextSessionVersion).eq('weekly_otp_hash', otpHash).eq('otp_expires_at', expiresAt.toISOString()).select('id').maybeSingle();
          if (rollbackError || !rolledBack) console.error('[login] unable to restore prior weekly code after delivery failure:', rollbackError || 'row changed before rollback');
          throw deliveryError;
        }
      });
    }
  } catch (error) {
    console.error('[login] weekly staff code request failed:', error);
  }
  return NextResponse.json({ ok: true, message: STAFF_CODE_NOTICE });
}

export async function POST(req: NextRequest) {
  let payload: { action?: unknown; mode?: unknown; email?: unknown; code?: unknown; password?: unknown };
  try { payload = await req.json(); } catch { return NextResponse.json({ error: 'Invalid login request.' }, { status: 400 }); }
  if (payload?.action === 'request-code') return requestStaffCode(payload.email, req);
  if (payload?.password !== undefined && payload?.code === undefined) return NextResponse.json({ ok: false, error: 'Password-only login requests are not supported.' }, { status: 400 });
  if (!hasStaffSessionSigningKey()) return NextResponse.json({ ok: false, error: 'Session signing is not configured.' }, { status: 503 });

  const code = typeof payload?.code === 'string' ? payload.code : '';
  const ownerCode = process.env.TERMINAL_OWNER_CODE || '';
  const ownerCodeConfigured = /^\d{6}$/.test(ownerCode);
  const ownerCodeMatches = ownerCodeConfigured && verifyOwnerCode(code, ownerCode);
  const key = clientKey(req);
  const now = Date.now();

  if (ownerCodeMatches) {
    const supabase = getAdminSupabase();
    if (!supabase) return NextResponse.json({ ok: false, error: 'Unable to verify Owner access safely right now.' }, { status: 503 });
    const { data: activeRegistrars, error: registrarCheckError } = await supabase.from('terminal_staff').select('id,weekly_otp_hash').eq('role', 'Registrar').eq('is_active', true).gt('otp_expires_at', new Date(now).toISOString());
    if (registrarCheckError) return NextResponse.json({ ok: false, error: 'Unable to verify Owner access safely right now.' }, { status: 503 });
    const ownerCodeIsRegistrarOtp = (activeRegistrars || []).some(registrar => registrar.weekly_otp_hash && verifyWeeklyStaffCode(String(registrar.id), code, String(registrar.weekly_otp_hash)));
    if (!ownerCodeIsRegistrarOtp) {
      attemptsByClient.delete(key);
      const response = NextResponse.json({ ok: true, role: 'Owner' });
      setSessionCookie(response, createStaffSession(OWNER, now));
      return response;
    }
  }
  if (payload?.mode === 'owner' && !ownerCodeConfigured) {
    return NextResponse.json({ ok: false, error: 'Owner access code is not configured on the server.' }, { status: 500 });
  }
  const retryAfter = lockedOut(key, now);
  if (retryAfter) return unauthorized(retryAfter);
  if (!/^\d{6}$/.test(code)) {
    const lockedUntil = recordFailure(key, now);
    return lockedUntil ? unauthorized(Math.ceil((lockedUntil - now) / 1000)) : unauthorized();
  }

  const supabase = getAdminSupabase();
  if (!supabase) {
    const lockedUntil = recordFailure(key, now);
    return lockedUntil ? unauthorized(Math.ceil((lockedUntil - now) / 1000)) : NextResponse.json({ ok: false, error: 'Staff authentication is not configured on the server.' }, { status: 503 });
  }
  const { data: registrars, error: staffError } = await supabase.from('terminal_staff').select('id,full_name,email,role,is_active,weekly_otp_hash,otp_expires_at,session_version').eq('role', 'Registrar').eq('is_active', true).gt('otp_expires_at', new Date(now).toISOString());
  if (staffError) {
    const lockedUntil = recordFailure(key, now);
    return lockedUntil ? unauthorized(Math.ceil((lockedUntil - now) / 1000)) : NextResponse.json({ ok: false, error: 'Unable to verify staff access right now.' }, { status: 503 });
  }
  const matchingStaff: (typeof registrars)[number][] = [];
  for (const candidate of registrars || []) {
    const expiry = candidate.otp_expires_at ? new Date(candidate.otp_expires_at).getTime() : 0;
    const candidateMatches = Boolean(candidate.weekly_otp_hash && Number.isFinite(expiry) && expiry > now && verifyWeeklyStaffCode(String(candidate.id), code, String(candidate.weekly_otp_hash)));
    if (candidateMatches) matchingStaff.push(candidate);
  }
  if (matchingStaff.length !== 1) {
    const lockedUntil = recordFailure(key, now);
    return lockedUntil ? unauthorized(Math.ceil((lockedUntil - now) / 1000)) : unauthorized();
  }
  const staff = matchingStaff[0];
  const { data: activeStaff, error: updateError } = await supabase.from('terminal_staff').update({ last_login_at: new Date(now).toISOString() }).eq('id', staff.id).eq('role', 'Registrar').eq('is_active', true).eq('weekly_otp_hash', staff.weekly_otp_hash).eq('otp_expires_at', staff.otp_expires_at).eq('session_version', staff.session_version ?? 1).select('id,session_version').maybeSingle();
  if (updateError) return NextResponse.json({ ok: false, error: 'Unable to complete staff sign-in. Please try again.' }, { status: 500 });
  if (!activeStaff) return NextResponse.json({ ok: false, error: 'Staff access code changed or is no longer active.' }, { status: 403 });
  attemptsByClient.delete(key);
  const identity = { staffId: String(staff.id), fullName: String(staff.full_name), email: String(staff.email), role: 'Registrar', sessionVersion: Number(activeStaff.session_version ?? 1) };
  const response = NextResponse.json({ ok: true, role: 'Registrar' });
  setSessionCookie(response, createStaffSession(identity, now));
  return response;
}
