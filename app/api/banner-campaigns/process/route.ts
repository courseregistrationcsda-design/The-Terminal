import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { processActiveBannerCampaigns } from './runner';
import { triggerContinuationIfNeeded } from './continuation';

export const maxDuration = 60;
function authorized(request: NextRequest) {
  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const authorization = request.headers.get('authorization') || '';
  const internalToken = request.headers.get('x-banner-internal-token') || '';
  return isAuthorizedRegistrarRequest(request, { allowCron: true }) || Boolean(secret && authorization === `Bearer ${secret}`) || Boolean(secret && internalToken === secret);
}
async function run(request: NextRequest, campaignId?: string) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  try {
    const result = await processActiveBannerCampaigns(campaignId, request.nextUrl.origin);
    const rawHop = Number(request.headers.get('x-banner-hop') || 0);
    const hop = Number.isInteger(rawHop) && rawHop >= 0 ? rawHop : 0;
    triggerContinuationIfNeeded(result, request.nextUrl.origin, campaignId, hop);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to process Banner campaigns.' }, { status: 500 });
  }
}
export async function GET(request: NextRequest) { return run(request); }
export async function POST(request: NextRequest) {
  const payload = await request.json().catch(() => null);
  const campaignId = typeof payload?.campaignId === 'string' ? payload.campaignId : undefined;
  return run(request, campaignId);
}
