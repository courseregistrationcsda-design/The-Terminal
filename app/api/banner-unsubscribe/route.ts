import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
const page = (text: string, status = 200) => new NextResponse(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email preferences</title></head><body style="font:16px system-ui,sans-serif;background:#f8fafc;color:#172033;display:grid;place-items:center;min-height:90vh"><main style="max-width:520px;margin:24px;padding:36px;background:white;border:1px solid #e2e8f0;border-radius:16px;text-align:center"><h1 style="font-size:24px">Email preferences updated</h1><p>${text}</p></main></body></html>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
export async function GET(request: NextRequest) {
  const email = request.nextUrl.searchParams.get('email')?.trim() || '';
  const cid = request.nextUrl.searchParams.get('cid')?.trim() || '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !cid) return page('This unsubscribe link is invalid or incomplete.', 400);
  const normalized = email.toLowerCase();
  const { data: matches, error } = await supabase.from('banner_contacts').select('id').ilike('email', normalized);
  if (error) return page('We could not update your preferences right now. Please try again later.', 500);
  if (matches?.length) {
    const { error: updateError } = await supabase.from('banner_contacts').update({ unsubscribed: true }).in('id', matches.map((row) => row.id));
    if (updateError) return page('We could not update your preferences right now. Please try again later.', 500);
  }
  const { error: recipientError } = await supabase.from('banner_campaign_recipients').update({ status: 'unsubscribed' }).eq('campaign_id', cid).ilike('email', normalized).eq('status', 'queued');
  if (recipientError) return page('We could not update your preferences right now. Please try again later.', 500);
  return page('You have been unsubscribed from CSDA announcement emails.');
}
