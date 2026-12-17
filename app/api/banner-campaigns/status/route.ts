import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

export async function GET(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const [{ data: activeCampaigns, error }, { data: recentlyCompleted, error: completedError }] = await Promise.all([
    supabase.from('banner_campaigns').select('id,title,sent_count,total_recipients,status').eq('status', 'sending').order('created_at', { ascending: false }),
    supabase.from('banner_campaigns').select('id,title,sent_count,total_recipients,status,completed_at').eq('status', 'completed').gte('completed_at', new Date(Date.now() - 15 * 60 * 1000).toISOString()).order('completed_at', { ascending: false }).limit(3),
  ]);
  if (error || completedError) return NextResponse.json({ error: 'Unable to load Banner campaign status.' }, { status: 500 });
  const active = activeCampaigns || [];
  if (active.length > 0 && (process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    const origin = request.nextUrl.origin;
    void fetch(`${origin}/api/banner-campaigns/process`, { method: 'POST', headers: { authorization: `Bearer ${process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY}` } }).catch(() => undefined);
  }
  return NextResponse.json({ activeCampaigns: active, recentlyCompleted: recentlyCompleted || [] });
}
