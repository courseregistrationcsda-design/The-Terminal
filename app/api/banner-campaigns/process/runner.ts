import nodemailer from 'nodemailer';
import { supabase } from '@/lib/supabase';

import { safeDateFormat } from '@/lib/safeDateFormat';
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const manilaDate = () => safeDateFormat(new Date(), { timeZone: 'Asia/Manila' }, 'en-CA', '');
const PREPARATION_INTERRUPTED = 'Campaign preparation was interrupted before sending started. You can safely delete or recreate it.';
const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
async function markRecipientSentWithRetry(client: typeof supabase, recipientId: string, sentAtIso: string) {
  const retryDelays = [150, 400];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await sleep(retryDelays[attempt - 1]);
    const { data, error } = await client.from('banner_campaign_recipients').update({ status: 'sent', sent_at: sentAtIso, error_message: null }).eq('id', recipientId).eq('status', 'processing').select('id').maybeSingle();
    if (!error && data) return true;
    if (!error && !data) {
      const { data: current, error: readError } = await client.from('banner_campaign_recipients').select('status').eq('id', recipientId).maybeSingle();
      if (!readError && current?.status === 'sent') return true;
    }
  }
  return false;
}
async function reconcileCampaignSentCount(campaignId: string) {
  const { count, error: countError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaignId).eq('status', 'sent');
  if (countError) throw new Error('Unable to reconcile campaign sent count.');
  const { error: updateError } = await supabase.from('banner_campaigns').update({ sent_count: count || 0 }).eq('id', campaignId);
  if (updateError) throw new Error('Unable to save reconciled campaign sent count.');
  return count || 0;
}
export async function recoverStaleBannerPreparations() { const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString(); const { error } = await supabase.from('banner_campaigns').update({ status: 'failed', preparation_error: PREPARATION_INTERRUPTED, completed_at: new Date().toISOString(), campaign_request_key: null }).eq('status', 'preparing').lt('created_at', cutoff); if (error) throw new Error('Unable to recover interrupted Banner campaign preparation.'); }
export async function recoverStaleBannerRecipients() { const cutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString(); const message = 'Send interrupted before provider confirmation — check Gmail Sent folder before retrying.'; const [stale, unstamped] = await Promise.all([supabase.from('banner_campaign_recipients').update({ status: 'uncertain', error_message: message }).eq('status', 'processing').lt('processing_started_at', cutoff), supabase.from('banner_campaign_recipients').update({ status: 'uncertain', error_message: message }).eq('status', 'processing').is('processing_started_at', null)]); if (stale.error || unstamped.error) throw new Error('Unable to mark interrupted recipients uncertain.'); }
function plainText(value: string) { return value.replace(/\r/g, '').replace(/[\t ]+\n/g, '\n').trim(); }
const csdaFooter = 'Cordillera School of Digital Arts · Baguio City, Philippines · Use the unsubscribe link below to opt out of campaign emails.';
function parseImageDataUri(value: unknown): { mimeType: string; buffer: Buffer } | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/]*={0,2})$/i);
  if (!match) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 250 * 1024 || buffer.toString('base64').replace(/=+$/, '') !== match[2].replace(/=+$/, '')) return null;
  return { mimeType: match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase(), buffer };
}

