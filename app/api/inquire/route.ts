import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const inquiryRateWindowMs = 10 * 60 * 1000;
const inquiryRateLimit = 5;
const inquiryRateBuckets = new Map<string, number[]>();

function referenceId() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `CSDA-2027-${Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-real-ip')?.trim() || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const now = Date.now();
  const recent = (inquiryRateBuckets.get(ip) || []).filter(timestamp => now - timestamp < inquiryRateWindowMs);
  if (inquiryRateBuckets.size > 10000) {
    for (const [key, timestamps] of inquiryRateBuckets) {
      if (!timestamps.some(timestamp => now - timestamp < inquiryRateWindowMs)) inquiryRateBuckets.delete(key);
    }
  }
  if (recent.length >= inquiryRateLimit) return NextResponse.json({ error: 'Too many inquiries. Please try again in a few minutes.' }, { status: 429, headers: { 'Retry-After': '600' } });
  recent.push(now);
  inquiryRateBuckets.set(ip, recent);
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid body');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'A valid inquiry is required.' }, { status: 400 });
  }

  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  const program = typeof body.program === 'string' && body.program.trim() ? body.program.trim().slice(0, 120) : typeof body.app_id === 'string' ? body.app_id.trim().slice(0, 120) : '';
  const channel = typeof body.channel === 'string' && body.channel.trim() ? body.channel.trim().slice(0, 120) : 'facebook';
  const poster = typeof body.poster === 'string' ? body.poster.trim().slice(0, 500) : '';

  if (!fullName || fullName.length > 160) return NextResponse.json({ error: 'Enter your full name.' }, { status: 400 });
  if (!email && !phone) return NextResponse.json({ error: 'Provide a mobile number or email address.' }, { status: 400 });
  if (email && !EMAIL_PATTERN.test(email)) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  if (phone.length > 40) return NextResponse.json({ error: 'Enter a valid mobile number.' }, { status: 400 });
  if (!question || question.length > 3000) return NextResponse.json({ error: 'Enter your question or course interest.' }, { status: 400 });

  let targetAppId = '';
  if (program) {
    const { data: targetApp, error } = await supabase.from('registered_apps').select('app_id').eq('app_id', program.toLowerCase()).eq('is_active', true).maybeSingle();
    if (error) return NextResponse.json({ error: 'Unable to verify the target app.' }, { status: 503 });
    if (!targetApp) return NextResponse.json({ error: 'The target app is not active.' }, { status: 400 });
    targetAppId = targetApp.app_id;
  } else {
    const { data: fallbackApps, error } = await supabase.from('registered_apps').select('app_id').in('app_id', ['social-inquiries', 'csda-links']).eq('is_active', true);
    if (error) return NextResponse.json({ error: 'Unable to verify the target app.' }, { status: 503 });
    targetAppId = fallbackApps?.find(app => app.app_id === 'social-inquiries')?.app_id || fallbackApps?.find(app => app.app_id === 'csda-links')?.app_id || '';
    if (!targetAppId) return NextResponse.json({ error: 'No active default inquiry app is available.' }, { status: 503 });
  }

  const suppliedReference = typeof body.reference === 'string' ? body.reference.trim().toUpperCase() : '';
  const reference = /^CSDA-2027-[A-F0-9]{8}$/.test(suppliedReference) ? suppliedReference : referenceId();
  if (process.env.NODE_ENV === 'test') {
    return NextResponse.json({ ok: true, reference_id: reference, isolated: true }, { status: 201 });
  }

  const deploymentHost = process.env.VERCEL_URL || process.env.NEXT_PUBLIC_SITE_URL;
  const baseUrl = deploymentHost
    ? `${deploymentHost.startsWith('http') ? deploymentHost : `https://${deploymentHost}`}`.replace(/\/$/, '')
    : new URL(request.url).origin;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${baseUrl}/api/catch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        app_id: targetAppId,
        source_email: 'courseregistration.csda@gmail.com',
        submission_type: 'Inquiry',
        reference_id: reference,
        full_name: fullName,
        client_name: fullName,
        email,
        client_email: email,
        phone,
        client_phone: phone,
        question,
        program,
        channel,
        poster,
        status: 'New',
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return NextResponse.json({ error: result.error || 'Unable to save your inquiry. Please try again.' }, { status: response.status >= 500 ? 502 : response.status });
    return NextResponse.json({ ok: true, reference_id: reference }, { status: 201 });
  } catch (error) {
    const timeoutError = error instanceof Error && error.name === 'AbortError';
    return NextResponse.json({ error: timeoutError ? 'The request timed out. Please try again.' : 'Unable to send your inquiry. Check your connection and try again.' }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
