import nodemailer from 'nodemailer';
import { supabase } from '@/lib/supabase';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const manilaDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
function createMailer() {
  const user = process.env.SMTP_USER || process.env.GMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error('Gmail SMTP is not configured.');
  const port = Number(process.env.SMTP_PORT || 465);
  return nodemailer.createTransport({ host: (process.env.SMTP_HOST || 'smtp.gmail.com').replace(/^https?:\/\//i, ''), port, secure: process.env.SMTP_SECURE === 'true' || port === 465, auth: { user, pass } });
}

export async function processActiveBannerCampaigns(targetCampaignId?: string, origin?: string) {
  const day = manilaDate();
  let processed = 0;
  let remainingToday = 0;
  let queuedCount = 0;
  const query = supabase.from('banner_campaigns').select('*').eq('status', 'sending').order('created_at', { ascending: true });
  const { data: campaigns, error } = targetCampaignId ? await query.eq('id', targetCampaignId) : await query;
  if (error) throw new Error('Unable to load sending campaigns.');
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || (origin?.startsWith('https://') ? origin : 'https://theterminal-lake.vercel.app');

  for (const campaign of campaigns || []) {
    const start = new Date(`${day}T00:00:00+08:00`).toISOString();
    const nextDay = new Date(new Date(start).getTime() + 86400000).toISOString();
    const { count: sentToday } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'sent').gte('sent_at', start).lt('sent_at', nextDay);
    remainingToday = Math.max(0, Number(campaign.daily_target || 0) - (sentToday || 0));
    const { count: queuedBefore } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'queued');
    queuedCount = queuedBefore || 0;
    const limit = Math.min(remainingToday, 20);
    const { data: batch, error: batchError } = limit > 0 ? await supabase.from('banner_campaign_recipients').select('id,contact_id,name,email').eq('campaign_id', campaign.id).eq('status', 'queued').order('id').limit(limit) : { data: [], error: null };
    if (batchError) throw new Error('Unable to load queued campaign recipients.');
    let transport: nodemailer.Transporter | null = null;
    for (let index = 0; index < (batch || []).length; index += 1) {
      const recipient = batch![index];
      if (recipient.contact_id) {
        const { data: contact } = await supabase.from('banner_contacts').select('unsubscribed').eq('id', recipient.contact_id).maybeSingle();
        if (!contact || contact.unsubscribed) {
          await supabase.from('banner_campaign_recipients').update({ status: 'unsubscribed' }).eq('id', recipient.id);
          continue;
        }
      }
      try {
        transport ||= createMailer();
        const unsubscribe = `${baseUrl}/api/banner-unsubscribe?email=${encodeURIComponent(recipient.email)}&cid=${encodeURIComponent(campaign.id)}`;
        const name = String(recipient.name || 'Friend');
        const headline = String(campaign.headline || '');
        const destination = String(campaign.destination_url || '');
        const imageUrl = typeof campaign.image_url === 'string' && campaign.image_url.startsWith('https://') && /\.webp(?:$|\?)/i.test(campaign.image_url) ? campaign.image_url : '';
        const image = imageUrl ? `<a href="${escapeHtml(destination)}"><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(headline)}" style="width:100%;max-width:600px;height:auto;border-radius:10px;display:block"/></a>` : '';
        const body = String(campaign.body_text || '').replace(/\{name\}/gi, name);
        const safeSenderName = String(campaign.sender_name || 'Cordillera School of Digital Arts').replace(/[\"\r\n]/g, '').trim() || 'Cordillera School of Digital Arts';
        const headlineBlock = headline.trim() ? `<h1 style="font-size:24px">${escapeHtml(headline)}</h1>` : '';
        const bodyBlock = body.trim() ? `<p>${escapeHtml(body).replace(/\n/g, '<br>')}</p>` : '';
        const html = `<div style="font:16px/1.6 Arial,sans-serif;color:#172033;max-width:600px;margin:auto">${image}<p>Hi ${escapeHtml(name)},</p>${headlineBlock}${bodyBlock}<p><a href="${escapeHtml(destination)}" style="display:inline-block;background:#133b70;color:#fff;padding:13px 22px;border-radius:6px;text-decoration:none;font-weight:bold">${escapeHtml(String(campaign.cta_label || 'Learn More'))}</a></p><hr style="border:0;border-top:1px solid #e2e8f0;margin-top:32px"><p style="font-size:12px;color:#64748b">CSDA announcements · <a href="${escapeHtml(unsubscribe)}">Unsubscribe</a></p></div>`;
        await transport.sendMail({ from: `"${safeSenderName}" <${String(campaign.sender_email || 'courseregistration.csda@gmail.com')}>`, to: recipient.email, subject: String(campaign.subject), text: `Hi ${name},\n\n${headline}\n\n${body}\n\n${campaign.cta_label || 'Learn More'}: ${destination}\n\nUnsubscribe: ${unsubscribe}`, html, headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
        const { error: markError } = await supabase.from('banner_campaign_recipients').update({ status: 'sent', sent_at: new Date().toISOString(), error_message: null }).eq('id', recipient.id).eq('status', 'queued');
        if (!markError) {
          processed += 1;
          campaign.sent_count = Number(campaign.sent_count || 0) + 1;
          remainingToday = Math.max(0, remainingToday - 1);
          await supabase.from('banner_campaigns').update({ sent_count: campaign.sent_count, last_batch_date: day }).eq('id', campaign.id);
        }
      } catch (error) {
        await supabase.from('banner_campaign_recipients').update({ status: 'failed', error_message: error instanceof Error ? error.message.slice(0, 500) : 'SMTP delivery failed' }).eq('id', recipient.id);
      }
      if (index < (batch || []).length - 1) await new Promise((resolve) => setTimeout(resolve, 350));
    }
    const { count } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'queued');
    queuedCount = count || 0;
    if (queuedCount === 0) await supabase.from('banner_campaigns').update({ status: 'completed', sent_count: campaign.sent_count, completed_at: new Date().toISOString() }).eq('id', campaign.id);
  }
  return { processed, remainingToday, queuedCount };
}
