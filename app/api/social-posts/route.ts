import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import type { SocialPost, SocialPostStatus } from '@/lib/socialPostSchedule';

const STATUSES: SocialPostStatus[] = ['Draft', 'Scheduled', 'Posted', 'Archived'];
const MAX_COVER_LENGTH = 120 * 1024;

function validIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validTime(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function validTrackingUrl(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !/[\r\n]/.test(value);
  } catch { return false; }
}

function validPost(value: unknown): value is SocialPost {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const post = value as Record<string, unknown>;
  return typeof post.id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(post.id)
    && typeof post.app_id === 'string' && post.app_id.length > 0 && post.app_id.length <= 120
    && typeof post.app_name === 'string' && post.app_name.length <= 160
    && (post.ratio === '4x5' || post.ratio === '3x2')
    && Number.isInteger(post.total_slides) && Number(post.total_slides) >= 2 && Number(post.total_slides) <= 4
    && Number.isInteger(post.cta_slide) && Number(post.cta_slide) >= 1 && Number(post.cta_slide) <= Number(post.total_slides)
    && (post.ratio !== '3x2' || post.total_slides === 3)
    && typeof post.headline === 'string' && post.headline.length <= 200
    && typeof post.subtitle === 'string' && post.subtitle.length <= 300
    && typeof post.caption === 'string' && post.caption.length <= 10000
    && typeof post.tracking_url === 'string' && post.tracking_url.length <= 1000 && validTrackingUrl(post.tracking_url)
    && STATUSES.includes(post.status as SocialPostStatus)
    && typeof post.scheduled_date === 'string' && (!post.scheduled_date || validIsoDate(post.scheduled_date))
    && typeof post.scheduled_time === 'string' && (!post.scheduled_time || validTime(post.scheduled_time))
    && (post.status !== 'Scheduled' || Boolean(post.scheduled_date && post.scheduled_time))
    && typeof post.cover_webp_data_url === 'string' && post.cover_webp_data_url.startsWith('data:image/webp;base64,') && post.cover_webp_data_url.length <= MAX_COVER_LENGTH
    && typeof post.created_at === 'string' && Number.isFinite(Date.parse(post.created_at));
}

export async function GET() {
  if (process.env.NODE_ENV === 'test') return NextResponse.json({ posts: [], isolated: true });
  const { data, error } = await supabase.from('social_posts').select('*').order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: 'Unable to load saved social posts.' }, { status: 500 });
  return NextResponse.json({ posts: data || [] });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'A social post payload is required.' }, { status: 400 }); }
  const candidate = body && typeof body === 'object' && !Array.isArray(body) && 'post' in body ? (body as { post: unknown }).post : body;
  if (!validPost(candidate)) return NextResponse.json({ error: 'The social post metadata is invalid.' }, { status: 400 });
  if (process.env.NODE_ENV === 'test') return NextResponse.json({ post: candidate, isolated: true }, { status: 201 });
  const { data, error } = await supabase.from('social_posts').upsert(candidate, { onConflict: 'id' }).select('*').single();
  if (error) return NextResponse.json({ error: 'Unable to save the social post.' }, { status: 500 });
  return NextResponse.json({ post: data }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid payload');
    body = parsed as Record<string, unknown>;
  } catch { return NextResponse.json({ error: 'A status update is required.' }, { status: 400 }); }
  const id = typeof body.id === 'string' ? body.id : '';
  const status = body.status as SocialPostStatus;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) || !STATUSES.includes(status)) return NextResponse.json({ error: 'The social post update is invalid.' }, { status: 400 });
  const changes: Record<string, string> = { status };
  if (body.scheduled_date !== undefined) {
    if (typeof body.scheduled_date !== 'string' || !validIsoDate(body.scheduled_date)) return NextResponse.json({ error: 'Choose a valid Asia/Manila date.' }, { status: 400 });
    changes.scheduled_date = body.scheduled_date;
  }
  if (body.scheduled_time !== undefined) {
    if (typeof body.scheduled_time !== 'string' || !validTime(body.scheduled_time)) return NextResponse.json({ error: 'Choose a valid Asia/Manila time.' }, { status: 400 });
    changes.scheduled_time = body.scheduled_time;
  }
  if (status === 'Scheduled' && (!changes.scheduled_date || !changes.scheduled_time)) return NextResponse.json({ error: 'A scheduled post needs a date and time.' }, { status: 400 });
  if (process.env.NODE_ENV === 'test') return NextResponse.json({ post: { id, ...changes }, isolated: true });
  const { data, error } = await supabase.from('social_posts').update(changes).eq('id', id).select('*').single();
  if (error || !data) return NextResponse.json({ error: 'Unable to update the social post.' }, { status: 500 });
  return NextResponse.json({ post: data });
}
