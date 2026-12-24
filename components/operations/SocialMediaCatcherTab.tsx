'use client';

import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';

type RegisteredApp = { id: string; app_id: string; display_name: string; is_active: boolean };
type Channel = 'facebook' | 'instagram' | 'tiktok' | 'messenger';
type PosterMode = 'UploadGraphic' | 'GenerateBrandedCard';
type PreviewMode = 'FacebookFeedCard' | 'MobileForm375px';
type ActivationState = 'Checking' | 'NeedsActivation' | 'Activating' | 'Active';
const CHANNELS: Channel[] = ['facebook', 'instagram', 'tiktok', 'messenger'];
const COLORS = ['#B55923', '#12303C', '#2B5867', '#5A332F', '#06090E'];
const SOURCE_EMAIL = 'courseregistration.csda@gmail.com';
const FALLBACK_BASE_URL = 'https://theterminal-lake.vercel.app';
const CARD_WIDTH = 1200;
const CARD_HEIGHT = 630;
function resolveBaseUrl() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured) return FALLBACK_BASE_URL;
  try {
    const parsed = new URL(configured);
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))) return parsed.origin;
  } catch {}
  return FALLBACK_BASE_URL;
}
const BASE_URL = resolveBaseUrl();
const PREVIEW_HOST = new URL(BASE_URL).host;
const DEFAULT_SUBTITLE = 'Tap to inquire & reserve your slot • Baguio City';
const buttonBase = 'inline-flex min-h-11 items-center justify-center rounded-[10px] border px-3 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

