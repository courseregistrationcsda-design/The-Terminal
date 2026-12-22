'use client';

import { ChangeEvent, useEffect, useMemo, useState } from 'react';

type RegisteredApp = { id: string; app_id: string; display_name: string; is_active: boolean };
type BuilderState = 'Idle' | 'UploadingPoster' | 'ReadyToCopy' | 'Copied' | 'UploadError';
const CHANNELS = ['Facebook', 'Instagram', 'TikTok', 'Messenger'] as const;
const DEFAULT_POSTER = '/og-csda-default.jpg';
const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://theterminal-lake.vercel.app';

export default function SocialLinkBuilder() {
  const [apps, setApps] = useState<RegisteredApp[]>([]);
  const [appId, setAppId] = useState('');
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>('Facebook');
  const [posterUrl, setPosterUrl] = useState(DEFAULT_POSTER);
  const [state, setState] = useState<BuilderState>('Idle');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/registered-apps', { credentials: 'same-origin', cache: 'no-store' })
      .then(async response => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Unable to load enrolled apps.');
        const active = (Array.isArray(result.apps) ? result.apps : []).filter((app: RegisteredApp) => app.is_active === true);
        if (!cancelled) {
          setApps(active);
          setAppId(active[0]?.app_id || '');
        }
      })
      .catch(error => { if (!cancelled) setMessage(error instanceof Error ? error.message : 'Unable to load enrolled apps.'); });
    return () => { cancelled = true; };
  }, []);

  const selectedApp = useMemo(() => apps.find(app => app.app_id === appId), [apps, appId]);
  const cardLink = useMemo(() => {
    if (!appId) return '';
    const params = new URLSearchParams({ channel: channel.toLowerCase(), img: posterUrl.startsWith('http') ? posterUrl : `${BASE_URL}${posterUrl}` });
    return `${BASE_URL}/c/${encodeURIComponent(appId)}?${params.toString()}`;
  }, [appId, channel, posterUrl]);
  const isBusy = state === 'UploadingPoster';

  async function uploadPoster(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !/\.(jpe?g|png|webp)$/i.test(file.name)) {
      setState('UploadError');
      setMessage('Choose a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size < 1 || file.size > 5 * 1024 * 1024) {
      setState('UploadError');
      setMessage('Poster images must be 5 MB or smaller.');
      return;
    }
    setState('UploadingPoster');
    setMessage('Uploading poster…');
    try {
      const form = new FormData();
      form.set('file', file);
      const response = await fetch('/api/upload-poster', { method: 'POST', body: form, credentials: 'same-origin' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.publicUrl !== 'string') throw new Error(result.error || 'Unable to upload poster.');
      setPosterUrl(result.publicUrl);
      setState('ReadyToCopy');
      setMessage('Poster uploaded and ready to use.');
    } catch (error) {
      setState('UploadError');
      setMessage(error instanceof Error ? error.message : 'Unable to upload poster.');
    }
  }

  async function copyLink() {
    if (!cardLink || isBusy) return;
    try {
      await navigator.clipboard.writeText(cardLink);
      setState('Copied');
      setMessage('Facebook card link copied.');
    } catch {
      setMessage('Copy was blocked. Select and copy the link below.');
      setState('ReadyToCopy');
    }
  }

  const buttonClass = 'inline-flex min-h-12 items-center justify-center rounded-xl px-4 py-3 text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';
  return (
    <main className="min-h-dvh w-full overflow-x-hidden bg-[#F8FAFC] px-4 py-6 text-[#1E293B] sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-6xl">
        <header className="mb-6 sm:mb-8">
          <p className="text-xs font-bold uppercase tracking-[.16em] text-[#0F766E]">CSDA · Social publishing</p>
          <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Social Link Builder</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#475569]">Create a shareable inquiry link with a live Facebook card preview.</p>
        </header>
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <section className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-6">
            <label className="block text-sm font-semibold">Enrolled app
              <select value={appId} onChange={event => { setAppId(event.target.value); setState('ReadyToCopy'); setMessage(''); }} disabled={!apps.length || isBusy} className="mt-2 min-h-12 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 text-base outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20">
                {apps.length ? apps.map(app => <option key={app.id} value={app.app_id}>{app.display_name}</option>) : <option value="">No active enrolled apps</option>}
              </select>
            </label>
            <fieldset className="mt-6">
              <legend className="text-sm font-semibold">Share channel</legend>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {CHANNELS.map(item => <button key={item} type="button" disabled={isBusy} aria-pressed={channel === item} onClick={() => { setChannel(item); setState('ReadyToCopy'); }} className={`${buttonClass} border ${channel === item ? 'border-[#0F766E] bg-[#0F766E] text-white' : 'border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F1F5F9]'}`}>{item}</button>)}
              </div>
            </fieldset>
            <fieldset className="mt-6">
              <legend className="text-sm font-semibold">Poster image</legend>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button type="button" disabled={isBusy} onClick={() => { setPosterUrl(DEFAULT_POSTER); setState('ReadyToCopy'); setMessage('Using the default CSDA card.'); }} className={`${buttonClass} border border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F1F5F9]`}>Use default CSDA card</button>
                <label className={`${buttonClass} cursor-pointer border border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F1F5F9] ${isBusy ? 'pointer-events-none opacity-60' : ''}`}>
                  {isBusy ? 'Uploading…' : 'Upload custom poster'}
                  <input type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" disabled={isBusy} onChange={uploadPoster} className="sr-only" />
                </label>
              </div>
              <p className="mt-2 text-xs leading-5 text-[#475569]">JPG, PNG, or WebP · maximum 5 MB</p>
            </fieldset>
            {message && <p role="status" aria-live="polite" className={`mt-4 rounded-xl border px-3 py-2.5 text-sm leading-5 ${state === 'UploadError' ? 'border-red-200 bg-red-50 text-[#B91C1C]' : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#334155]'}`}>{message}</p>}
            <button type="button" disabled={!cardLink || isBusy} onClick={copyLink} className={`${buttonClass} mt-5 w-full bg-[#0F766E] text-white hover:bg-[#115E59]`}>{state === 'Copied' ? 'Copied!' : 'Copy Facebook Card Link'}</button>
            <label className="mt-4 block text-xs font-semibold text-[#475569]">Share URL
              <input readOnly value={cardLink} className="mt-1.5 min-h-12 w-full min-w-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs text-[#334155]" />
            </label>
            <ol className="mt-5 space-y-2 text-sm leading-5 text-[#334155]">
              <li><span className="font-bold text-[#0F766E]">1.</span> Paste link in Facebook</li>
              <li><span className="font-bold text-[#0F766E]">2.</span> Wait for image card</li>
              <li><span className="font-bold text-[#0F766E]">3.</span> Delete URL text &amp; post</li>
            </ol>
          </section>
          <section className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:p-6">
            <h2 className="text-sm font-bold">Live card preview</h2>
            <div className="mx-auto mt-4 w-full max-w-[640px] overflow-hidden rounded-xl border border-[#CBD5E1] bg-white shadow-sm">
              <div className="aspect-[1200/630] w-full overflow-hidden bg-[#0F766E]"><img src={posterUrl.startsWith('http') ? posterUrl : `${BASE_URL}${posterUrl}`} alt="Facebook link card poster preview" className="h-full w-full object-cover" /></div>
              <div className="p-4"><p className="truncate text-xs uppercase tracking-wide text-[#64748B]">vercel.app</p><h3 className="mt-1 break-words text-base font-bold text-[#1E293B]">{selectedApp?.display_name || 'Select an active app'}</h3><p className="mt-1 text-sm text-[#475569]">Quick inquiry · {channel}</p></div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
