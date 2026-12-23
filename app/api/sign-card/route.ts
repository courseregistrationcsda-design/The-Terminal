import { createHmac } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { verifyActiveSession } from '@/lib/staffAuth';
import { supabase } from '@/lib/supabase';

function sanitizeText(value: unknown, limit: number) {
  if (typeof value !== 'string') return '';
  return value.replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function cardSignatureKey() {
  return process.env.TERMINAL_SESSION_SECRET || process.env.TERMINAL_LOGIN_PASSWORD || '';
}

export async function POST(request: NextRequest) {
  const auth = await verifyActiveSession(request);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid request');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'A valid card request is required.' }, { status: 400 });
  }

  const appId = typeof body.app_id === 'string' ? body.app_id.trim().toLowerCase() : '';
  const title = sanitizeText(body.title, 90);
  const desc = sanitizeText(body.desc, 160);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(appId) || !title || !desc) {
    return NextResponse.json({ error: 'An active app, headline, and subtitle are required.' }, { status: 400 });
  }

  const { data: app, error } = await supabase.from('registered_apps').select('app_id').eq('app_id', appId).eq('is_active', true).maybeSingle();
  if (error) return NextResponse.json({ error: 'Unable to verify the target app.' }, { status: 503 });
  if (!app) return NextResponse.json({ error: 'The target app is not active.' }, { status: 400 });

  const key = cardSignatureKey();
  if (!key) return NextResponse.json({ error: 'Card signing is not configured.' }, { status: 503 });
  const sig = createHmac('sha256', key).update(`social-card-v1\n${appId}\n${title}\n${desc}`).digest().subarray(0, 16).toString('base64url');
  return NextResponse.json({ app_id: appId, title, desc, sig }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