export default function SocialMediaCatcherTab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const generatedPosterCache = useRef(new Map<string, string>());
  const [apps, setApps] = useState<RegisteredApp[]>([]);
  const [activation, setActivation] = useState<ActivationState>('Checking');
  const [appId, setAppId] = useState('');
  const [selectedChannels, setSelectedChannels] = useState<Channel[]>(['facebook']);
  const [headline, setHeadline] = useState('');
  const [subtitle, setSubtitle] = useState(DEFAULT_SUBTITLE);
  const [posterMode, setPosterMode] = useState<PosterMode>('GenerateBrandedCard');
  const [accent, setAccent] = useState(COLORS[0]);
  const [uploadedPoster, setUploadedPoster] = useState('');
  const [localPosterPreview, setLocalPosterPreview] = useState('');
  const previewUrlRef = useRef('');
  const uploadSequenceRef = useRef(0);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('FacebookFeedCard');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [shareLink, setShareLink] = useState('');
  const [fallbackLink, setFallbackLink] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch('/api/registered-apps', { credentials: 'same-origin', cache: 'no-store' });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Unable to load registered apps.');
        const registeredApps = Array.isArray(result.apps) ? result.apps as RegisteredApp[] : [];
        const activeApps = registeredApps.filter(app => app.is_active === true);
        if (cancelled) return;
        setApps(registeredApps);
        const socialDoorway = registeredApps.find(app => app.app_id === 'social-inquiries');
        const firstId = socialDoorway?.is_active ? 'social-inquiries' : activeApps[0]?.app_id || '';
        setAppId(firstId);
        setActivation(socialDoorway?.is_active ? 'Active' : 'NeedsActivation');
      } catch (error) {
        if (!cancelled) {
          setActivation('NeedsActivation');
          setStatus(error instanceof Error ? error.message : 'Unable to load registered apps.');
        }
      }
    };
    void load();
    return () => { cancelled = true; };
  }, []);

  const activeApps = useMemo(() => apps.filter(app => app.is_active === true), [apps]);
  const selectedApp = useMemo(() => activeApps.find(app => app.app_id === appId), [activeApps, appId]);
  const displayHeadline = headline || selectedApp?.display_name || 'Social Inquiries';
  const posterUrl = posterMode === 'UploadGraphic' ? localPosterPreview || uploadedPoster : '';
  useEffect(() => () => { if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current); }, []);
  const formLink = useMemo(() => appId ? `${BASE_URL}/c/${encodeURIComponent(appId)}` : '', [appId]);

  useEffect(() => {
    if (posterMode !== 'GenerateBrandedCard') return;
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    canvas.width = CARD_WIDTH;
    canvas.height = CARD_HEIGHT;
    context.fillStyle = accent;
    context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    context.fillStyle = 'rgba(255,255,255,.12)';
    context.beginPath();
    context.arc(1050, 80, 330, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#FFFFFF';
    context.font = '700 24px Arial, sans-serif';
    context.fillText('CORDILLERA SCHOOL OF DIGITAL ARTS', 64, 78);
    let headlineSize = 60;
    let headlineLines: string[] = [];
    do {
      context.font = `700 ${headlineSize}px Arial, sans-serif`;
      headlineLines = wrapCanvasText(context, displayHeadline.slice(0, 90), CARD_WIDTH - 128);
      if (headlineLines.length <= 4 || headlineSize <= 40) break;
      headlineSize -= 2;
    } while (headlineSize > 38);
    const headlineLineHeight = Math.ceil(headlineSize * 1.08);
    const headlineStartY = 168;
    headlineLines.forEach((line, index) => context.fillText(line, 64, headlineStartY + index * headlineLineHeight));
    context.font = '400 25px Arial, sans-serif';
    const subtitleLines = wrapCanvasText(context, subtitle.slice(0, 160), CARD_WIDTH - 128);
    const subtitleY = headlineStartY + headlineLines.length * headlineLineHeight + 8;
    subtitleLines.forEach((line, index) => context.fillText(line, 64, subtitleY + index * 32));
    context.font = '700 20px Arial, sans-serif';
    context.fillText('BAGUIO CITY  ·  INQUIRE TODAY', 64, CARD_HEIGHT - 50);
  }, [accent, displayHeadline, posterMode, subtitle]);

  function resetCopiedLink() { setCopied(false); setShareLink(''); setFallbackLink(''); }

  async function activateDoorway() {
    if (activation === 'Activating' || activation === 'Checking') return;
    setActivation('Activating');
    setStatus('Activating Social Inquiries…');
    setCopied(false);
    try {
      const getApps = async () => {
        const response = await fetch('/api/registered-apps', { credentials: 'same-origin', cache: 'no-store' });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Unable to verify the Social Inquiries doorway.');
        return Array.isArray(result.apps) ? result.apps as RegisteredApp[] : [];
      };
      let doorway = (await getApps()).find(app => app.app_id === 'social-inquiries');
      if (!doorway) {
        const response = await fetch('/api/registered-apps', {
          method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ app_id: 'social-inquiries', display_name: 'Social Inquiries', source_email: SOURCE_EMAIL }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok && response.status !== 409) throw new Error(result.error || 'Unable to activate the doorway.');
      }
      doorway = (await getApps()).find(app => app.app_id === 'social-inquiries');
      if (!doorway) throw new Error('Social Inquiries was not found after activation.');
      if (!doorway.is_active) {
        const response = await fetch('/api/registered-apps', {
          method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: doorway.id, is_active: true }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.app?.is_active !== true) throw new Error(result.error || 'Unable to reactivate the Social Inquiries doorway.');
      }
      const refreshedApps = await getApps();
      doorway = refreshedApps.find(app => app.app_id === 'social-inquiries');
      if (!doorway?.is_active) throw new Error('The Social Inquiries doorway is not active.');
      setApps(refreshedApps);
      setAppId('social-inquiries');
      setActivation('Active');
      setHeadline('');
      setStatus('Social Inquiries doorway activated.');
    } catch (error) {
      setActivation('NeedsActivation');
      setStatus(error instanceof Error ? error.message : 'Unable to activate the doorway.');
    }
  }

  async function uploadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const uploadSequence = ++uploadSequenceRef.current;
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const localUrl = URL.createObjectURL(file);
    previewUrlRef.current = localUrl;
    setLocalPosterPreview(localUrl);
    setUploadedPoster('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !/\.(jpe?g|png|webp)$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
      setStatus('Choose a JPG, PNG, or WebP image up to 5 MB.');
      return;
    }
    setBusy(true);
    setStatus('Uploading poster...');
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = CARD_WIDTH;
      canvas.height = CARD_HEIGHT;
      const context = canvas.getContext('2d');
      if (!context) { bitmap.close(); throw new Error('Unable to prepare image for upload.'); }
      context.fillStyle = '#FFFFFF';
      context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
      const scale = Math.min(CARD_WIDTH / bitmap.width, CARD_HEIGHT / bitmap.height);
      const drawWidth = Math.round(bitmap.width * scale);
      const drawHeight = Math.round(bitmap.height * scale);
      const drawX = Math.round((CARD_WIDTH - drawWidth) / 2);
      const drawY = Math.round((CARD_HEIGHT - drawHeight) / 2);
      context.drawImage(bitmap, drawX, drawY, drawWidth, drawHeight);
      bitmap.close();
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Unable to convert image to WebP.')), 'image/webp', 0.86));
      if (blob.type !== 'image/webp') throw new Error('WebP conversion is unavailable in this browser.');
      const form = new FormData();
      form.set('file', new File([blob], 'social-poster.webp', { type: 'image/webp' }));
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 15000);
      let response: Response;
      let result: Record<string, unknown>;
      try {
        response = await fetch('/api/upload-poster', { method: 'POST', body: form, credentials: 'same-origin', signal: controller.signal });
        result = await response.json().catch(() => ({}));
      } finally { window.clearTimeout(timeout); }
      if (!response.ok || typeof result.publicUrl !== 'string') throw new Error(typeof result.error === 'string' ? result.error : 'Graphic upload failed.');
      if (uploadSequence !== uploadSequenceRef.current) return;
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = URL.createObjectURL(blob);
      setLocalPosterPreview(previewUrlRef.current);
      setUploadedPoster(result.publicUrl);
      setStatus('Poster ready · 1200 × 630');
    } catch (error) {
      if (uploadSequence === uploadSequenceRef.current) setStatus(error instanceof DOMException && error.name === 'AbortError' ? 'Poster upload timed out. Please try again.' : error instanceof Error ? error.message : 'Graphic upload failed.');
    } finally {
      if (uploadSequence === uploadSequenceRef.current) setBusy(false);
    }
  }

  async function uploadGeneratedPoster(cacheKey: string) {
    const cached = generatedPosterCache.current.get(cacheKey);
    if (cached) return cached;
    const canvas = canvasRef.current;
    if (!canvas) throw new Error('Poster generator is not ready.');
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Unable to render poster image.')), 'image/webp', 0.86));
    if (blob.type !== 'image/webp') throw new Error('WebP conversion is unavailable in this browser.');
    const file = new File([blob], 'social-inquiries-card.webp', { type: 'image/webp' });
    const form = new FormData();
    form.set('file', file);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    let response: Response;
    let result: Record<string, unknown>;
    try {
      response = await fetch('/api/upload-poster', { method: 'POST', body: form, credentials: 'same-origin', signal: controller.signal });
      result = await response.json().catch(() => ({}));
    } finally { window.clearTimeout(timeout); }
    if (!response.ok || typeof result.publicUrl !== 'string') throw new Error(typeof result.error === 'string' ? result.error : 'Poster upload failed.');
    generatedPosterCache.current.set(cacheKey, result.publicUrl);
    return result.publicUrl as string;
  }

  async function copySocialLink() {
    if (!appId || busy || (posterMode === 'UploadGraphic' && !uploadedPoster)) return;
    setBusy(true);
    setCopied(false);
    setStatus('Preparing social card link…');
    try {
      const signatureResponse = await fetch('/api/sign-card', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ app_id: appId, title: displayHeadline, desc: subtitle }),
      });
      const signatureResult = await signatureResponse.json().catch(() => ({}));
      if (!signatureResponse.ok || typeof signatureResult.sig !== 'string') throw new Error(signatureResult.error || 'Unable to sign card copy.');
      const cacheKey = `${accent}|${displayHeadline}|${subtitle}`;
      const imageUrl = posterMode === 'GenerateBrandedCard' ? await uploadGeneratedPoster(cacheKey) : uploadedPoster;
      const params = new URLSearchParams({ ...(selectedChannels.length > 1 ? { channels: selectedChannels.join(',') } : { channel: selectedChannels[0] }), title: signatureResult.title, desc: signatureResult.desc, img: imageUrl, sig: signatureResult.sig });
      const link = `${formLink}?${params.toString()}`;
      setShareLink(link);
      try {
        await navigator.clipboard.writeText(link);
        setCopied(true);
        setStatus('Social card link copied.');
      } catch {
        setStatus('Clipboard unavailable. Select and copy the full link below.');
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to prepare the social card link.');
    } finally {
      setBusy(false);
    }
  }

  const cardImage = posterMode === 'GenerateBrandedCard' ? undefined : posterUrl || undefined;
  function toggleChannel(item: Channel) { setSelectedChannels(current => current.length === 1 && current.includes(item) ? current : current.includes(item) ? current.filter(value => value !== item) : [...current, item]); resetCopiedLink(); }
  function copyLink(link: string) { if (!navigator.clipboard?.writeText) { setFallbackLink(link); setStatus('Clipboard unavailable. Select and copy the full link below.'); return; } void navigator.clipboard.writeText(link).then(() => setStatus('Social card link copied.'), () => { setFallbackLink(link); setStatus('Clipboard unavailable. Select and copy the full link below.'); }); }
  const quickLinks = useMemo(() => { if (selectedChannels.length < 2 || !shareLink) return []; return [{ name: `Unified (${selectedChannels.length} channels)`, href: shareLink }, ...selectedChannels.map(item => { const itemUrl = new URL(shareLink); itemUrl.searchParams.delete('channels'); itemUrl.searchParams.set('channel', item); return { name: item[0].toUpperCase() + item.slice(1), href: itemUrl.toString() }; })]; }, [selectedChannels, shareLink]);
  const phonePreview = <div className="mx-auto w-full max-w-[375px] overflow-hidden rounded-2xl border-[7px] border-[#0F172A] bg-white shadow-lg">
    <div className="h-5 bg-[#0F172A]" />
    <div className="px-5 py-6"><p className="text-center text-xs font-bold tracking-wide text-[#0F766E]">CORDILLERA SCHOOL OF DIGITAL ARTS</p><h3 className="mt-3 break-words text-center text-xl font-bold leading-tight text-[#1E293B]">{displayHeadline}</h3><p className="mt-2 break-words text-center text-sm leading-6 text-[#475569]">{subtitle}</p><div className="mx-auto mt-3 flex flex-wrap justify-center gap-1">{selectedChannels.map(item => <span key={item} className="rounded-md bg-[#CCFBF1] px-3 py-1 text-xs font-bold capitalize text-[#115E59]">{item}</span>)}</div>
      <div className="mt-5 space-y-3"><div><span className="text-xs font-semibold text-[#1E293B]">Full Name *</span><div className="mt-1 h-11 rounded-[10px] border border-[#CBD5E1]" /></div><div className="grid grid-cols-2 gap-2"><div><span className="text-xs font-semibold text-[#1E293B]">Mobile Number</span><div className="mt-1 h-11 rounded-[10px] border border-[#CBD5E1]" /></div><div><span className="text-xs font-semibold text-[#1E293B]">Email Address</span><div className="mt-1 h-11 rounded-[10px] border border-[#CBD5E1]" /></div></div><div><span className="text-xs font-semibold text-[#1E293B]">Question / Course Interest *</span><div className="mt-1 h-20 rounded-[10px] border border-[#CBD5E1]" /></div><div className="flex min-h-11 items-center justify-center rounded-md bg-[#0F766E] px-3 text-sm font-bold text-white">Send Inquiry</div></div>
    </div><div className="h-5 bg-[#0F172A]" />
  </div>;

  return <section className="grid min-w-0 grid-cols-1 gap-5 md:grid-cols-2">
    <div className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-6">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-[#0F766E]">Social publishing</p><h2 className="mt-1 text-xl font-bold text-[#1E293B]">Social Media Catcher</h2></div><span className="rounded-md bg-[#F1F5F9] px-3 py-1 text-xs font-bold text-[#334155]">{activation}</span></div>
      {activation !== 'Active' && <button type="button" disabled={activation === 'Checking' || activation === 'Activating'} onClick={() => void activateDoorway()} className="mt-5 min-h-11 w-full rounded-[10px] bg-[#0F766E] px-4 py-3 text-sm font-bold text-white hover:bg-[#115E59] disabled:opacity-60">{activation === 'Activating' ? 'Activating…' : 'Activate Social Inquiries Doorway'}</button>}
      <label className="mt-5 block text-sm font-semibold text-[#1E293B]">Target enrolled app<select value={appId} disabled={busy} onChange={event => { setAppId(event.target.value); setHeadline(''); resetCopiedLink(); }} className="mt-2 min-h-11 w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm text-[#1E293B] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20">{activeApps.length ? activeApps.map(app => <option key={app.id} value={app.app_id}>{app.display_name}</option>) : <option value="">No active enrolled apps</option>}</select></label>
      <fieldset className="mt-4"><legend className="text-sm font-semibold text-[#1E293B]">Channels</legend><div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={busy} aria-pressed={selectedChannels.length === CHANNELS.length} onClick={() => { setSelectedChannels(selectedChannels.length === CHANNELS.length ? ['facebook'] : [...CHANNELS]); resetCopiedLink(); }} className={`${buttonBase} ${selectedChannels.length === CHANNELS.length ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B]'}`}>Select All</button>{CHANNELS.map(item => <button key={item} type="button" disabled={busy} aria-pressed={selectedChannels.includes(item)} onClick={() => toggleChannel(item)} className={`${buttonBase} capitalize ${selectedChannels.includes(item) ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F1F5F9]'}`}>{item}</button>)}</div></fieldset>
      <label className="mt-4 block text-sm font-semibold text-[#1E293B]">Card Headline<input maxLength={90} disabled={busy} value={displayHeadline} onChange={event => { setHeadline(event.target.value); resetCopiedLink(); }} className="mt-2 min-h-11 w-full rounded-[10px] border border-[#CBD5E1] px-3 text-sm text-[#1E293B] outline-none focus:border-[#0F766E]" /></label>
      <label className="mt-4 block text-sm font-semibold text-[#1E293B]">Card Subtitle<input maxLength={160} disabled={busy} value={subtitle} onChange={event => { setSubtitle(event.target.value); resetCopiedLink(); }} className="mt-2 min-h-11 w-full rounded-[10px] border border-[#CBD5E1] px-3 text-sm text-[#1E293B] outline-none focus:border-[#0F766E]" /></label>
      <fieldset className="mt-4"><legend className="text-sm font-semibold text-[#1E293B]">Poster mode</legend><div className="mt-2 grid grid-cols-2 gap-2"><button type="button" disabled={busy} aria-pressed={posterMode === 'UploadGraphic'} onClick={() => { setPosterMode('UploadGraphic'); resetCopiedLink(); }} className={`${buttonBase} ${posterMode === 'UploadGraphic' ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B]'}`}>Upload Graphic</button><button type="button" disabled={busy} aria-pressed={posterMode === 'GenerateBrandedCard'} onClick={() => { setPosterMode('GenerateBrandedCard'); resetCopiedLink(); }} className={`${buttonBase} ${posterMode === 'GenerateBrandedCard' ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B]'}`}>Generate Branded Card</button></div></fieldset>
      {posterMode === 'UploadGraphic' ? <label className="mt-3 block text-sm font-semibold text-[#1E293B]">Upload JPG, PNG, or WebP · max 5 MB<input type="file" accept=".webp,.png,.jpg,.jpeg,image/webp,image/png,image/jpeg" onChange={event => { resetCopiedLink(); void uploadFile(event); }} disabled={busy} className="mt-2 block min-h-11 w-full text-sm text-[#334155] file:mr-3 file:min-h-11 file:rounded-[10px] file:border-0 file:bg-[#F1F5F9] file:px-3 file:font-semibold file:text-[#1E293B]" /></label> : <fieldset className="mt-3"><legend className="text-sm font-semibold text-[#1E293B]">Brand accent</legend><div className="mt-2 flex flex-wrap gap-2">{COLORS.map(color => <button key={color} type="button" disabled={busy} aria-label={`Accent ${color}`} aria-pressed={accent === color} onClick={() => { setAccent(color); resetCopiedLink(); }} className={`h-11 min-w-11 rounded-[10px] border-2 px-2 text-xs font-bold ${accent === color ? 'border-[#06090E] ring-2 ring-[#B55923]' : 'border-white shadow ring-1 ring-[#CBD5E1]'}`} style={{ backgroundColor: color, color: '#FFFFFF' }}>{color}</button>)}</div><p className="mt-2 text-xs text-[#475569]">Generated as a crisp 1200 × 630 WebP card.</p></fieldset>}
      <label className="mt-4 block text-xs font-semibold text-[#475569]">Destination preview<input readOnly value={formLink} className="mt-1.5 min-h-11 w-full rounded-[10px] border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs text-[#334155]" /></label>
      {(fallbackLink || shareLink) && <label className="mt-3 block text-xs font-semibold text-[#475569]">Complete social card link<input readOnly value={fallbackLink || shareLink} onFocus={event => event.currentTarget.select()} className="mt-1.5 min-h-11 w-full min-w-0 rounded-[10px] border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs text-[#334155]" /></label>}
      <button type="button" disabled={!appId || busy || activation === 'Activating' || (posterMode === 'UploadGraphic' && !uploadedPoster)} onClick={() => void copySocialLink()} className="mt-4 min-h-11 w-full rounded-[10px] bg-[#0F766E] px-4 py-3 text-sm font-bold text-white hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-60">{busy ? 'Preparing…' : copied ? 'Copied!' : 'Copy Social Card Link'}</button>
      {quickLinks.length > 0 && <div className="mt-3 rounded-2xl border border-[#CBD5E1] bg-[#F8FAFC] p-3"><p className="text-sm font-semibold text-[#1E293B]">Per-Channel Quick Links</p><div className="mt-2 flex flex-wrap gap-2">{quickLinks.map(item => <button key={item.name} type="button" onClick={() => copyLink(item.href)} className="min-h-11 rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-semibold capitalize text-[#1E293B]">Copy {item.name}</button>)}</div></div>}
      <ol className="mt-4 space-y-2 text-sm leading-5 text-[#334155]"><li><strong className="text-[#0F766E]">1.</strong> Paste the link in Facebook.</li><li><strong className="text-[#0F766E]">2.</strong> Wait 2 seconds for the card preview.</li><li><strong className="text-[#0F766E]">3.</strong> Erase the URL text and post.</li></ol>
      {status && <p role="status" aria-live="polite" className={`mt-4 rounded-md border px-3 py-2.5 text-sm leading-5 ${/failed|unable|error|timed out/i.test(status) ? 'border-red-200 bg-red-50 text-[#B91C1C]' : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#334155]'}`}>{status}</p>}
    </div>
    <div className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap gap-2"><button type="button" aria-pressed={previewMode === 'FacebookFeedCard'} onClick={() => setPreviewMode('FacebookFeedCard')} className={`${buttonBase} ${previewMode === 'FacebookFeedCard' ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B]'}`}>Facebook Feed Card</button><button type="button" aria-pressed={previewMode === 'MobileForm375px'} onClick={() => setPreviewMode('MobileForm375px')} className={`${buttonBase} ${previewMode === 'MobileForm375px' ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B]'}`}>Mobile Form (375px)</button></div>
      <div className={`${previewMode === 'FacebookFeedCard' ? '' : 'hidden'} mx-auto mt-5 w-full max-w-[640px] overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-sm`}><div className="aspect-[1200/630] w-full overflow-hidden" style={{ backgroundColor: accent }}>{posterMode === 'GenerateBrandedCard' ? <canvas ref={canvasRef} width={CARD_WIDTH} height={CARD_HEIGHT} aria-label="Generated social card preview" className="h-full w-full object-cover" /> : posterUrl ? <img src={posterUrl} alt="Social card poster" className="h-full w-full object-contain" /> : <div className="flex h-full items-center justify-center border-2 border-dashed border-[#94A3B8] bg-[#F8FAFC] p-5 text-center text-sm font-semibold text-[#334155]">Select a JPG, PNG, or WebP image on the left to preview your 1200×630 card</div>}</div><div className="p-4"><p className="break-all text-xs font-medium uppercase tracking-wide text-[#64748B]">{PREVIEW_HOST}</p><h3 className="mt-1 break-words text-base font-bold text-[#1E293B]">{displayHeadline}</h3><p className="mt-1 break-words text-sm leading-5 text-[#475569]">{subtitle}</p></div></div>{previewMode === 'MobileForm375px' && <div className="mt-5">{phonePreview}</div>}
      <p className="mt-4 break-all text-xs text-[#475569]">{formLink}</p>
    </div>
  </section>;
}

function wrapCanvasText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if (context.measureText(word).width <= maxWidth) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else line = candidate;
      continue;
    }
    for (const character of Array.from(word)) {
      if (line && context.measureText(`${line}${character}`).width > maxWidth) {
        lines.push(line);
        line = character;
      } else line += character;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}
