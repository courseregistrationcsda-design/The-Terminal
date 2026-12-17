import { NextRequest, NextResponse } from 'next/server';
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
    const testCtaLabel = typeof payload.cta_label === 'string' ? payload.cta_label.trim() : 'Learn More';
    if (!subject || (url ? !isValidHttpUrl(url) : Boolean(testCtaLabel))) return NextResponse.json({ error: 'A subject and a valid destination URL when CTA text is provided are required.' }, { status: 400 });
    const greeting = `Hi ${String(payload.preview_name || 'Friend').replace(/[<>]/g, '')},`;
    const imageHref = payload.image_link_mode === 'whole' && typeof payload.whole_image_url === 'string' && isValidHttpUrl(payload.whole_image_url.trim()) ? payload.whole_image_url.trim() : '';
    const previewImageUrl = typeof payload.image_url === 'string' && payload.image_url.startsWith('https://') ? payload.image_url : '';
    const image = previewImageUrl ? `<img src="${esc(previewImageUrl)}" alt="${esc(headline)}" style="width:100%;max-width:600px;height:auto;border-radius:10px;display:block"/>` : '';
    const linkedImage = previewImageUrl && /^https?:\/\//i.test(imageHref) ? `<a href="${esc(imageHref)}">${image}</a>` : image;
    const testCtaBlock = testCtaLabel && isValidHttpUrl(url) ? `<a href="${esc(url)}" style="display:inline-block;background:#133b70;color:white;padding:13px 22px;border-radius:6px;text-decoration:none">${esc(testCtaLabel)}</a>` : '';
    const html = `<div style="font:16px/1.6 Arial,sans-serif;color:#172033;max-width:600px;margin:auto">${linkedImage}<p>${esc(greeting)}</p>${headline ? `<h1>${esc(headline)}</h1>` : ''}${body ? `<p>${esc(body).replace(/\n/g, '<br>')}</p>` : ''}${testCtaBlock}<p style="font-size:12px;color:#64748b">Test preview · CSDA announcement emails</p></div>`;
    try { const smtp = mailer(sender); const safeSenderName = String(payload.sender_name || 'Cordillera School of Digital Arts').replace(/["\r\n]/g, '').trim() || 'Cordillera School of Digital Arts'; await smtp.transport.sendMail({ from: `"${safeSenderName}" <${sender}>`, to, subject: `[TEST PREVIEW] ${subject}`, text: `${greeting}\n\n${headline}\n\n${body}\n\n${url}`, html }); return NextResponse.json({ ok: true, mode: 'test' }); }
    catch { return NextResponse.json({ error: 'Could not send test email. Check Gmail SMTP configuration.' }, { status: 502 }); }
  }
  const subject = String(payload.subject || '').trim(); const title = String(payload.title || '').trim() || subject.slice(0, 60) || 'Email campaign'; const headline = String(payload.headline || '').trim(); const body_text = String(payload.body_text || '').trim(); const destination_url = String(payload.destination_url || '').trim(); const sender_name = String(payload.sender_name || '').replace(/[\r\n]/g, '').trim() || 'Cordillera School of Digital Arts'; const audience_ids = Array.isArray(payload.audience_ids) ? [...new Set(payload.audience_ids.filter((id: unknown) => typeof id === 'string'))] : []; const image_link_mode = ['none','whole','hotspots'].includes(payload.image_link_mode) ? payload.image_link_mode : 'none'; const requestedWholeImageUrl = typeof payload.whole_image_url === 'string' ? payload.whole_image_url.trim() : ''; const whole_image_url = /^https?:\/\//i.test(requestedWholeImageUrl) ? requestedWholeImageUrl : destination_url; const fallback_image_url = typeof payload.fallback_image_url === 'string' ? payload.fallback_image_url.trim() : ''; const hotspots = Array.isArray(payload.hotspots) ? payload.hotspots.slice(0,8).map(clampHotspot) : []; const image_grid = Array.isArray(payload.image_grid) ? payload.image_grid.slice(0,324) : []; const requestKey = typeof payload.campaign_request_key === 'string' && payload.campaign_request_key.length <= 120 ? payload.campaign_request_key : null;
  const rejectCampaign = async (message: string, status = 400) => { await removeCampaignGridFiles(image_grid); return NextResponse.json({ error: message }, { status }); };
  if (requestKey) { const { data: existing, error: existingError } = await supabase.from('banner_campaigns').select('*').eq('campaign_request_key', requestKey).maybeSingle(); if (existingError) return NextResponse.json({ error: 'Unable to check previous campaign submission.' }, { status: 500 }); if (existing) { if (existing.status === 'preparing') { const refs = new Set((Array.isArray(existing.image_grid) ? existing.image_grid : []).map((tile: any) => tile?.src)); await removeCampaignGridFiles(image_grid.filter((tile: any) => !refs.has(tile?.src))); return NextResponse.json({ error: 'Campaign preparation is still in progress. Retry after a short wait.' }, { status: 409 }); } const refs = new Set((Array.isArray(existing.image_grid) ? existing.image_grid : []).map((tile: any) => tile?.src)); await removeCampaignGridFiles(image_grid.filter((tile: any) => !refs.has(tile?.src))); return NextResponse.json({ campaign: existing, reused: true }, { status: 200 }); } }
  const hasValidHotspotTarget = image_link_mode === 'hotspots' && hotspots.some((spot: any) => isValidHotspotTarget(spot.url));
  const cta_label = typeof payload.cta_label === 'string' ? payload.cta_label.trim() : 'Learn More';
  const destinationIsValid = isValidHttpUrl(destination_url);
  const destinationCanBeBlank = !destination_url && !cta_label;
  if (!subject || (!destinationIsValid && !destinationCanBeBlank) || audience_ids.length < 1) return rejectCampaign('A subject, a valid destination URL when CTA text is provided, and at least one audience are required.');
  const campaignDestinationUrl = destination_url || (cta_label && hasValidHotspotTarget ? hotspots.find((spot: any) => isValidHotspotTarget(spot.url))?.url || '' : '');
  if (image_link_mode === 'whole' && whole_image_url && !isValidHttpUrl(whole_image_url)) return rejectCampaign('Whole-image links require a valid http:// or https:// URL.');
  if (image_link_mode === 'hotspots' && (typeof payload.image_url !== 'string' || !payload.image_url.startsWith('https://') || !/\.webp(?:$|\?)/i.test(payload.image_url))) return rejectCampaign('Hotspot links require uploaded .webp artwork.');
  if (image_link_mode === 'hotspots' && (!hotspots.some((spot: any) => isValidHotspotTarget(spot.url)) || image_grid.length === 0 || image_grid.some((tile: any) => typeof tile.src !== 'string' || !tile.src.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/banner-ads/campaign-grids/`) || !/\.webp(?:$|\?)/i.test(tile.src) || typeof tile.linkUrl !== 'string' || (tile.linkUrl && !isValidHotspotTarget(tile.linkUrl))))) return rejectCampaign('At least one valid hotspot and its compiled WebP grid are required.');
  if (fallback_image_url && !/^https?:\/\//i.test(fallback_image_url)) return rejectCampaign('Fallback URL must begin with http:// or https://.');
  if (!['courseregistration.csda@gmail.com','horizonenrollments.csda@gmail.com'].includes(sender)) return rejectCampaign('Choose an approved Banner sender address.');
  const unique = new Map<string, { contact_id: string; name: string; email: string }>();
  for (let offset = 0; ; offset += 1000) {
    const { data: rows, error: contactsError } = await supabase.from('banner_contacts').select('id,name,email').in('audience_id', audience_ids).eq('unsubscribed', false).order('id').range(offset, offset + 999);
    if (contactsError) { await removeCampaignGridFiles(image_grid); return NextResponse.json({ error: 'Could not read selected audiences.' }, { status: 500 }); }
    for (const row of rows || []) { const email = String(row.email || '').trim().toLowerCase(); if (!emailPattern.test(email)) continue; const existing = unique.get(email); const name = String(row.name || 'Friend').trim() || 'Friend'; if (!existing || (existing.name === 'Friend' && name !== 'Friend')) unique.set(email, { contact_id: row.id, name, email }); }
    if (!rows || rows.length < 1000) break;
  }
  if (!unique.size) { await removeCampaignGridFiles(image_grid); return NextResponse.json({ error: 'Selected audiences contain no eligible contacts.' }, { status: 400 }); }
  const safeDailyCap = Math.min(Number(payload.daily_cap) || 420, 450); const percent = Math.min(100, Math.max(1, Number(payload.daily_percent) || 70)); const daily_target = unique.size > safeDailyCap ? Math.min(safeDailyCap, Math.ceil(unique.size * percent / 100)) : unique.size;
  const { data: campaign, error: createError } = await supabase.from('banner_campaigns').insert({ title, subject, headline, body_text, sender_name, image_link_mode, whole_image_url, fallback_image_url, hotspots, image_grid, cta_label, destination_url: campaignDestinationUrl, image_url: payload.image_url || null, sender_email: sender, audience_ids, campaign_request_key: requestKey, daily_cap: safeDailyCap, daily_percent: percent, daily_target, total_recipients: unique.size, sent_count: 0, status: 'preparing' }).select('*').single();
  if (createError || !campaign) { if (requestKey) { const { data: previous } = await supabase.from('banner_campaigns').select('*').eq('campaign_request_key', requestKey).maybeSingle(); if (previous) { if (previous.status === 'preparing') { const refs = new Set((Array.isArray(previous.image_grid) ? previous.image_grid : []).map((tile: any) => tile?.src)); await removeCampaignGridFiles(image_grid.filter((tile: any) => !refs.has(tile?.src))); return NextResponse.json({ error: 'Campaign preparation is still in progress. Retry after a short wait.' }, { status: 409 }); } const refs = new Set((Array.isArray(previous.image_grid) ? previous.image_grid : []).map((tile: any) => tile?.src)); await removeCampaignGridFiles(image_grid.filter((tile: any) => !refs.has(tile?.src))); return NextResponse.json({ campaign: previous, reused: true }, { status: 200 }); } } await removeCampaignGridFiles(image_grid); return NextResponse.json({ error: 'Could not create campaign.' }, { status: 500 }); }
  const recipients = [...unique.values()].map((row) => ({ campaign_id: campaign.id, contact_id: row.contact_id, name: row.name, email: row.email, status: 'queued' }));
  let insertFailed = false;
  for (let offset = 0; offset < recipients.length; offset += 500) {
    const { error: insertError } = await supabase.from('banner_campaign_recipients').insert(recipients.slice(offset, offset + 500));
    if (insertError) { insertFailed = true; break; }
  }
  if (insertFailed) { await supabase.from('banner_campaign_recipients').delete().eq('campaign_id', campaign.id); await removeCampaignGridFiles(image_grid); await supabase.from('banner_campaigns').delete().eq('id', campaign.id); return NextResponse.json({ error: 'Could not queue campaign recipients.' }, { status: 500 }); }
  const { data: updatedCampaign, error: activateError } = await supabase.from('banner_campaigns').update({ status: 'sending', preparation_error: null }).eq('id', campaign.id).eq('status', 'preparing').select('*').single();
  if (activateError || !updatedCampaign) { const { data: current } = await supabase.from('banner_campaigns').select('*').eq('id', campaign.id).maybeSingle(); if (current?.status === 'sending') return NextResponse.json({ campaign: current }, { status: 201 }); await supabase.from('banner_campaign_recipients').delete().eq('campaign_id', campaign.id); await supabase.from('banner_campaigns').update({ status: 'failed', preparation_error: PREPARATION_INTERRUPTED, campaign_request_key: null, image_grid: [] }).eq('id', campaign.id).eq('status', 'preparing'); await removeCampaignGridFiles(image_grid); return NextResponse.json({ error: 'Campaign activation failed safely; the incomplete campaign can be recreated.' }, { status: 503 }); }
  const { data: refreshedCampaign } = await supabase.from('banner_campaigns').select('*').eq('id', campaign.id).single();
  try { const dispatch = await processActiveBannerCampaigns(String(campaign.id), request.nextUrl.origin); triggerContinuationIfNeeded(dispatch, request.nextUrl.origin, String(campaign.id)); } catch { /* campaign remains queued for a later server-side continuation or cron */ }
  return NextResponse.json({ campaign: refreshedCampaign || updatedCampaign }, { status: 201 });
}
export async function PATCH(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return unauthorized();
  const payload = await request.json().catch(() => null);
  if (!payload?.id) return NextResponse.json({ error: 'Campaign id is required.' }, { status: 400 });

  // Existing pause/resume operation remains separate from editing.
  if (['paused', 'sending'].includes(payload.status) && payload.title === undefined) {
    const { data, error } = await supabase.from('banner_campaigns').update({ status: payload.status, completed_at: payload.status === 'sending' ? null : undefined }).eq('id', payload.id).select('*').single();
    if (error) return NextResponse.json({ error: 'Could not update campaign.' }, { status: 500 });
    if (data.status === 'sending') { try { const dispatch = await processActiveBannerCampaigns(String(data.id), request.nextUrl.origin); triggerContinuationIfNeeded(dispatch, request.nextUrl.origin, String(data.id)); } catch { /* a later live pulse or cron can continue the batch */ } }
    return NextResponse.json({ campaign: data });
  }

  if (payload.image_url !== undefined && payload.image_url !== null && payload.image_url !== '') { if (typeof payload.image_url !== 'string') return NextResponse.json({ error: 'Banner artwork must be a valid .webp URL.' }, { status: 400 }); try { const artworkUrl = new URL(payload.image_url); if (!['http:', 'https:'].includes(artworkUrl.protocol) || !artworkUrl.pathname.toLowerCase().endsWith('.webp')) return NextResponse.json({ error: 'Banner artwork must be a valid .webp URL.' }, { status: 400 }); } catch { return NextResponse.json({ error: 'Banner artwork must be a valid .webp URL.' }, { status: 400 }); } }

  const { data: existing, error: existingError } = await supabase.from('banner_campaigns').select('id,sent_count,status,image_grid').eq('id', payload.id).maybeSingle();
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
  const cta_label = typeof payload.cta_label === 'string' ? payload.cta_label.trim() : 'Learn More';
  const destinationIsValid = isValidHttpUrl(destination_url);
  const destinationCanBeBlank = !destination_url && !cta_label;
  if ((!destinationIsValid && !destinationCanBeBlank) || (launchNow && (!subject || !audience_ids.length))) return NextResponse.json({ error: 'A valid destination URL is required when CTA text is provided; launching also requires a subject and at least one audience.' }, { status: 400 });
  const campaignDestinationUrl = destination_url || (cta_label && hasValidHotspotTarget ? hotspots.find((spot: any) => isValidHotspotTarget(spot.url))?.url || '' : '');
  if (launchNow && image_link_mode === 'hotspots' && (!hotspots.some((spot: any) => isValidHotspotTarget(spot.url)) || !image_grid.length || image_grid.some((tile: any) => typeof tile.linkUrl !== 'string' || (tile.linkUrl && !isValidHotspotTarget(tile.linkUrl))))) return NextResponse.json({ error: 'Add at least one hotspot with a valid target URL and compiled image grid.' }, { status: 400 });
  if (launchNow && fallback_image_url && !/^https?:\/\//i.test(fallback_image_url)) return NextResponse.json({ error: 'Fallback URL must be valid.' }, { status: 400 });

  const fields = { title, subject, headline: String(payload.headline || '').trim(), body_text: String(payload.body_text || '').trim(), cta_label, destination_url: campaignDestinationUrl, image_url: payload.image_url || null, sender_name, sender_email: sender, audience_ids, image_link_mode, whole_image_url, fallback_image_url, hotspots, image_grid, sent_count: 0, total_recipients: 0 };
  const { data: saved, error: saveError } = await supabase.from('banner_campaigns').update({ ...fields, image_grid: launchNow ? [] : image_grid, status: 'draft', completed_at: null }).eq('id', payload.id).in('status', ['draft', 'paused']).select('*').maybeSingle();
  if (saveError) return NextResponse.json({ error: 'Could not save campaign changes.' }, { status: 500 });
  if (!saved) return NextResponse.json({ error: 'Campaign changed state and is no longer editable.' }, { status: 409 });
  const oldGrid = Array.isArray(existing.image_grid) ? existing.image_grid : [];
  const { error: deleteRecipientsError } = await supabase.from('banner_campaign_recipients').delete().eq('campaign_id', payload.id);
  if (deleteRecipientsError) return NextResponse.json({ error: 'Draft saved, but old queued recipients could not be cleared.' }, { status: 500 });

  if (payload.launch_now === true) {
    const unique = new Map<string, { contact_id: string; name: string; email: string }>();
    for (let offset = 0; ; offset += 1000) {
      const { data: rows, error: contactsError } = await supabase.from('banner_contacts').select('id,name,email').in('audience_id', audience_ids).eq('unsubscribed', false).order('id').range(offset, offset + 999);
      if (contactsError) return NextResponse.json({ error: 'Could not read selected audiences.' }, { status: 500 });
      for (const row of rows || []) { const email=String(row.email||'').trim().toLowerCase(); if(!emailPattern.test(email))continue; const old=unique.get(email); const name=String(row.name||'Friend').trim()||'Friend'; if(!old||(old.name==='Friend'&&name!=='Friend'))unique.set(email,{contact_id:row.id,name,email}); }
      if (!rows || rows.length < 1000) break;
    }
    if (!unique.size) return NextResponse.json({ error: 'Selected audiences contain no eligible contacts.' }, { status: 400 });
    const safeDailyCap = Math.min(Number(payload.daily_cap) || 420, 450);
    const percent = Math.min(100, Math.max(1, Number(payload.daily_percent) || 70));
    const daily_target = unique.size > safeDailyCap ? Math.min(safeDailyCap, Math.ceil(unique.size * percent / 100)) : unique.size;
    const queued = [...unique.values()].map((contact) => ({ campaign_id: payload.id, ...contact, status: 'queued' }));
    for (let offset = 0; offset < queued.length; offset += 500) {
      const { error: queueError } = await supabase.from('banner_campaign_recipients').insert(queued.slice(offset, offset + 500));
      if (queueError) { await supabase.from('banner_campaign_recipients').delete().eq('campaign_id', payload.id); return NextResponse.json({ error: 'Could not rebuild queued recipients; campaign remains a draft.' }, { status: 500 }); }
    }
    const { data: launched, error: launchError } = await supabase.from('banner_campaigns').update({ status: 'sending', preparation_error: null, image_grid, total_recipients: unique.size, daily_cap: safeDailyCap, daily_percent: percent, daily_target }).eq('id', payload.id).eq('status', 'draft').select('*').single();
    if (launchError || !launched) { const { data: current } = await supabase.from('banner_campaigns').select('*').eq('id', payload.id).maybeSingle(); if (current?.status === 'sending') return NextResponse.json({ campaign: current }); await supabase.from('banner_campaign_recipients').delete().eq('campaign_id', payload.id); await removeCampaignGridFiles(image_grid); return NextResponse.json({ error: 'Could not activate updated campaign; it remains a draft.' }, { status: 500 }); }
    if (JSON.stringify(oldGrid) !== JSON.stringify(image_grid)) await removeCampaignGridFiles(oldGrid);
    try { const dispatch = await processActiveBannerCampaigns(String(payload.id), request.nextUrl.origin); triggerContinuationIfNeeded(dispatch, request.nextUrl.origin, String(payload.id)); } catch { /* campaign remains saved and can be continued by a later runner */ }
    return NextResponse.json({ campaign: launched });
  }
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
