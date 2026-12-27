import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { sanitizeCarouselAttribution } from '@/lib/socialPostCarousel';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PREFERRED_REPLY_CHANNELS = ['Messenger', 'Call / SMS', 'WhatsApp / Viber', 'Email'] as const;
const inquiryRateWindowMs = 10 * 60 * 1000;
const inquiryRateLimit = 5;
const inquiryRateBuckets = new Map<string, number[]>();
const DEFAULT_INQUIRY_APP_ID = 'social-inquiries';
const DEFAULT_CATCH_URL = 'https://theterminal-lake.vercel.app';

function catchEndpoint() {
  const configured = (process.env.TERMINAL_CATCH_URL || '').trim().replace(/^["']|["']$/g, '').trim();
  try {
    const parsed = new URL(configured || DEFAULT_CATCH_URL);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') throw new Error('Unsupported catch URL protocol');
    parsed.search = '';
    parsed.hash = '';
    const pathname = parsed.pathname.replace(/\/+$/, '');
    parsed.pathname = pathname.endsWith('/api/catch') ? pathname : `${pathname}/api/catch`;
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return `${DEFAULT_CATCH_URL}/api/catch`;
  }
}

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
  const preferredChannel = typeof body.preferredChannel === 'string' && PREFERRED_REPLY_CHANNELS.includes(body.preferredChannel as typeof PREFERRED_REPLY_CHANNELS[number]) ? body.preferredChannel : phone ? 'Call / SMS' : email ? 'Email' : '';
  const rawChannelDetail = typeof body.channelDetail === 'string' ? body.channelDetail : '';
  const channelDetail = rawChannelDetail.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  const socialSource = (typeof body.socialSource === 'string' ? body.socialSource : 'Direct').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Direct';
  const carousel = body.slide === undefined ? null : sanitizeCarouselAttribution(body.slide, body.total, body.ratio);
  const cleanQuestion = question.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();

  if (!fullName || fullName.length > 160) return NextResponse.json({ error: 'Enter your full name.' }, { status: 400 });
  if (!email && !phone && preferredChannel !== 'Messenger') return NextResponse.json({ error: 'Provide a mobile number or email address.' }, { status: 400 });
  if (email && !EMAIL_PATTERN.test(email)) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  if (phone.length > 40) return NextResponse.json({ error: 'Enter a valid mobile number.' }, { status: 400 });
  if (!cleanQuestion || cleanQuestion.length > 3000) return NextResponse.json({ error: 'Enter your question or course interest.' }, { status: 400 });
  if (preferredChannel === 'Email' && !email) return NextResponse.json({ error: 'Enter an email address for your preferred reply channel.' }, { status: 400 });
  if ((preferredChannel === 'Call / SMS' || preferredChannel === 'WhatsApp / Viber') && !phone) return NextResponse.json({ error: 'Enter a mobile number for your preferred reply channel.' }, { status: 400 });

  const channelLabel = preferredChannel === 'Messenger' ? 'Facebook Name or m.me/username' : preferredChannel === 'Email' ? 'Email Address' : 'Mobile Number';
  const cleanChannelDetail = channelDetail || (preferredChannel === 'Messenger' ? 'Messenger handoff' : preferredChannel === 'Email' ? email : phone);
  const slidePrefix = carousel ? `[SLIDE ${carousel.slide} OF ${carousel.total}] ` : '';
  const notes = `${slidePrefix}[QUICK INQUIRY • ${socialSource}] • Preferred Reply: ${preferredChannel} • ${channelLabel}: ${cleanChannelDetail} — Question: ${cleanQuestion}`;
  const suppliedReference = typeof body.reference === 'string' ? body.reference.trim().toUpperCase() : '';
  const reference = /^CSDA-2027-[A-F0-9]{8}$/.test(suppliedReference) ? suppliedReference : referenceId();
  if (process.env.NODE_ENV === 'test') {
    return NextResponse.json({ ok: true, reference_id: reference, notes, isolated: true }, { status: 201 });
  }

  let targetAppId = '';
  if (program) {
    const { data: targetApp, error } = await supabase.from('registered_apps').select('app_id').eq('app_id', program.toLowerCase()).eq('is_active', true).maybeSingle();
    if (error) targetAppId = program.toLowerCase();
    else if (!targetApp) return NextResponse.json({ error: 'The target app is not active.' }, { status: 400 });
    else targetAppId = targetApp.app_id;
  } else {
    const { data: fallbackApps, error } = await supabase.from('registered_apps').select('app_id').in('app_id', [DEFAULT_INQUIRY_APP_ID, 'csda-links']).eq('is_active', true);
    targetAppId = error
      ? DEFAULT_INQUIRY_APP_ID
      : fallbackApps?.find(app => app.app_id === DEFAULT_INQUIRY_APP_ID)?.app_id || fallbackApps?.find(app => app.app_id === 'csda-links')?.app_id || DEFAULT_INQUIRY_APP_ID;
  }

  try {
    const response = await fetch(catchEndpoint(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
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
        question: cleanQuestion,
        program,
        channel,
        poster,
        preferred_reply_channel: preferredChannel,
        channel_detail: cleanChannelDetail,
        social_source: socialSource,
        ...(carousel ? { slide: carousel.slide, total: carousel.total, ratio: carousel.ratio } : {}),
        notes,
        status: 'New',
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return NextResponse.json({ error: result.error || 'Unable to save your inquiry. Please try again.' }, { status: response.status >= 500 ? 502 : response.status });
    return NextResponse.json({ ok: true, reference_id: reference }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Unable to send your inquiry. Check your connection and try again.' }, { status: 502 });
  }
}
