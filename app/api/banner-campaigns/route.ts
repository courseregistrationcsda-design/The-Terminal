import { after, NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { processActiveBannerCampaigns, recoverStaleBannerPreparations, recoverStaleBannerRecipients } from './process/runner';
import { triggerContinuationIfNeeded } from './process/continuation';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isValidHttpUrl = (value: string) => { try { const parsed = new URL(value); return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname); } catch { return false; } };
const esc = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
function mailer(sender: string) {
  const user = process.env.SMTP_USER || process.env.GMAIL_USER; const pass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error('Gmail SMTP is not configured.');
  const port = Number(process.env.SMTP_PORT || 465);
  return { transport: nodemailer.createTransport({ host: (process.env.SMTP_HOST || 'smtp.gmail.com').replace(/^https?:\/\//i, ''), port, secure: process.env.SMTP_SECURE === 'true' || port === 465, auth: { user, pass } }), from: sender };
}
const unauthorized = () => NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
export const maxDuration = 60;
function dispatchCampaignAfterResponse(campaignId: string, origin: string) {
  after(async () => {
    try {
      const dispatch = await processActiveBannerCampaigns(campaignId, origin);
      triggerContinuationIfNeeded(dispatch, origin, campaignId);
    } catch { /* The persisted queue remains visible to the poller and recoverable by the server runner. */ }
  });
}
function prepareCampaignAfterResponse(campaignId: string, origin: string) {
  after(async () => {
    try {
      const { data: campaign, error: campaignError } = await supabase.from('banner_campaigns').select('*').eq('id', campaignId).maybeSingle();
      if (campaignError || !campaign || campaign.status !== 'preparing') return;
      const audienceIds = Array.isArray(campaign.audience_ids) ? campaign.audience_ids : [];
      const unique = new Map<string, { contact_id: string; name: string; email: string }>();
      for (let offset = 0; ; offset += 1000) {
        const { data: rows, error } = await supabase.from('banner_contacts').select('id,name,email').in('audience_id', audienceIds).eq('unsubscribed', false).order('id').range(offset, offset + 999);
        if (error) throw new Error('Could not read selected audiences.');
        for (const row of rows || []) {
          const email = String(row.email || '').trim().toLowerCase();
          if (!emailPattern.test(email)) continue;
          const previous = unique.get(email); const name = String(row.name || 'Friend').trim() || 'Friend';
          if (!previous || (previous.name === 'Friend' && name !== 'Friend')) unique.set(email, { contact_id: row.id, name, email });
        }
        if (!rows || rows.length < 1000) break;
      }
      if (!unique.size) throw new Error('Selected audiences contain no eligible contacts.');
      const { error: clearQueueError } = await supabase.from('banner_campaign_recipients').delete().eq('campaign_id', campaignId);
      if (clearQueueError) throw new Error('Could not clear the previous campaign queue.');
      const recipients = [...unique.values()].map((contact) => ({ campaign_id: campaignId, ...contact, status: 'queued' }));
      for (let offset = 0; offset < recipients.length; offset += 500) {
        const { error } = await supabase.from('banner_campaign_recipients').insert(recipients.slice(offset, offset + 500));
        if (error) throw new Error('Could not queue campaign recipients.');
      }
      const dailyCap = Math.min(Number(campaign.daily_cap) || 420, 450);
      const percent = Math.min(100, Math.max(1, Number(campaign.daily_percent) || 70));
      const dailyTarget = unique.size > dailyCap ? Math.min(dailyCap, Math.ceil(unique.size * percent / 100)) : unique.size;
      const { data: activated, error: activationError } = await supabase.from('banner_campaigns').update({ status: 'sending', preparation_error: null, total_recipients: unique.size, daily_cap: dailyCap, daily_percent: percent, daily_target: dailyTarget }).eq('id', campaignId).eq('status', 'preparing').select('id').maybeSingle();
      if (activationError || !activated) throw new Error('Could not activate the prepared campaign.');
      const dispatch = await processActiveBannerCampaigns(campaignId, origin);
      triggerContinuationIfNeeded(dispatch, origin, campaignId);
    } catch (error) {
      await supabase.from('banner_campaign_recipients').delete().eq('campaign_id', campaignId).eq('status', 'queued');
      await supabase.from('banner_campaigns').update({ status: 'failed', preparation_error: error instanceof Error ? error.message.slice(0, 500) : 'Campaign preparation failed.', completed_at: new Date().toISOString(), campaign_request_key: null }).eq('id', campaignId).eq('status', 'preparing');
    }
  });
}

const PREPARATION_INTERRUPTED = 'Campaign preparation was interrupted before sending started. You can safely delete or recreate it.';
function normalizeHotspotTarget(value: unknown) { const url = typeof value === 'string' ? value.trim() : ''; if (!url || /^https?:\/\//i.test(url) || /^[a-z][a-z0-9+.-]*:/i.test(url)) return url; return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#].*)?$/i.test(url) ? `https://${url}` : url; }
function isValidHotspotTarget(value: unknown) { if (typeof value !== 'string' || !/^https:\/\/.+/i.test(value)) return false; try { const parsed = new URL(value); return parsed.protocol === 'https:' && Boolean(parsed.hostname.includes('.')); } catch { return false; } }
function clampHotspot(spot: any) { const wPct = Math.max(5, Math.min(100, Number(spot?.wPct) || 5)); const hPct = Math.max(5, Math.min(100, Number(spot?.hPct) || 5)); return { ...spot, url: normalizeHotspotTarget(spot?.url), wPct, hPct, xPct: Math.max(0, Math.min(100 - wPct, Number(spot?.xPct) || 0)), yPct: Math.max(0, Math.min(100 - hPct, Number(spot?.yPct) || 0)) }; }
async function removeCampaignGridFiles(grid: unknown[]) { const prefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/banner-ads/`; const paths = grid.flatMap((entry: any) => { if (typeof entry?.src !== 'string' || !entry.src.startsWith(prefix)) return []; try { return [decodeURIComponent(new URL(entry.src).pathname.split('/banner-ads/').slice(1).join('/banner-ads/'))]; } catch { return []; } }); if (paths.length) await supabase.storage.from('banner-ads').remove(paths); }
export async function GET(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return unauthorized();
  try { await Promise.all([recoverStaleBannerPreparations(), recoverStaleBannerRecipients()]); } catch { return NextResponse.json({ error: 'Unable to recover interrupted Banner campaign work.' }, { status: 500 }); }
  const { data, error } = await supabase.from('banner_campaigns').select('*').order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: 'Unable to load campaigns.' }, { status: 500 });
  const campaignsWithCounts = await Promise.all((data || []).map(async (campaign) => {
    const [queuedResult, failedResult, failureResult, uncertainResult] = await Promise.all([
      supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'queued'),
      supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'failed'),
      supabase.from('banner_campaign_recipients').select('error_message').eq('campaign_id', campaign.id).eq('status', 'failed').not('error_message', 'is', null).limit(1),
      supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaign.id).eq('status', 'uncertain'),
    ]);
    if (queuedResult.error || failedResult.error || failureResult.error || uncertainResult.error) throw new Error('Unable to read campaign recipient counts.');
    return { ...campaign, queued_count: queuedResult.count || 0, failed_count: failedResult.count || 0, uncertain_count: uncertainResult.count || 0, error_reason: campaign.preparation_error || failureResult.data?.[0]?.error_message || null };
  }));
  const audienceIds = (request.nextUrl.searchParams.get('audience_ids') || '').split(',').filter(Boolean);
  let eligibleCount: number | undefined;
  if (audienceIds.length) {
    const eligibleEmails = new Set<string>();
    for (let offset = 0; ; offset += 1000) {
      const { data: contacts, error: contactError } = await supabase.from('banner_contacts').select('email').in('audience_id', audienceIds).eq('unsubscribed', false).order('id').range(offset, offset + 999);
      if (contactError) return NextResponse.json({ error: 'Unable to count eligible audience contacts.' }, { status: 500 });
      for (const contact of contacts || []) { const email=String(contact.email||'').trim().toLowerCase(); if(emailPattern.test(email))eligibleEmails.add(email); }
      if (!contacts || contacts.length < 1000) break;
    }
    eligibleCount = eligibleEmails.size;
  }
  return NextResponse.json({ campaigns: campaignsWithCounts, ...(eligibleCount === undefined ? {} : { eligibleCount }) });
}
export async function POST(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return unauthorized();
  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== 'object') return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  try { await Promise.all([recoverStaleBannerPreparations(), recoverStaleBannerRecipients()]); } catch { return NextResponse.json({ error: 'Unable to recover interrupted Banner campaign work.' }, { status: 500 }); }
  if (payload.image_url !== undefined && payload.image_url !== null && payload.image_url !== '') { if (typeof payload.image_url !== 'string') return NextResponse.json({ error: 'Banner artwork must be a valid .webp URL.' }, { status: 400 }); try { const artworkUrl = new URL(payload.image_url); if (!['http:', 'https:'].includes(artworkUrl.protocol) || !artworkUrl.pathname.toLowerCase().endsWith('.webp')) return NextResponse.json({ error: 'Banner artwork must be a valid .webp URL.' }, { status: 400 }); } catch { return NextResponse.json({ error: 'Banner artwork must be a valid .webp URL.' }, { status: 400 }); } }
  const sender = ['courseregistration.csda@gmail.com', 'horizonenrollments.csda@gmail.com'].includes(payload.sender_email) ? payload.sender_email : 'courseregistration.csda@gmail.com';
  if (typeof payload.test_email === 'string' && payload.test_email.trim()) {
    const to = payload.test_email.trim();
    if (!emailPattern.test(to)) return NextResponse.json({ error: 'Enter a valid test email.' }, { status: 400 });
    const subject = String(payload.subject || '').trim(); const headline = String(payload.headline || '').trim(); const body = String(payload.body_text || '').trim(); const url = String(payload.destination_url || '').trim();
    const testCtaLabel = typeof payload.cta_label === 'string' ? payload.cta_label.trim() : '';
    if (!subject || (url && !isValidHttpUrl(url))) return NextResponse.json({ error: 'A subject and a valid URL when a destination is supplied are required.' }, { status: 400 });
    const greeting = `Hi ${String(payload.preview_name || 'Friend').replace(/[<>]/g, '')},`;
    const imageHref = payload.image_link_mode === 'whole' && typeof payload.whole_image_url === 'string' && isValidHttpUrl(payload.whole_image_url.trim()) ? payload.whole_image_url.trim() : '';
    const previewImageUrl = typeof payload.image_url === 'string' && payload.image_url.startsWith('https://') && /\.webp(?:$|\?)/i.test(payload.image_url) ? payload.image_url : '';
    let inlinePreviewBuffer: Buffer | null = null;
    if (previewImageUrl) {
      try { const imageResponse=await fetch(previewImageUrl,{signal:AbortSignal.timeout(8000),headers:{accept:'image/webp'}}); if(imageResponse.ok){const bytes=Buffer.from(await imageResponse.arrayBuffer());if(bytes.length>=12&&bytes.length<=10*1024*1024&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')inlinePreviewBuffer=bytes} } catch { /* Use public HTTPS fallback. */ }
    }
    const previewImageSrc = inlinePreviewBuffer ? 'cid:csda-banner-artwork' : previewImageUrl;
    const image = previewImageUrl ? `<img src="${esc(previewImageSrc)}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;" alt="${esc(headline||'CSDA campaign poster')}"/>` : '';
    const linkedImage = previewImageUrl && /^https?:\/\//i.test(imageHref) ? `<a href="${esc(imageHref)}">${image}</a>` : image;
    const testCtaBlock = testCtaLabel && isValidHttpUrl(url) ? `<a href="${esc(url)}" style="display:inline-block;background:#133b70;color:white;padding:13px 22px;border-radius:6px;text-decoration:none">${esc(testCtaLabel)}</a>` : '';
    const previewFooter = 'Cordillera School of Digital Arts · Baguio City, Philippines · Reply "STOP" anytime to opt out.';
    const preheader = esc((body || headline || subject).replace(/\s+/g, ' ').slice(0, 180));
    const html = `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#f4f6f8"><tbody><tr><td align="center" style="padding:20px 10px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse;background:#fff;font:16px/1.6 Arial,sans-serif;color:#172033"><tbody><tr><td style="padding:24px">${linkedImage}<p>${esc(greeting)}</p>${headline ? `<h1 style="font-size:24px">${esc(headline)}</h1>` : ''}${body ? `<p>${esc(body).replace(/\n/g, '<br>')}</p>` : ''}${testCtaBlock}<p style="font-size:12px;color:#64748b">${esc(previewFooter)} Test preview · CSDA announcement emails</p></td></tr></tbody></table></td></tr></tbody></table>`;
    const plainText = [greeting, headline, body, testCtaBlock ? `${testCtaLabel}: ${url}` : '', previewFooter, url].filter(Boolean).join('\n\n');
    try { const smtp = mailer(sender); const safeSenderName = String(payload.sender_name || 'Cordillera School of Digital Arts').replace(/["\r\n]/g, '').trim() || 'Cordillera School of Digital Arts'; await smtp.transport.sendMail({ from: `"${safeSenderName}" <${sender}>`, to, subject: `[TEST PREVIEW] ${subject}`, text: plainText, html, ...(inlinePreviewBuffer ? { attachments: [{ filename: 'csda-poster.webp', content: inlinePreviewBuffer, contentType: 'image/webp', cid: 'csda-banner-artwork', contentDisposition: 'inline' as const }] } : {}) }); return NextResponse.json({ ok: true, mode: 'test' }); }
    catch { return NextResponse.json({ error: 'Could not send test email. Check Gmail SMTP configuration.' }, { status: 502 }); }
  }
  const subject = String(payload.subject || '').trim(); const title = String(payload.title || '').trim() || subject.slice(0, 60) || 'Email campaign'; const headline = String(payload.headline || '').trim(); const body_text = String(payload.body_text || '').trim(); const destination_url = String(payload.destination_url || '').trim(); const sender_name = String(payload.sender_name || '').replace(/[\r\n]/g, '').trim() || 'Cordillera School of Digital Arts'; const audience_ids = Array.isArray(payload.audience_ids) ? [...new Set(payload.audience_ids.filter((id: unknown) => typeof id === 'string'))] : []; const image_link_mode = ['none','whole','hotspots'].includes(payload.image_link_mode) ? payload.image_link_mode : 'none'; const requestedWholeImageUrl = typeof payload.whole_image_url === 'string' ? payload.whole_image_url.trim() : ''; const whole_image_url = /^https?:\/\//i.test(requestedWholeImageUrl) ? requestedWholeImageUrl : destination_url; const fallback_image_url = typeof payload.fallback_image_url === 'string' ? payload.fallback_image_url.trim() : ''; const hotspots = Array.isArray(payload.hotspots) ? payload.hotspots.slice(0,8).map(clampHotspot) : []; const image_grid = Array.isArray(payload.image_grid) ? payload.image_grid.slice(0,324) : []; const requestKey = typeof payload.campaign_request_key === 'string' && payload.campaign_request_key.length <= 120 ? payload.campaign_request_key : null;
  const rejectCampaign = async (message: string, status = 400) => { await removeCampaignGridFiles(image_grid); return NextResponse.json({ error: message }, { status }); };
  if (requestKey) { const { data: existing, error: existingError } = await supabase.from('banner_campaigns').select('*').eq('campaign_request_key', requestKey).maybeSingle(); if (existingError) return NextResponse.json({ error: 'Unable to check previous campaign submission.' }, { status: 500 }); if (existing) { if (existing.status === 'preparing') { const refs = new Set((Array.isArray(existing.image_grid) ? existing.image_grid : []).map((tile: any) => tile?.src)); await removeCampaignGridFiles(image_grid.filter((tile: any) => !refs.has(tile?.src))); return NextResponse.json({ error: 'Campaign preparation is still in progress. Retry after a short wait.' }, { status: 409 }); } const refs = new Set((Array.isArray(existing.image_grid) ? existing.image_grid : []).map((tile: any) => tile?.src)); await removeCampaignGridFiles(image_grid.filter((tile: any) => !refs.has(tile?.src))); return NextResponse.json({ campaign: existing, reused: true }, { status: 200 }); } }
  const hasValidHotspotTarget = image_link_mode === 'hotspots' && hotspots.some((spot: any) => isValidHotspotTarget(spot.url));
  const cta_label = typeof payload.cta_label === 'string' ? payload.cta_label.trim() : '';
  const destinationIsValid = !destination_url || isValidHttpUrl(destination_url);
  if (!subject || !destinationIsValid || audience_ids.length < 1) return rejectCampaign('A subject, a valid supplied destination URL, and at least one audience are required.');
  const campaignDestinationUrl = destination_url;
  if (image_link_mode === 'whole' && whole_image_url && !isValidHttpUrl(whole_image_url)) return rejectCampaign('Whole-image links require a valid http:// or https:// URL.');
  if (image_link_mode === 'hotspots' && (typeof payload.image_url !== 'string' || !payload.image_url.startsWith('https://') || !/\.webp(?:$|\?)/i.test(payload.image_url))) return rejectCampaign('Hotspot links require uploaded .webp artwork.');
  if (image_link_mode === 'hotspots' && (!hotspots.some((spot: any) => isValidHotspotTarget(spot.url)) || image_grid.length === 0 || image_grid.some((tile: any) => typeof tile.src !== 'string' || !tile.src.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/banner-ads/campaign-grids/`) || !/\.webp(?:$|\?)/i.test(tile.src) || typeof tile.linkUrl !== 'string' || (tile.linkUrl && !isValidHotspotTarget(tile.linkUrl))))) return rejectCampaign('At least one valid hotspot and its compiled WebP grid are required.');
  if (fallback_image_url && !/^https?:\/\//i.test(fallback_image_url)) return rejectCampaign('Fallback URL must begin with http:// or https://.');
  if (!['courseregistration.csda@gmail.com','horizonenrollments.csda@gmail.com'].includes(sender)) return rejectCampaign('Choose an approved Banner sender address.');
  const safeDailyCap = Math.min(Number(payload.daily_cap) || 420, 450);
  const percent = Math.min(100, Math.max(1, Number(payload.daily_percent) || 70));
  const { data: campaign, error: createError } = await supabase.from('banner_campaigns').insert({
    title, subject, headline, body_text, sender_name, image_link_mode, whole_image_url, fallback_image_url,
    hotspots, image_grid, cta_label: destination_url ? cta_label : '', destination_url: campaignDestinationUrl,
    image_url: typeof payload.image_url === 'string' && payload.image_url.trim() ? payload.image_url.trim() : null,
    sender_email: sender, audience_ids, campaign_request_key: requestKey, daily_cap: safeDailyCap,
    daily_percent: percent, daily_target: 0, total_recipients: 0, sent_count: 0, status: 'preparing',
  }).select('*').single();
  if (createError || !campaign) {
    if (requestKey) {
      const { data: previous } = await supabase.from('banner_campaigns').select('*').eq('campaign_request_key', requestKey).maybeSingle();
      if (previous) return NextResponse.json({ campaign: previous, reused: true }, { status: 200 });
    }
    await removeCampaignGridFiles(image_grid);
    return NextResponse.json({ error: 'Could not create campaign.' }, { status: 500 });
  }
  prepareCampaignAfterResponse(String(campaign.id), request.nextUrl.origin);
  return NextResponse.json({ campaign }, { status: 201 });
}
export async function PATCH(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return unauthorized();
  const payload = await request.json().catch(() => null);
  if (!payload?.id) return NextResponse.json({ error: 'Campaign id is required.' }, { status: 400 });

  // Existing pause/resume operation remains separate from editing.
  if (['paused', 'sending'].includes(payload.status) && payload.title === undefined) {
    const { data, error } = await supabase.from('banner_campaigns').update({ status: payload.status, completed_at: payload.status === 'sending' ? null : undefined }).eq('id', payload.id).select('*').single();
    if (error) return NextResponse.json({ error: 'Could not update campaign.' }, { status: 500 });
    if (data.status === 'sending') dispatchCampaignAfterResponse(String(data.id), request.nextUrl.origin)
    return NextResponse.json({ campaign: data });
  }

  if (payload.image_url !== undefined && payload.image_url !== null && payload.image_url !== '') { if (typeof payload.image_url !== 'string') return NextResponse.json({ error: 'Banner artwork must be a valid .webp URL.' }, { status: 400 }); try { const artworkUrl = new URL(payload.image_url); if (!['http:', 'https:'].includes(artworkUrl.protocol) || !artworkUrl.pathname.toLowerCase().endsWith('.webp')) return NextResponse.json({ error: 'Banner artwork must be a valid .webp URL.' }, { status: 400 }); } catch { return NextResponse.json({ error: 'Banner artwork must be a valid .webp URL.' }, { status: 400 }); } }

  const { data: existing, error: existingError } = await supabase.from('banner_campaigns').select('id,sent_count,status,image_grid,image_url').eq('id', payload.id).maybeSingle();
  if (existingError) return NextResponse.json({ error: 'Could not load campaign.' }, { status: 500 });
  if (!existing) return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 });
  const [sentResult, processingResult, uncertainResult] = await Promise.all([
    supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', payload.id).eq('status', 'sent'),
    supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', payload.id).eq('status', 'processing'),
    supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', payload.id).eq('status', 'uncertain'),
  ]);
  if (sentResult.error || processingResult.error || uncertainResult.error) return NextResponse.json({ error: 'Could not verify campaign send history.' }, { status: 500 });
  if (Number(existing.sent_count || 0) > 0 || (sentResult.count || 0) > 0) return NextResponse.json({ error: 'Campaigns with sent recipients are immutable; duplicate as new instead.' }, { status: 400 });
  if ((processingResult.count || 0) > 0 || (uncertainResult.count || 0) > 0) return NextResponse.json({ error: 'Campaigns with processing or uncertain deliveries cannot be edited; verify delivery history first.' }, { status: 409 });
  if (!['draft', 'paused'].includes(existing.status)) return NextResponse.json({ error: 'Only draft or unstarted paused campaigns can be edited.' }, { status: 400 });

  const subject = String(payload.subject || '').trim();
  const title = String(payload.title || '').trim() || subject.slice(0, 60) || 'Email campaign';
  const sender = ['courseregistration.csda@gmail.com', 'horizonenrollments.csda@gmail.com'].includes(payload.sender_email) ? payload.sender_email : 'courseregistration.csda@gmail.com';
  const sender_name = String(payload.sender_name || 'Cordillera School of Digital Arts').replace(/[\r\n]/g, '').trim() || 'Cordillera School of Digital Arts';
  const destination_url = String(payload.destination_url || '').trim();
  const audience_ids = Array.isArray(payload.audience_ids) ? [...new Set(payload.audience_ids.filter((id: unknown) => typeof id === 'string'))] : [];
  const image_link_mode = ['none','whole','hotspots'].includes(payload.image_link_mode) ? payload.image_link_mode : 'none';
  const requestedWholeImageUrl = typeof payload.whole_image_url === 'string' ? payload.whole_image_url.trim() : ''; const whole_image_url = /^https?:\/\//i.test(requestedWholeImageUrl) ? requestedWholeImageUrl : destination_url;
  const fallback_image_url = typeof payload.fallback_image_url === 'string' ? payload.fallback_image_url.trim() : '';
  const hotspots = Array.isArray(payload.hotspots) ? payload.hotspots.slice(0, 8).map(clampHotspot) : [];
  const image_grid = Array.isArray(payload.image_grid) ? payload.image_grid.slice(0, 324) : [];
  const launchNow = payload.launch_now === true;
  const hasValidHotspotTarget = image_link_mode === 'hotspots' && hotspots.some((spot: any) => isValidHotspotTarget(spot.url));
  const cta_label = typeof payload.cta_label === 'string' ? payload.cta_label.trim() : '';
  const destinationIsValid = !destination_url || isValidHttpUrl(destination_url);
  if (!destinationIsValid || (launchNow && (!subject || !audience_ids.length))) return NextResponse.json({ error: 'A supplied destination URL must be valid; launching also requires a subject and at least one audience.' }, { status: 400 });
  const campaignDestinationUrl = destination_url;
  if (launchNow && image_link_mode === 'hotspots' && (!hotspots.some((spot: any) => isValidHotspotTarget(spot.url)) || !image_grid.length || image_grid.some((tile: any) => typeof tile.linkUrl !== 'string' || (tile.linkUrl && !isValidHotspotTarget(tile.linkUrl))))) return NextResponse.json({ error: 'Add at least one hotspot with a valid target URL and compiled image grid.' }, { status: 400 });
  if (launchNow && fallback_image_url && !/^https?:\/\//i.test(fallback_image_url)) return NextResponse.json({ error: 'Fallback URL must be valid.' }, { status: 400 });

  const safeDailyCap = Math.min(Number(payload.daily_cap) || 420, 450);
  const dailyPercent = Math.min(100, Math.max(1, Number(payload.daily_percent) || 70));
  const fields = { title, subject, headline: String(payload.headline || '').trim(), body_text: String(payload.body_text || '').trim(), cta_label: destination_url ? cta_label : launchNow ? '' : cta_label, destination_url: campaignDestinationUrl, image_url: payload.clear_image === true ? null : (typeof payload.image_url === 'string' && payload.image_url.trim() ? payload.image_url.trim() : existing.image_url || null), sender_name, sender_email: sender, audience_ids, image_link_mode, whole_image_url, fallback_image_url, hotspots, image_grid, daily_cap: safeDailyCap, daily_percent: dailyPercent, daily_target: 0, sent_count: 0, total_recipients: 0 };
  const { data: saved, error: saveError } = await supabase.from('banner_campaigns').update({ ...fields, image_grid, status: launchNow ? 'preparing' : 'draft', completed_at: null }).eq('id', payload.id).in('status', ['draft', 'paused']).select('*').maybeSingle();
  if (saveError) return NextResponse.json({ error: 'Could not save campaign changes.' }, { status: 500 });
  if (!saved) return NextResponse.json({ error: 'Campaign changed state and is no longer editable.' }, { status: 409 });
  const oldGrid = Array.isArray(existing.image_grid) ? existing.image_grid : [];
  if (launchNow) {
    if (JSON.stringify(oldGrid) !== JSON.stringify(image_grid)) await removeCampaignGridFiles(oldGrid);
    prepareCampaignAfterResponse(String(payload.id), request.nextUrl.origin);
    return NextResponse.json({ campaign: saved });
  }
  const { error: deleteRecipientsError } = await supabase.from('banner_campaign_recipients').delete().eq('campaign_id', payload.id);
  if (deleteRecipientsError) return NextResponse.json({ error: 'Draft saved, but old queued recipients could not be cleared.' }, { status: 500 });
  if (JSON.stringify(oldGrid) !== JSON.stringify(image_grid)) await removeCampaignGridFiles(oldGrid);
  return NextResponse.json({ campaign: saved });
}

export async function DELETE(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return unauthorized();
  const id = request.nextUrl.searchParams.get('id')?.trim();
  if (!id) return NextResponse.json({ error: 'Campaign id is required.' }, { status: 400 });
  const { data: campaign, error: readError } = await supabase.from('banner_campaigns').select('status,image_grid,worker_lock_token,worker_lock_expires_at').eq('id', id).maybeSingle();
  if (readError) return NextResponse.json({ error: 'Could not load campaign for deletion.' }, { status: 500 });
  if (!campaign) return NextResponse.json({ error: 'Campaign not found.' }, { status: 404 });
  if (campaign.status === 'sending' || campaign.status === 'preparing') return NextResponse.json({ error: 'Pause this campaign before deleting so in-flight sends stop cleanly.' }, { status: 409 });
  if (campaign.worker_lock_token && (!campaign.worker_lock_expires_at || new Date(campaign.worker_lock_expires_at).getTime() > Date.now())) return NextResponse.json({ error: 'Campaign worker is still active. Wait for it to stop before deleting.' }, { status: 409 });
  const { count: processingCount, error: processingError } = await supabase.from('banner_campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', id).eq('status', 'processing');
  if (processingError) return NextResponse.json({ error: 'Could not verify in-flight recipient sends.' }, { status: 500 });
  if ((processingCount || 0) > 0) return NextResponse.json({ error: 'Campaign has in-flight recipients. Wait for them to resolve before deleting.' }, { status: 409 });
  const { data: deleted, error } = await supabase.from('banner_campaigns').delete().eq('id', id).in('status', ['paused','draft','completed','failed','abandoned']).select('id').maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not delete campaign.' }, { status: 500 });
  if (!deleted) return NextResponse.json({ error: 'Campaign became active before deletion. Pause it and wait for the worker to stop.' }, { status: 409 });
  await removeCampaignGridFiles(Array.isArray(campaign.image_grid) ? campaign.image_grid : []);
  return NextResponse.json({ ok: true, deletedId: id });
}
