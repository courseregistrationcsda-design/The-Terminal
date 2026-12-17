import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
export const maxDuration = 60;
const esc = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
function makeMailer() {
  const user = process.env.SMTP_USER || process.env.GMAIL_USER; const pass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error('SMTP is not configured.');
  const port = Number(process.env.SMTP_PORT || 465);
  return nodemailer.createTransport({ host: (process.env.SMTP_HOST || 'smtp.gmail.com').replace(/^https?:\/\//i, ''), port, secure: process.env.SMTP_SECURE === 'true' || port === 465, auth: { user, pass } });
}
async function processBatch(request: NextRequest) {
  const day = today(); let processed = 0; let remainingToday = 0; let queuedCount = 0;
  const { data: campaigns, error } = await supabase.from('banner_campaigns').select('*').eq('status', 'sending').order('created_at', { ascending: true });
  if (error) return NextResponse.json({ error: 'Unable to load sending campaigns.' }, { status: 500 });
  for (const campaign of campaigns || []) {
    // Manila day boundary uses ISO instants to avoid locale/date parsing ambiguity.
    const start = new Date(`${day}T00:00:00+08:00`).toISOString(); const nextDay = new Date(new Date(start).getTime() + 86400000).toISOString();
    const { count: countSent } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'sent').gte('sent_at', start).lt('sent_at', nextDay);
    const already = countSent || 0; remainingToday = Math.max(0, Number(campaign.daily_target || 0) - already);
    const { count: queueBefore } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'queued');
    queuedCount = queueBefore || 0;
    const { data: batch } = remainingToday > 0 ? await supabase.from('banner_campaign_recipients').select('id,contact_id,name,email').eq('campaign_id', campaign.id).eq('status', 'queued').order('id').limit(Math.min(remainingToday, 20)) : { data: [] as any[] };
    let transport: nodemailer.Transporter | null = null;
    for (const recipient of batch || []) {
      if (recipient.contact_id) {
        const { data: contact } = await supabase.from('banner_contacts').select('unsubscribed').eq('id', recipient.contact_id).maybeSingle();
        if (!contact || contact.unsubscribed) { await supabase.from('banner_campaign_recipients').update({ status: 'unsubscribed' }).eq('id', recipient.id); continue; }
      }
      try {
        transport ||= makeMailer();
        const base = process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin;
        const unsubscribe = `${base}/api/banner-unsubscribe?email=${encodeURIComponent(recipient.email)}&cid=${encodeURIComponent(campaign.id)}`;
        const name = String(recipient.name || 'Friend'); const headline = String(campaign.headline || ''); const destination = String(campaign.destination_url || '');
        const image = typeof campaign.image_url === 'string' && campaign.image_url.startsWith('https://') ? `<a href="${esc(destination)}"><img src="${esc(campaign.image_url)}" alt="${esc(headline)}" style="width:100%;max-width:600px;height:auto;border-radius:10px;display:block"/></a>` : '';
        const body = String(campaign.body_text || '').replace(/\{name\}/gi, name);
        const html = `<div style="font:16px/1.6 Arial,sans-serif;color:#172033;max-width:600px;margin:auto">${image}<p>Hi ${esc(name)},</p><h1 style="font-size:24px">${esc(headline)}</h1><p>${esc(body).replace(/\n/g, '<br>')}</p><p><a href="${esc(destination)}" style="display:inline-block;background:#133b70;color:#fff;padding:13px 22px;border-radius:6px;text-decoration:none;font-weight:bold">${esc(String(campaign.cta_label || 'Learn More'))}</a></p><hr style="border:0;border-top:1px solid #e2e8f0;margin-top:32px"><p style="font-size:12px;color:#64748b">CSDA announcements · <a href="${esc(unsubscribe)}">Unsubscribe</a></p></div>`;
        await transport.sendMail({ from: String(campaign.sender_email || 'courseregistration.csda@gmail.com'), to: recipient.email, subject: String(campaign.subject), text: `Hi ${name},\n\n${headline}\n\n${body}\n\n${campaign.cta_label || 'Learn More'}: ${destination}\n\nUnsubscribe: ${unsubscribe}`, html, headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
        await supabase.from('banner_campaign_recipients').update({ status: 'sent', sent_at: new Date().toISOString(), error_message: null }).eq('id', recipient.id);
        await supabase.from('banner_campaigns').update({ sent_count: Number(campaign.sent_count || 0) + 1, last_batch_date: day }).eq('id', campaign.id);
        campaign.sent_count = Number(campaign.sent_count || 0) + 1; processed += 1; remainingToday = Math.max(0, remainingToday - 1);
      } catch (error) {
        await supabase.from('banner_campaign_recipients').update({ status: 'failed', error_message: error instanceof Error ? error.message.slice(0, 500) : 'SMTP delivery failed' }).eq('id', recipient.id);
      }
      await new Promise((resolve) => setTimeout(resolve, 900));
    }
    const { count } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'queued');
    queuedCount = count || 0;
    if (queuedCount === 0) await supabase.from('banner_campaigns').update({ status: 'completed', completed_at: new Date().toISOString() }).eq('id', campaign.id);
    else if (remainingToday > 0 && processed > 0) void fetch(`${request.nextUrl.origin}/api/banner-campaigns/process`, { method: 'POST', headers: { authorization: `Bearer ${process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ''}` } }).catch(() => undefined);
  }
  return NextResponse.json({ processed, remainingToday, queuedCount });
}
function processAuthorized(request: NextRequest) { const secret = process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY; const auth = request.headers.get('authorization') || ''; return isAuthorizedRegistrarRequest(request, { allowCron: true }) || Boolean(secret && auth === `Bearer ${secret}`); }
export async function GET(request: NextRequest) { if (!processAuthorized(request)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 }); return processBatch(request); }
export async function POST(request: NextRequest) { if (!processAuthorized(request)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 }); return processBatch(request); }
