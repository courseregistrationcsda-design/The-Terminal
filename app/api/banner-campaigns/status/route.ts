import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

export async function GET(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const { data, error } = await supabase.from('banner_campaigns').select('id,title,sent_count,total_recipients,status').eq('status', 'sending').order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: 'Unable to load active Banner campaigns.' }, { status: 500 });
  const activeCampaigns = data || [];
  if (activeCampaigns.length > 0 && (process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    const origin = request.nextUrl.origin;
    void fetch(`${origin}/api/banner-campaigns/process`, { method: 'POST', headers: { authorization: `Bearer ${process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY}` } }).catch(() => undefined);
  }
  return NextResponse.json({ activeCampaigns });
}
