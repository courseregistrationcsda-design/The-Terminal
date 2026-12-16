import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

const APP_COLUMNS = 'id, created_at, app_id, display_name, app_url, source_email, is_active';
const DEFAULT_SOURCE_EMAIL = 'courseregistration.csda@gmail.com';

export async function GET(req: NextRequest) {
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const { data, error } = await supabase
    .from('registered_apps')
    .select(APP_COLUMNS)
    .order('created_at', { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ apps: data || [] }, { status: 200 });
}

export async function POST(req: NextRequest) {
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected a JSON object');
  } catch {
    return NextResponse.json({ error: 'Expected a JSON object' }, { status: 400 });
  }

  const appId = String(body.app_id ?? '').trim().toLowerCase();
  const displayName = String(body.display_name ?? '').trim();
  if (appId.length < 2 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(appId)) {
    return NextResponse.json({ error: 'app_id must be a slug with lowercase letters, numbers, and hyphens (minimum 2 characters)' }, { status: 400 });
  }
  if (!displayName) return NextResponse.json({ error: 'display_name is required' }, { status: 400 });

  const { data, error } = await supabase
    .from('registered_apps')
    .insert({
      app_id: appId,
      display_name: displayName,
      app_url: typeof body.app_url === 'string' ? body.app_url.trim() : null,
      source_email: typeof body.source_email === 'string' && body.source_email.trim()
        ? body.source_email.trim().toLowerCase()
        : DEFAULT_SOURCE_EMAIL,
      is_active: true,
    })
    .select(APP_COLUMNS)
    .single();

  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'App ID already exists' }, { status: 409 });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ app: data }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected a JSON object');
  } catch {
    return NextResponse.json({ error: 'Expected a JSON object' }, { status: 400 });
  }

  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });

  const updates: Record<string, unknown> = {};
  if (Object.prototype.hasOwnProperty.call(body, 'is_active')) {
    if (typeof body.is_active !== 'boolean') return NextResponse.json({ error: 'is_active must be a boolean' }, { status: 400 });
    updates.is_active = body.is_active;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'display_name')) {
    if (typeof body.display_name !== 'string' || !body.display_name.trim()) return NextResponse.json({ error: 'display_name must be a non-empty string' }, { status: 400 });
    updates.display_name = body.display_name.trim();
  }
  if (Object.prototype.hasOwnProperty.call(body, 'app_url')) {
    if (body.app_url !== null && typeof body.app_url !== 'string') return NextResponse.json({ error: 'app_url must be a string or null' }, { status: 400 });
    updates.app_url = typeof body.app_url === 'string' ? body.app_url.trim() : null;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'source_email')) {
    if (body.source_email !== null && typeof body.source_email !== 'string') return NextResponse.json({ error: 'source_email must be a string or null' }, { status: 400 });
    updates.source_email = typeof body.source_email === 'string' ? body.source_email.trim().toLowerCase() : null;
  }
  if (!Object.keys(updates).length) return NextResponse.json({ error: 'At least one supported field is required' }, { status: 400 });

  const { data, error } = await supabase
    .from('registered_apps')
    .update(updates)
    .eq('id', id)
    .select(APP_COLUMNS)
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ app: data }, { status: 200 });
}
