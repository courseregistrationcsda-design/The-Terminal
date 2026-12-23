import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

import { safeDateFormat } from '@/lib/safeDateFormat';
export async function GET(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const [{ data: activeCampaignRows, error }, { data: recentlyCompleted, error: completedError }] = await Promise.all([
    supabase.from('banner_campaigns').select('id,title,sent_count,total_recipients,status,daily_target').eq('status', 'sending').order('created_at', { ascending: false }),
    supabase.from('banner_campaigns').select('id,title,sent_count,total_recipients,status,completed_at').eq('status', 'completed').gte('completed_at', new Date(Date.now() - 15 * 60 * 1000).toISOString()).order('completed_at', { ascending: false }).limit(3),
  ]);
  if (error || completedError) return NextResponse.json({ error: 'Unable to load Banner campaign status.' }, { status: 500 });
  const day = safeDateFormat(new Date(), { timeZone: 'Asia/Manila' }, 'en-CA', '');
  const start = new Date(`${day}T00:00:00+08:00`).toISOString();
  const nextDay = new Date(new Date(start).getTime() + 86400000).toISOString();
  const activeCampaigns = await Promise.all((activeCampaignRows || []).map(async (campaign) => {
    const { count } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'sent').gte('sent_at', start).lt('sent_at', nextDay);
    return { ...campaign, remainingToday: Math.max(0, Number(campaign.daily_target || 0) - (count || 0)) };
  }));
  return NextResponse.json({ activeCampaigns, recentlyCompleted: recentlyCompleted || [] });
}
