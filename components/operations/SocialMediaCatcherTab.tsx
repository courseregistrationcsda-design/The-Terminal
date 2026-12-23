'use client';

import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';

type RegisteredApp = { id: string; app_id: string; display_name: string; is_active: boolean };
type Channel = 'Facebook' | 'Instagram' | 'TikTok' | 'Messenger';
type PosterMode = 'UploadGraphic' | 'GenerateBrandedCard';
type PreviewMode = 'FacebookFeedCard' | 'MobileForm375px';
type ActivationState = 'Checking' | 'NeedsActivation' | 'Activating' | 'Active';
const CHANNELS: Channel[] = ['Facebook', 'Instagram', 'TikTok', 'Messenger'];
const COLORS = ['#0F766E', '#1D4ED8', '#BE123C', '#6D28D9', '#0F172A'];
const SOURCE_EMAIL = 'courseregistration.csda@gmail.com';
const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://theterminal-lake.vercel.app';
const DEFAULT_SUBTITLE = 'Tap to inquire & reserve your slot • Baguio City';
const buttonBase = 'inline-flex min-h-11 items-center justify-center rounded-xl border px-3 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

export default function SocialMediaCatcherTab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [apps, setApps] = useState<RegisteredApp[]>([]);
  const [activation, setActivation] = useState<ActivationState>('Checking');
  const [appId, setAppId] = useState('');
  const [channel, setChannel] = useState<Channel>('Facebook');
  const [headline, setHeadline] = useState('');
  const [subtitle, setSubtitle] = useState(DEFAULT_SUBTITLE);
  const [posterMode, setPosterMode] = useState<PosterMode>('GenerateBrandedCard');
  const [accent, setAccent] = useState(COLORS[0]);
  const [uploadedPoster, setUploadedPoster] = useState('');
  const [previewMode, setPreviewMode] = useState<PreviewMode>('FacebookFeedCard');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch('/api/registered-apps', { credentials: 'same-origin', cache: 'no-store' });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Unable to load registered apps.');
        const activeApps = (Array.isArray(result.apps) ? result.apps : []).filter((app: RegisteredApp) => app.is_active === true);
        if (cancelled) return;
        setApps(activeApps);
        const firstId = activeApps.some((app: RegisteredApp) => app.app_id === 'social-inquiries') ? 'social-inquiries' : activeApps[0]?.app_id || '';
        setAppId(firstId);
        setActivation(activeApps.some((app: RegisteredApp) => app.app_id === 'social-inquiries') ? 'Active' : 'NeedsActivation');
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

  const selectedApp = useMemo(() => apps.find(app => app.app_id === appId), [apps, appId]);
  const displayHeadline = headline || selectedApp?.display_name || 'Social Inquiries';
  const posterUrl = posterMode === 'UploadGraphic' && uploadedPoster ? uploadedPoster : '';
  const formLink = useMemo(() => appId ? `${BASE_URL}/c/${encodeURIComponent(appId)}` : '', [appId]);

  useEffect(() => {
    if (posterMode !== 'GenerateBrandedCard') return;
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    canvas.width = 1200;
    canvas.height = 630;
    context.fillStyle = accent;
    context.fillRect(0, 0, 1200, 630);
    context.fillStyle = 'rgba(255,255,255,.12)';
    context.beginPath();
    context.arc(1050, 80, 330, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#FFFFFF';
    context.font = '700 28px Arial, sans-serif';
    context.fillText('CORDILLERA SCHOOL OF DIGITAL ARTS', 84, 110);
    context.font = '700 72px Arial, sans-serif';
    const titleWords = displayHeadline.slice(0, 90);
    const titleLines = wrapCanvasText(context, titleWords, 1000, 275);
    titleLines.slice(0, 2).forEach((line, index) => context.fillText(line, 84, 270 + index * 86));
    context.font = '400 34px Arial, sans-serif';
    wrapCanvasText(context, subtitle.slice(0, 160), 1000, 65).slice(0, 2).forEach((line, index) => context.fillText(line, 84, 475 + index * 44));
    context.font = '700 24px Arial, sans-serif';
    context.fillText('BAGUIO CITY  ·  INQUIRE TODAY', 84, 585);
  }, [accent, displayHeadline, posterMode, subtitle]);

  async function activateDoorway() {
    if (activation === 'Activating') return;
    setActivation('Activating');
    setStatus('Activating Social Inquiries…');
    try {
      const response = await fetch('/api/registered-apps', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ app_id: 'social-inquiries', display_name: 'Social Inquiries', source_email: SOURCE_EMAIL }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok && response.status !== 409) throw new Error(result.error || 'Unable to activate the doorway.');
      const refreshed = await fetch('/api/registered-apps', { credentials: 'same-origin', cache: 'no-store' });
      const refreshedResult = await refreshed.json().catch(() => ({}));
      if (!refreshed.ok) throw new Error(refreshedResult.error || 'Doorway was created but the app list could not refresh.');
      const activeApps = (Array.isArray(refreshedResult.apps) ? refreshedResult.apps : []).filter((app: RegisteredApp) => app.is_active === true);
      setApps(activeApps);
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
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !/\.(jpe?g|png|webp)$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
      setStatus('Choose a JPG, PNG, or WebP image up to 5 MB.');
      return;
    }
    setBusy(true);
    setStatus('Uploading graphic…');
    try {
      const form = new FormData();
      form.set('file', file);
      const response = await fetch('/api/upload-poster', { method: 'POST', body: form, credentials: 'same-origin' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.publicUrl !== 'string') throw new Error(result.error || 'Graphic upload failed.');
      setUploadedPoster(result.publicUrl);
      setStatus('Graphic uploaded and ready to preview.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Graphic upload failed.');
    } finally {
      setBusy(false);
    }
  }

  async function uploadGeneratedPoster() {
    const canvas = canvasRef.current;
    if (!canvas) throw new Error('Poster generator is not ready.');
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Unable to render poster image.')), 'image/webp', 0.92));
    const file = new File([blob], 'social-inquiries-card.webp', { type: 'image/webp' });
    const form = new FormData();
    form.set('file', file);
    const response = await fetch('/api/upload-poster', { method: 'POST', body: form, credentials: 'same-origin' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || typeof result.publicUrl !== 'string') throw new Error(result.error || 'Poster upload failed.');
    return result.publicUrl as string;
  }

  async function copySocialLink() {
    if (!appId || busy) return;
    setBusy(true);
    setCopied(false);
    setStatus('Preparing social card link…');
    try {
      const imageUrl = posterMode === 'GenerateBrandedCard' ? await uploadGeneratedPoster() : posterUrl;
      const params = new URLSearchParams({ channel: channel.toLowerCase(), title: displayHeadline, desc: subtitle, img: imageUrl });
      const link = `${formLink}?${params.toString()}`;
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setStatus('Social card link copied.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to copy the social card link.');
    } finally {
      setBusy(false);
    }
  }

  const cardImage = posterMode === 'GenerateBrandedCard' ? undefined : posterUrl || undefined;
  const phonePreview = <div className="mx-auto w-full max-w-[375px] overflow-hidden rounded-[2rem] border-[7px] border-[#0F172A] bg-white shadow-lg">
    <div className="h-5 bg-[#0F172A]" />
    <div className="px-5 py-6"><p className="text-center text-xs font-bold tracking-wide text-[#0F766E]">CORDILLERA SCHOOL OF DIGITAL ARTS</p><h3 className="mt-3 break-words text-center text-xl font-bold leading-tight text-[#1E293B]">{displayHeadline}</h3><p className="mt-2 break-words text-center text-sm leading-6 text-[#475569]">{subtitle}</p><p className="mx-auto mt-3 w-fit rounded-full bg-[#CCFBF1] px-3 py-1 text-xs font-bold capitalize text-[#115E59]">{channel}</p>
      <div className="mt-5 space-y-3"><div><span className="text-xs font-semibold text-[#1E293B]">Full Name *</span><div className="mt-1 h-11 rounded-lg border border-[#CBD5E1]" /></div><div className="grid grid-cols-2 gap-2"><div><span className="text-xs font-semibold text-[#1E293B]">Mobile Number</span><div className="mt-1 h-11 rounded-lg border border-[#CBD5E1]" /></div><div><span className="text-xs font-semibold text-[#1E293B]">Email Address</span><div className="mt-1 h-11 rounded-lg border border-[#CBD5E1]" /></div></div><div><span className="text-xs font-semibold text-[#1E293B]">Question / Course Interest *</span><div className="mt-1 h-20 rounded-lg border border-[#CBD5E1]" /></div><div className="flex min-h-11 items-center justify-center rounded-xl bg-[#0F766E] px-3 text-sm font-bold text-white">Send Inquiry</div></div>
    </div><div className="h-5 bg-[#0F172A]" />
  </div>;

  return <section className="grid min-w-0 grid-cols-1 gap-5 md:grid-cols-2">
    <div className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-6">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-[#0F766E]">Social publishing</p><h2 className="mt-1 text-xl font-bold text-[#1E293B]">Social Media Catcher</h2></div><span className="rounded-full bg-[#F1F5F9] px-3 py-1 text-xs font-bold text-[#334155]">{activation}</span></div>
      {activation !== 'Active' && <button type="button" disabled={activation === 'Checking' || activation === 'Activating'} onClick={() => void activateDoorway()} className="mt-5 min-h-11 w-full rounded-xl bg-[#0F766E] px-4 py-3 text-sm font-bold text-white hover:bg-[#115E59] disabled:opacity-60">{activation === 'Activating' ? 'Activating…' : 'Activate Social Inquiries Doorway'}</button>}
      <label className="mt-5 block text-sm font-semibold text-[#1E293B]">Target enrolled app<select value={appId} onChange={event => { setAppId(event.target.value); setHeadline(''); setCopied(false); }} className="mt-2 min-h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm text-[#1E293B] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20">{apps.length ? apps.map(app => <option key={app.id} value={app.app_id}>{app.display_name}</option>) : <option value="">No active enrolled apps</option>}</select></label>
      <fieldset className="mt-4"><legend className="text-sm font-semibold text-[#1E293B]">Channel</legend><div className="mt-2 grid grid-cols-2 gap-2">{CHANNELS.map(item => <button key={item} type="button" aria-pressed={channel === item} onClick={() => { setChannel(item); setCopied(false); }} className={`${buttonBase} ${channel === item ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F1F5F9]'}`}>{item}</button>)}</div></fieldset>
      <label className="mt-4 block text-sm font-semibold text-[#1E293B]">Card Headline<input maxLength={90} value={displayHeadline} onChange={event => { setHeadline(event.target.value); setCopied(false); }} className="mt-2 min-h-11 w-full rounded-xl border border-[#CBD5E1] px-3 text-sm text-[#1E293B] outline-none focus:border-[#0F766E]" /></label>
      <label className="mt-4 block text-sm font-semibold text-[#1E293B]">Card Subtitle<input maxLength={160} value={subtitle} onChange={event => { setSubtitle(event.target.value); setCopied(false); }} className="mt-2 min-h-11 w-full rounded-xl border border-[#CBD5E1] px-3 text-sm text-[#1E293B] outline-none focus:border-[#0F766E]" /></label>
      <fieldset className="mt-4"><legend className="text-sm font-semibold text-[#1E293B]">Poster mode</legend><div className="mt-2 grid grid-cols-2 gap-2"><button type="button" aria-pressed={posterMode === 'UploadGraphic'} onClick={() => setPosterMode('UploadGraphic')} className={`${buttonBase} ${posterMode === 'UploadGraphic' ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B]'}`}>Upload Graphic</button><button type="button" aria-pressed={posterMode === 'GenerateBrandedCard'} onClick={() => setPosterMode('GenerateBrandedCard')} className={`${buttonBase} ${posterMode === 'GenerateBrandedCard' ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B]'}`}>Generate Branded Card</button></div></fieldset>
      {posterMode === 'UploadGraphic' ? <label className="mt-3 block text-sm font-semibold text-[#1E293B]">Upload JPG, PNG, or WebP · max 5 MB<input type="file" accept=".webp,.png,.jpg,.jpeg,image/webp,image/png,image/jpeg" onChange={uploadFile} disabled={busy} className="mt-2 block min-h-11 w-full text-sm text-[#334155] file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-[#F1F5F9] file:px-3 file:font-semibold file:text-[#1E293B]" /></label> : <fieldset className="mt-3"><legend className="text-sm font-semibold text-[#1E293B]">Brand accent</legend><div className="mt-2 flex flex-wrap gap-2">{COLORS.map(color => <button key={color} type="button" aria-label={`Accent ${color}`} aria-pressed={accent === color} onClick={() => { setAccent(color); setCopied(false); }} className={`h-11 min-w-11 rounded-xl border-2 px-2 text-xs font-bold ${accent === color ? 'border-[#1E293B]' : 'border-white shadow ring-1 ring-[#CBD5E1]'}`} style={{ backgroundColor: color, color: '#FFFFFF' }}>{color}</button>)}</div><p className="mt-2 text-xs text-[#475569]">Generated as a crisp 1200 × 630 WebP card.</p></fieldset>}
      <label className="mt-4 block text-xs font-semibold text-[#475569]">Destination preview<input readOnly value={formLink} className="mt-1.5 min-h-11 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs text-[#334155]" /></label>
      <button type="button" disabled={!appId || busy || activation === 'Activating'} onClick={() => void copySocialLink()} className="mt-4 min-h-11 w-full rounded-xl bg-[#0F766E] px-4 py-3 text-sm font-bold text-white hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-60">{busy ? 'Preparing…' : copied ? 'Copied!' : 'Copy Social Card Link'}</button>
      <ol className="mt-4 space-y-2 text-sm leading-5 text-[#334155]"><li><strong className="text-[#0F766E]">1.</strong> Paste the link in Facebook.</li><li><strong className="text-[#0F766E]">2.</strong> Wait 2 seconds for the card preview.</li><li><strong className="text-[#0F766E]">3.</strong> Erase the URL text and post.</li></ol>
      {status && <p role="status" aria-live="polite" className="mt-4 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5 text-sm leading-5 text-[#334155]">{status}</p>}
    </div>
    <div className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap gap-2"><button type="button" aria-pressed={previewMode === 'FacebookFeedCard'} onClick={() => setPreviewMode('FacebookFeedCard')} className={`${buttonBase} ${previewMode === 'FacebookFeedCard' ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B]'}`}>Facebook Feed Card</button><button type="button" aria-pressed={previewMode === 'MobileForm375px'} onClick={() => setPreviewMode('MobileForm375px')} className={`${buttonBase} ${previewMode === 'MobileForm375px' ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B]'}`}>Mobile Form (375px)</button></div>
      {previewMode === 'FacebookFeedCard' ? <div className="mx-auto mt-5 w-full max-w-[640px] overflow-hidden rounded-xl border border-[#CBD5E1] bg-white shadow-sm"><div className="aspect-[1200/630] w-full overflow-hidden" style={{ backgroundColor: accent }}>{posterMode === 'GenerateBrandedCard' ? <canvas ref={canvasRef} width={1200} height={630} aria-label="Generated social card preview" className="h-full w-full object-cover" /> : posterUrl ? <img src={posterUrl} alt="Social card poster" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center p-5 text-center text-sm font-semibold text-white">Upload a graphic to preview it here.</div>}</div><div className="p-4"><p className="break-all text-xs font-medium uppercase tracking-wide text-[#64748B]">{new URL(BASE_URL).host}</p><h3 className="mt-1 break-words text-base font-bold text-[#1E293B]">{displayHeadline}</h3><p className="mt-1 break-words text-sm leading-5 text-[#475569]">{subtitle}</p></div></div> : phonePreview}
      <p className="mt-4 break-all text-xs text-[#475569]">{formLink}</p>
    </div>
  </section>;
}

function wrapCanvasText(context: CanvasRenderingContext2D, text: string, maxWidth: number, lineHeight: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}