function createMailer() {
  const user = process.env.SMTP_USER || process.env.GMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error('Gmail SMTP is not configured.');
  const port = Number(process.env.SMTP_PORT || 465);
  return nodemailer.createTransport({ host: (process.env.SMTP_HOST || 'smtp.gmail.com').replace(/^https?:\/\//i, ''), port, secure: process.env.SMTP_SECURE === 'true' || port === 465, auth: { user, pass } });
}

export async function processActiveBannerCampaigns(targetCampaignId?: string, origin?: string) {
  await recoverStaleBannerPreparations();
  await recoverStaleBannerRecipients();
  const day = manilaDate();
  let processed = 0;
  let remainingToday = 0;
  let queuedCount = 0;
  let hasMoreToday = false;
  let busy = false;
  const query = supabase.from('banner_campaigns').select('*').eq('status', 'sending').order('created_at', { ascending: true });
  const { data: campaigns, error } = targetCampaignId ? await query.eq('id', targetCampaignId) : await query;
  if (error) throw new Error('Unable to load sending campaigns.');
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || (origin?.startsWith('https://') ? origin : 'https://theterminal-lake.vercel.app');
  const runnerDeadline = Date.now() + 45_000;

  for (const campaign of campaigns || []) {
    if (Date.now() >= runnerDeadline) break;
    const workerToken = crypto.randomUUID();
    const { data: locked, error: lockError } = await supabase.rpc('try_lock_banner_campaign', { p_campaign_id: campaign.id, p_token: workerToken });
    if (lockError) throw new Error('Unable to acquire campaign dispatch lock.');
    if (!locked) { busy = true; continue; }
    const pendingSentReconciliations: Array<{ recipientId: string; sentAt: string }> = [];
    const flushPendingSentReconciliations = async () => {
      for (const pending of [...pendingSentReconciliations]) {
        await sleep(900);
        if (await markRecipientSentWithRetry(supabase, pending.recipientId, pending.sentAt)) {
          pendingSentReconciliations.splice(pendingSentReconciliations.indexOf(pending), 1);
        }
      }
    };
    try {
    const start = new Date(`${day}T00:00:00+08:00`).toISOString();
    const nextDay = new Date(new Date(start).getTime() + 86400000).toISOString();
    const { count: sentToday, error: sentTodayError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'sent').gte('sent_at', start).lt('sent_at', nextDay);
    const { count: uncertainToday, error: uncertainTodayError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'uncertain').gte('processing_started_at', start).lt('processing_started_at', nextDay);
    if (sentTodayError || uncertainTodayError) throw new Error('Unable to check campaign daily send quota.');
    remainingToday = Math.max(0, Number(campaign.daily_target || 0) - (sentToday || 0) - (uncertainToday || 0));
    const { count: queuedBefore, error: queuedBeforeError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'queued');
    if (queuedBeforeError) throw new Error('Unable to check queued campaign recipients.');
    queuedCount = queuedBefore || 0;
    let transport: nodemailer.Transporter | null = null;
    const campaignArtworkData = parseImageDataUri(campaign.image_url);
    const campaignArtworkUrl = typeof campaign.image_url === 'string' && (campaign.image_url.startsWith('https://') || Boolean(campaignArtworkData)) ? campaign.image_url : '';
    const campaignArtworkBuffer = campaignArtworkData?.buffer || null;
    const baseImageCid = campaignArtworkBuffer ? 'cid:csda-ad-banner' : campaignArtworkUrl;
    const imageGridForAttachments = Array.isArray(campaign.image_grid) ? campaign.image_grid as Array<{row:number;col:number;src:string}> : [];
    const campaignImageAttachments = [
      ...(campaignArtworkData ? [{ filename: 'csda-ad-banner.jpg', content: campaignArtworkData.buffer, contentType: 'image/jpeg', cid: 'csda-ad-banner', contentDisposition: 'inline' as const }] : []),
      ...imageGridForAttachments.flatMap((tile) => { const parsed=parseImageDataUri(tile.src); return parsed ? [{ filename: `csda-ad-tile-${tile.row}-${tile.col}.${parsed.mimeType === 'image/png' ? 'png' : parsed.mimeType === 'image/webp' ? 'webp' : 'jpg'}`, content: parsed.buffer, contentType: parsed.mimeType, cid: `csda-ad-tile-${tile.row}-${tile.col}`, contentDisposition: 'inline' as const }] : []; }),
    ];
    let hasMoreQueued = queuedCount > 0;
    while (hasMoreQueued && remainingToday > 0 && Date.now() < runnerDeadline) {
      const queuedAtBatchStart = queuedCount;
      const { data: batch, error: batchError } = await supabase.from('banner_campaign_recipients').select('id,contact_id,name,email').eq('campaign_id', campaign.id).eq('status', 'queued').order('id').limit(Math.min(remainingToday, 20));
      if (batchError) throw new Error('Unable to load queued campaign recipients.');
      if (!batch?.length) break;
      for (let index = 0; index < batch.length; index += 1) {
      const recipient = batch![index];
      const { data: campaignState, error: stateError } = await supabase.from('banner_campaigns').select('status,worker_lock_token').eq('id', campaign.id).maybeSingle();
      if (stateError) throw new Error('Unable to verify campaign state before send.');
      if (!campaignState || campaignState.status !== 'sending' || campaignState.worker_lock_token !== workerToken) break;
      if (recipient.contact_id) {
        const { data: contact, error: contactError } = await supabase.from('banner_contacts').select('unsubscribed').eq('id', recipient.contact_id).maybeSingle();
        if (contactError) throw new Error('Unable to verify recipient subscription status.');
        if (!contact || contact.unsubscribed) {
          await supabase.from('banner_campaign_recipients').update({ status: 'unsubscribed' }).eq('id', recipient.id).eq('status', 'queued');
          continue;
        }
      }
      try {
        transport ||= createMailer();
        const unsubscribe = `${baseUrl}/api/banner-unsubscribe?email=${encodeURIComponent(recipient.email)}&cid=${encodeURIComponent(campaign.id)}`;
        const name = String(recipient.name || 'Friend');
        const headline = String(campaign.headline || '');
        const destination = String(campaign.destination_url || '');
        const imageUrl = campaignArtworkUrl;
        const imageMode = String(campaign.image_link_mode || 'none');
        const wholeImageUrl = String(campaign.whole_image_url || destination);
        const imageGrid = Array.isArray(campaign.image_grid) ? (campaign.image_grid as Array<{row:number;col:number;width:number;src:string;linkUrl:string;alt?:string}>).filter((tile)=>Number.isInteger(tile.row)&&tile.row>=0&&Number.isInteger(tile.col)&&tile.col>=0&&Number.isInteger(tile.width)&&tile.width>=1&&tile.width<=600&&typeof tile.src==='string'&&(tile.src.startsWith('https://')||Boolean(parseImageDataUri(tile.src)))&&typeof tile.linkUrl==='string'&&(!tile.linkUrl||/^https?:\/\//i.test(tile.linkUrl))).map((tile)=>({...tile,alt:String(tile.alt||'Promotional artwork').slice(0,200)})) : [];
        const hotspotTable = imageGrid.length ? `<table cellpadding="0" cellspacing="0" border="0" width="600" style="border-collapse:collapse;width:100%;max-width:600px"><tbody>${Array.from(new Set(imageGrid.map((tile)=>tile.row))).sort((a,b)=>a-b).map((row)=>`<tr>${imageGrid.filter((tile)=>tile.row===row).sort((a,b)=>a.col-b.col).map((tile)=>{const safeWidth=Math.max(1,Math.min(600,Math.floor(Number(tile.width))));const tileCid=tile.src.startsWith('data:image/')?`cid:csda-ad-tile-${tile.row}-${tile.col}`:tile.src;return `<td width="${safeWidth}" style="padding:0;width:${safeWidth}px;line-height:0;font-size:0;border:0">${tile.linkUrl?`<a href="${escapeHtml(tile.linkUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(tile.alt||'Artwork hotspot')}">`:''}<img src="${escapeHtml(tileCid)}" alt="${escapeHtml(tile.alt||headline||'Promotional artwork')}" width="${safeWidth}" style="display:block;width:${safeWidth}px;max-width:100%;height:auto;border:0;line-height:0;font-size:0"/>${tile.linkUrl?'</a>':''}</td>`}).join('')}</tr>`).join('')}</tbody></table>` : '';
        const imageSrc = baseImageCid;
        const posterImage = imageUrl ? `<img src="${escapeHtml(imageSrc)}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;" alt="${escapeHtml(headline||'CSDA campaign poster')}"/>` : '';
        const image = imageUrl ? imageMode==='hotspots'&&hotspotTable ? hotspotTable : imageMode==='whole'&&/^https?:\/\//i.test(wholeImageUrl) ? `<a href="${escapeHtml(wholeImageUrl)}" target="_blank" rel="noopener noreferrer">${posterImage}</a>` : posterImage : '';
        const body = String(campaign.body_text || '').replace(/\{name\}/gi, name);
        const ctaLabel = typeof campaign.cta_label === 'string' ? campaign.cta_label.trim() : '';
        const includeCta = Boolean(ctaLabel && destination.trim());
        const ctaBlock = includeCta ? `<p><a href="${escapeHtml(destination)}" style="display:inline-block;background:#133b70;color:#fff;padding:13px 22px;border-radius:6px;text-decoration:none;font-weight:bold">${escapeHtml(ctaLabel)}</a></p>` : '';
        const safeSenderName = String(campaign.sender_name || 'Cordillera School of Digital Arts').replace(/[\"\r\n]/g, '').trim() || 'Cordillera School of Digital Arts';
        const headlineBlock = headline.trim() ? `<h1 style="font-size:24px">${escapeHtml(headline)}</h1>` : '';
        const bodyBlock = body.trim() ? `<p>${escapeHtml(body).replace(/\n/g, '<br>')}</p>` : '';
        const preheader = plainText(String(body || headline || campaign.subject || '').replace(/\{name\}/gi, name)).slice(0, 180);
        const html = `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#f4f6f8"><tbody><tr><td align="center" style="padding:20px 10px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse;background:#ffffff;font:16px/1.6 Arial,sans-serif;color:#172033"><tbody><tr><td style="padding:24px">${image}<p>Hi ${escapeHtml(name)},</p>${headlineBlock}${bodyBlock}${ctaBlock}<hr style="border:0;border-top:1px solid #e2e8f0;margin-top:32px"><p style="font-size:12px;color:#64748b">${escapeHtml(csdaFooter)} <a href="${escapeHtml(unsubscribe)}" style="color:#64748b">Unsubscribe</a></p></td></tr></tbody></table></td></tr></tbody></table>`;
        const text = [`Hi ${name},`, headline, body, includeCta ? `${ctaLabel}: ${destination}` : '', csdaFooter, `Unsubscribe: ${unsubscribe}`].filter(Boolean).join('\n\n');
        const { data: finalCampaignState, error: finalStateError } = await supabase.from('banner_campaigns').select('status').eq('id', campaign.id).maybeSingle();
        if (finalStateError) throw new Error('Unable to verify campaign status before send.');
        if (!finalCampaignState || finalCampaignState.status !== 'sending') break;
        const { data: claimed, error: claimError } = await supabase.from('banner_campaign_recipients').update({ status: 'processing', processing_started_at: new Date().toISOString(), error_message: null }).eq('id', recipient.id).eq('status', 'queued').select('id').maybeSingle();
        if (claimError) throw new Error('Unable to claim queued recipient.');
        if (!claimed) continue;
        const { data: sendState, error: sendStateError } = await supabase.from('banner_campaigns').select('status').eq('id', campaign.id).maybeSingle();
        if (sendStateError) { await supabase.from('banner_campaign_recipients').update({ status: 'queued', processing_started_at: null }).eq('id', recipient.id).eq('status', 'processing'); throw new Error('Unable to verify campaign status before sending.'); }
        if (!sendState || sendState.status !== 'sending') { await supabase.from('banner_campaign_recipients').update({ status: 'queued', processing_started_at: null }).eq('id', recipient.id).eq('status', 'processing'); break; }
        try {
          await transport.sendMail({ from: `"${safeSenderName}" <${String(campaign.sender_email || 'courseregistration.csda@gmail.com')}>`, to: recipient.email, subject: String(campaign.subject), text, html, ...(campaignImageAttachments.length ? { attachments: campaignImageAttachments } : {}), headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
        } catch (sendError) {
          await supabase.from('banner_campaign_recipients').update({ status: 'uncertain', error_message: 'Send interrupted before provider confirmation — check Gmail Sent folder before retrying.' }).eq('id', recipient.id).eq('status', 'processing');
          continue;
        }
        remainingToday = Math.max(0, remainingToday - 1);
        const sentAt = new Date().toISOString();
        if (!(await markRecipientSentWithRetry(supabase, recipient.id, sentAt))) pendingSentReconciliations.push({ recipientId: recipient.id, sentAt });
        processed += 1;
        const { error: progressError } = await supabase.from('banner_campaigns').update({ last_batch_date: day }).eq('id', campaign.id);
        if (progressError) throw new Error('Email was sent but campaign progress date could not be saved.');
      } catch (error) {
        await supabase.from('banner_campaign_recipients').update({ status: 'failed', error_message: error instanceof Error ? error.message.slice(0, 500) : 'SMTP delivery failed' }).eq('id', recipient.id).eq('status','processing');
      }
        if (index < batch.length - 1) await new Promise((resolve) => setTimeout(resolve, 350));
      }
      const { count: remainingQueued, error: remainingQueuedError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'queued');
      if (remainingQueuedError) throw new Error('Unable to verify remaining campaign queue.');
      queuedCount = remainingQueued || 0;
      hasMoreQueued = queuedCount > 0 && queuedCount < queuedAtBatchStart;
    }
    await flushPendingSentReconciliations();
    const { count, error: queuedError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'queued');
    if (queuedError) throw new Error('Unable to verify remaining campaign queue.');
    queuedCount = count || 0;
    hasMoreToday ||= remainingToday > 0 && queuedCount > 0;
    const { count: processingCount, error: processingError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'processing');
    if (processingError) throw new Error('Unable to verify in-flight campaign recipients.');
    if (queuedCount === 0 && (processingCount || 0) === 0) {
      const { count: finalSentCount, error: finalSentError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'sent');
      if (finalSentError) throw new Error('Unable to reconcile final campaign send count.');
      const { count: failedCount, error: failedError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'failed');
      const { count: uncertainCount, error: uncertainError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'uncertain');
      if (failedError || uncertainError) throw new Error('Unable to verify campaign failure or uncertain delivery state.');
      const finalStatus = (failedCount || 0) + (uncertainCount || 0) > 0 ? 'failed' : 'completed';
      const { error: finalizeError } = await supabase.from('banner_campaigns').update({ status: finalStatus, sent_count: finalSentCount || 0, completed_at: new Date().toISOString() }).eq('id', campaign.id).eq('status', 'sending');
      if (finalizeError) throw new Error('Unable to finalize campaign status.');
    }
    } finally {
      try {
        await flushPendingSentReconciliations();
        await reconcileCampaignSentCount(campaign.id);
      } finally {
        await supabase.rpc('release_banner_campaign_lock', { p_campaign_id: campaign.id, p_token: workerToken });
      }
    }
  }
  return { processed, remainingToday, queuedCount, hasMoreToday: hasMoreToday || (remainingToday > 0 && queuedCount > 0), busy: busy && processed === 0 };
}
