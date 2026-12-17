import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { processActiveBannerCampaigns } from './process/runner';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const esc = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
function mailer(sender: string) {
  const user = process.env.SMTP_USER || process.env.GMAIL_USER; const pass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error('Gmail SMTP is not configured.');
  const port = Number(process.env.SMTP_PORT || 465);
  return { transport: nodemailer.createTransport({ host: (process.env.SMTP_HOST || 'smtp.gmail.com').replace(/^https?:\/\//i, ''), port, secure: process.env.SMTP_SECURE === 'true' || port === 465, auth: { user, pass } }), from: sender };
}
const unauthorized = () => NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
async function removeCampaignGridFiles(grid: unknown[]) { const prefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/banner-ads/`; const paths = grid.flatMap((entry: any) => { if (typeof entry?.src !== 'string' || !entry.src.startsWith(prefix)) return []; try { return [decodeURIComponent(new URL(entry.src).pathname.split('/banner-ads/').slice(1).join('/banner-ads/'))]; } catch { return []; } }); if (paths.length) await supabase.storage.from('banner-ads').remove(paths); }
export async function GET(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return unauthorized();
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
    return { ...campaign, queued_count: queuedResult.count || 0, failed_count: failedResult.count || 0, uncertain_count: uncertainResult.count || 0, error_reason: failureResult.data?.[0]?.error_message || null };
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
  if (payload.image_url !== undefined && payload.image_url !== null && payload.image_url !== '') { if (typeof payload.image_url !== 'string') return NextResponse.json({ error: 'Only verified .webp image URLs can be attached to a campaign.' }, { status: 400 }); try { if (!new URL(payload.image_url).pathname.toLowerCase().endsWith('.webp')) return NextResponse.json({ error: 'Only verified .webp image URLs can be attached to a campaign.' }, { status: 400 }); } catch { return NextResponse.json({ error: 'Only verified .webp image URLs can be attached to a campaign.' }, { status: 400 }); } }
  const sender = ['courseregistration.csda@gmail.com', 'horizonenrollments.csda@gmail.com'].includes(payload.sender_email) ? payload.sender_email : 'courseregistration.csda@gmail.com';
  if (typeof payload.test_email === 'string' && payload.test_email.trim()) {
    const to = payload.test_email.trim();
    if (!emailPattern.test(to)) return NextResponse.json({ error: 'Enter a valid test email.' }, { status: 400 });
    const subject = String(payload.subject || '').trim(); const headline = String(payload.headline || '').trim(); const body = String(payload.body_text || '').trim(); const url = String(payload.destination_url || '').trim();
    if (!subject || !/^https?:\/\//i.test(url)) return NextResponse.json({ error: 'A subject and valid destination URL are required.' }, { status: 400 });
    const greeting = `Hi ${String(payload.preview_name || 'Friend').replace(/[<>]/g, '')},`;
    const image = typeof payload.image_url === 'string' && payload.image_url.startsWith('https://') ? `<a href="${esc(url)}"><img src="${esc(payload.image_url)}" alt="${esc(headline)}" style="width:100%;max-width:600px;height:auto;border-radius:10px;display:block"/></a>` : '';
    const html = `<div style="font:16px/1.6 Arial,sans-serif;color:#172033;max-width:600px;margin:auto">${image}<p>${esc(greeting)}</p>${headline ? `<h1>${esc(headline)}</h1>` : ''}${body ? `<p>${esc(body).replace(/\n/g, '<br>')}</p>` : ''}<a href="${esc(url)}" style="display:inline-block;background:#133b70;color:white;padding:13px 22px;border-radius:6px;text-decoration:none">${esc(String(payload.cta_label || 'Learn More'))}</a><p style="font-size:12px;color:#64748b">Test preview · CSDA announcement emails</p></div>`;
    try { const smtp = mailer(sender); const safeSenderName = String(payload.sender_name || 'Cordillera School of Digital Arts').replace(/["\r\n]/g, '').trim() || 'Cordillera School of Digital Arts'; await smtp.transport.sendMail({ from: `"${safeSenderName}" <${sender}>`, to, subject: `[TEST PREVIEW] ${subject}`, text: `${greeting}\n\n${headline}\n\n${body}\n\n${url}`, html }); return NextResponse.json({ ok: true, mode: 'test' }); }
    catch { return NextResponse.json({ error: 'Could not send test email. Check Gmail SMTP configuration.' }, { status: 502 }); }
  }
  const subject = String(payload.subject || '').trim(); const title = String(payload.title || '').trim() || subject.slice(0, 60) || 'Email campaign'; const headline = String(payload.headline || '').trim(); const body_text = String(payload.body_text || '').trim(); const destination_url = String(payload.destination_url || '').trim(); const sender_name = String(payload.sender_name || '').replace(/[\r\n]/g, '').trim() || 'Cordillera School of Digital Arts'; const audience_ids = Array.isArray(payload.audience_ids) ? [...new Set(payload.audience_ids.filter((id: unknown) => typeof id === 'string'))] : []; const image_link_mode = ['none','whole','hotspots'].includes(payload.image_link_mode) ? payload.image_link_mode : 'none'; const whole_image_url = typeof payload.whole_image_url === 'string' ? payload.whole_image_url.trim() : ''; const fallback_image_url = typeof payload.fallback_image_url === 'string' ? payload.fallback_image_url.trim() : ''; const hotspots = Array.isArray(payload.hotspots) ? payload.hotspots.slice(0,8) : []; const image_grid = Array.isArray(payload.image_grid) ? payload.image_grid.slice(0,324) : []; const requestKey = typeof payload.campaign_request_key === 'string' && payload.campaign_request_key.length <= 120 ? payload.campaign_request_key : null;
  if (requestKey) { const { data: existing, error: existingError } = await supabase.from('banner_campaigns').select('*').eq('campaign_request_key', requestKey).maybeSingle(); if (existingError) return NextResponse.json({ error: 'Unable to check previous campaign submission.' }, { status: 500 }); if (existing) return NextResponse.json({ campaign: existing, reused: true }, { status: 200 }); }
  if (!subject || !/^https?:\/\//i.test(destination_url) || audience_ids.length < 1) return NextResponse.json({ error: 'A subject, valid destination URL, and at least one audience are required.' }, { status: 400 });
  if (image_link_mode === 'whole' && whole_image_url && !/^https?:\/\//i.test(whole_image_url)) return NextResponse.json({ error: 'Image Click URL must begin with http:// or https://.' }, { status: 400 });
  if (image_link_mode === 'hotspots' && (typeof payload.image_url !== 'string' || !payload.image_url.startsWith('https://') || !/\.webp(?:$|\?)/i.test(payload.image_url))) return NextResponse.json({ error: 'Hotspot links require a verified WebP artwork URL.' }, { status: 400 });
  if (image_link_mode === 'hotspots' && (hotspots.length === 0 || hotspots.some((spot: any) => typeof spot.url !== 'string' || !/^https?:\/\//i.test(spot.url.trim())) || image_grid.length === 0 || image_grid.some((tile: any) => typeof tile.src !== 'string' || !tile.src.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/banner-ads/campaign-grids/`) || !/\.webp(?:$|\?)/i.test(tile.src) || typeof tile.linkUrl !== 'string' || (tile.linkUrl && !/^https?:\/\//i.test(tile.linkUrl))))) return NextResponse.json({ error: 'Every artwork hotspot needs a valid Target URL and compiled WebP grid.' }, { status: 400 });
  if (fallback_image_url && !/^https?:\/\//i.test(fallback_image_url)) return NextResponse.json({ error: 'Fallback URL must begin with http:// or https://.' }, { status: 400 });
  if (!['courseregistration.csda@gmail.com','horizonenrollments.csda@gmail.com'].includes(sender)) return NextResponse.json({ error: 'Choose an approved Banner sender address.' }, { status: 400 });
  const unique = new Map<string, { contact_id: string; name: string; email: string }>();
  for (let offset = 0; ; offset += 1000) {
    const { data: rows, error: contactsError } = await supabase.from('banner_contacts').select('id,name,email').in('audience_id', audience_ids).eq('unsubscribed', false).order('id').range(offset, offset + 999);
    if (contactsError) return NextResponse.json({ error: 'Could not read selected audiences.' }, { status: 500 });
    for (const row of rows || []) { const email = String(row.email || '').trim().toLowerCase(); if (!emailPattern.test(email)) continue; const existing = unique.get(email); const name = String(row.name || 'Friend').trim() || 'Friend'; if (!existing || (existing.name === 'Friend' && name !== 'Friend')) unique.set(email, { contact_id: row.id, name, email }); }
    if (!rows || rows.length < 1000) break;
  }
  if (!unique.size) return NextResponse.json({ error: 'Selected audiences contain no eligible contacts.' }, { status: 400 });
  const safeDailyCap = Math.min(Number(payload.daily_cap) || 420, 450); const percent = Math.min(100, Math.max(1, Number(payload.daily_percent) || 70)); const daily_target = unique.size > safeDailyCap ? Math.min(safeDailyCap, Math.ceil(unique.size * percent / 100)) : unique.size;
  const { data: campaign, error: createError } = await supabase.from('banner_campaigns').insert({ title, subject, headline, body_text, sender_name, image_link_mode, whole_image_url, fallback_image_url, hotspots, image_grid, cta_label: String(payload.cta_label || 'Learn More'), destination_url, image_url: payload.image_url || null, sender_email: sender, audience_ids, campaign_request_key: requestKey, daily_cap: safeDailyCap, daily_percent: percent, daily_target, total_recipients: unique.size, sent_count: 0, status: 'preparing' }).select('*').single();
  if (createError || !campaign) { if (requestKey) { const { data: previous } = await supabase.from('banner_campaigns').select('*').eq('campaign_request_key', requestKey).maybeSingle(); if (previous) return NextResponse.json({ campaign: previous, reused: true }, { status: 200 }); } return NextResponse.json({ error: 'Could not create campaign.' }, { status: 500 }); }
  const recipients = [...unique.values()].map((row) => ({ campaign_id: campaign.id, contact_id: row.contact_id, name: row.name, email: row.email, status: 'queued' }));
  let insertFailed = false;
  for (let offset = 0; offset < recipients.length; offset += 500) {
    const { error: insertError } = await supabase.from('banner_campaign_recipients').insert(recipients.slice(offset, offset + 500));
    if (insertError) { insertFailed = true; break; }
  }
  if (insertFailed) { await supabase.from('banner_campaign_recipients').delete().eq('campaign_id', campaign.id); await removeCampaignGridFiles(image_grid); await supabase.from('banner_campaigns').delete().eq('id', campaign.id); return NextResponse.json({ error: 'Could not queue campaign recipients.' }, { status: 500 }); }
  const { data: updatedCampaign, error: activateError } = await supabase.from('banner_campaigns').update({ status: 'sending' }).eq('id', campaign.id).eq('status', 'preparing').select('*').single();
  if (activateError || !updatedCampaign) return NextResponse.json({ error: 'Campaign recipients were stored but campaign activation failed; retry to resume.' }, { status: 503 });
  const { data: refreshedCampaign } = await supabase.from('banner_campaigns').select('*').eq('id', campaign.id).single();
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
    if (data.status === 'sending') { try { await processActiveBannerCampaigns(String(data.id), request.nextUrl.origin); } catch { /* a later live pulse or cron can continue the batch */ } }
    return NextResponse.json({ campaign: data });
  }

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
  const whole_image_url = typeof payload.whole_image_url === 'string' ? payload.whole_image_url.trim() : '';
  const fallback_image_url = typeof payload.fallback_image_url === 'string' ? payload.fallback_image_url.trim() : '';
  const hotspots = Array.isArray(payload.hotspots) ? payload.hotspots.slice(0, 8) : [];
  const image_grid = Array.isArray(payload.image_grid) ? payload.image_grid.slice(0, 324) : [];
  const launchNow = payload.launch_now === true;
  if (launchNow && (!subject || !/^https?:\/\//i.test(destination_url) || !audience_ids.length)) return NextResponse.json({ error: 'A subject, valid destination URL, and at least one audience are required.' }, { status: 400 });
  if (launchNow && image_link_mode === 'hotspots' && (!hotspots.length || !image_grid.length || hotspots.some((spot: any) => typeof spot.url !== 'string' || !/^https?:\/\//i.test(spot.url.trim())))) return NextResponse.json({ error: 'Each hotspot needs a valid target URL and compiled image grid.' }, { status: 400 });
  if (launchNow && image_link_mode === 'whole' && whole_image_url && !/^https?:\/\//i.test(whole_image_url)) return NextResponse.json({ error: 'Image Click URL must be valid.' }, { status: 400 });
  if (launchNow && fallback_image_url && !/^https?:\/\//i.test(fallback_image_url)) return NextResponse.json({ error: 'Fallback URL must be valid.' }, { status: 400 });

  const fields = { title, subject, headline: String(payload.headline || '').trim(), body_text: String(payload.body_text || '').trim(), cta_label: String(payload.cta_label || 'Learn More'), destination_url, image_url: payload.image_url || null, sender_name, sender_email: sender, audience_ids, image_link_mode, whole_image_url, fallback_image_url, hotspots, image_grid, sent_count: 0, total_recipients: 0 };
  const { data: saved, error: saveError } = await supabase.from('banner_campaigns').update({ ...fields, status: 'draft', completed_at: null }).eq('id', payload.id).in('status', ['draft', 'paused']).select('*').maybeSingle();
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
    const { data: launched, error: launchError } = await supabase.from('banner_campaigns').update({ status: 'sending', total_recipients: unique.size, daily_cap: safeDailyCap, daily_percent: percent, daily_target }).eq('id', payload.id).eq('status', 'draft').select('*').single();
    if (launchError || !launched) { await supabase.from('banner_campaign_recipients').delete().eq('campaign_id', payload.id); return NextResponse.json({ error: 'Could not activate updated campaign; it remains a draft.' }, { status: 500 }); }
    if (JSON.stringify(oldGrid) !== JSON.stringify(image_grid)) await removeCampaignGridFiles(oldGrid);
    try { await processActiveBannerCampaigns(String(payload.id), request.nextUrl.origin); } catch { /* campaign remains saved and can be continued by a later runner */ }
    return NextResponse.json({ campaign: launched });
  }
  if (JSON.stringify(oldGrid) !== JSON.stringify(image_grid)) await removeCampaignGridFiles(oldGrid);
  return NextResponse.json({ campaign: saved });
}

export async function DELETE(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return unauthorized();
  const id = request.nextUrl.searchParams.get('id')?.trim();
  if (!id) return NextResponse.json({ error: 'Campaign id is required.' }, { status: 400 });
  const { data: campaign, error: readError } = await supabase.from('banner_campaigns').select('image_grid').eq('id', id).maybeSingle();
  if (readError) return NextResponse.json({ error: 'Could not load campaign artwork for deletion.' }, { status: 500 });
  const { error } = await supabase.from('banner_campaigns').delete().eq('id', id);
  if (error) return NextResponse.json({ error: 'Could not delete campaign.' }, { status: 500 });
  await removeCampaignGridFiles(Array.isArray(campaign?.image_grid) ? campaign.image_grid : []);
  return NextResponse.json({ ok: true, deletedId: id });
}
