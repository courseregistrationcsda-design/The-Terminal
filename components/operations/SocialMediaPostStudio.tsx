'use client';

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { CAROUSEL_ACCENTS, CAROUSEL_PRESETS, type CarouselApp, type CarouselRatio, type CarouselStage, captionTemplate, trackingUrl, validateSlideFile } from '@/lib/socialPostCarousel';

type SlideAsset = { source: File; webp: Blob; preview: string };
type Props = { apps: CarouselApp[] };

async function renderWebP(source: Blob, ratio: CarouselRatio) {
  const preset = CAROUSEL_PRESETS[ratio];
  const bitmap = await createImageBitmap(source);
  const canvas = document.createElement('canvas');
  canvas.width = preset.width;
  canvas.height = preset.height;
  const context = canvas.getContext('2d');
  if (!context) { bitmap.close(); throw new Error('Could not prepare the slide canvas.'); }
  context.fillStyle = '#FFFFFF';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const scale = Math.max(canvas.width / bitmap.width, canvas.height / bitmap.height);
  const width = bitmap.width * scale;
  const height = bitmap.height * scale;
  context.drawImage(bitmap, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('WebP conversion failed.')), 'image/webp', 0.86));
  if (blob.type !== 'image/webp') throw new Error('This browser could not export WebP images.');
  return blob;
}

function canvasText(context: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines: number) {
  const words = text.trim().split(/\s+/).filter(Boolean);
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
  lines.slice(0, maxLines).forEach((value, index) => context.fillText(value, x, y + index * lineHeight, maxWidth));
  return Math.min(lines.length, maxLines);
}

async function renderCtaWebP(source: Blob | null, ratio: CarouselRatio, accent: string, headline: string, subtitle: string, slide: number, total: number) {
  const preset = CAROUSEL_PRESETS[ratio];
  const canvas = document.createElement('canvas');
  canvas.width = preset.width;
  canvas.height = preset.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the CTA slide canvas.');
  context.fillStyle = accent;
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (source) {
    const bitmap = await createImageBitmap(source);
    const scale = Math.max(canvas.width / bitmap.width, canvas.height / bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    context.drawImage(bitmap, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    bitmap.close();
    context.fillStyle = 'rgba(6,9,14,.58)';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const margin = Math.round(preset.width * 0.075);
  context.fillStyle = '#FFFFFF';
  context.font = `700 ${Math.round(preset.width * 0.026)}px Arial, sans-serif`;
  context.fillText('CORDILLERA SCHOOL OF DIGITAL ARTS', margin, Math.round(preset.height * 0.14));
  context.font = `700 ${Math.round(preset.width * 0.065)}px Arial, sans-serif`;
  const headlineLines = canvasText(context, headline || 'Start your next chapter', margin, Math.round(preset.height * 0.40), preset.width - margin * 2, Math.round(preset.width * 0.078), 3);
  context.font = `400 ${Math.round(preset.width * 0.028)}px Arial, sans-serif`;
  canvasText(context, subtitle || 'Tap the link in the caption or comment to inquire.', margin, Math.round(preset.height * 0.40) + headlineLines * Math.round(preset.width * 0.078) + 24, preset.width - margin * 2, Math.round(preset.width * 0.04), 3);
  context.fillStyle = '#FFFFFF';
  context.fillRect(0, preset.height - Math.round(preset.height * 0.12), preset.width, Math.round(preset.height * 0.12));
  context.fillStyle = '#0D2B3E';
  context.font = `700 ${Math.round(preset.width * 0.021)}px Arial, sans-serif`;
  context.textAlign = 'center';
  context.fillText(`SLIDE ${slide} OF ${total} • TAP LINK IN CAPTION OR COMMENT TO INQUIRE`, preset.width / 2, preset.height - Math.round(preset.height * 0.047), preset.width - margin);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not render the CTA slide.')), 'image/webp', 0.86));
  if (blob.type !== 'image/webp') throw new Error('This browser could not export WebP images.');
  return blob;
}

export default function SocialMediaPostStudio({ apps }: Props) {
  const activeApps = useMemo(() => apps.filter(app => app.is_active), [apps]);
  const [appId, setAppId] = useState(() => activeApps.find(app => app.app_id === 'csda-term2027')?.app_id || activeApps[0]?.app_id || '');
  const [ratio, setRatio] = useState<CarouselRatio>('4x5');
  const [totalSlides, setTotalSlides] = useState(4);
  const [ctaPosition, setCtaPosition] = useState(3);
  const [activeSlide, setActiveSlide] = useState(1);
  const [safeZoneVisible, setSafeZoneVisible] = useState(true);
  const [headline, setHeadline] = useState('Your next creative journey starts here');
  const [subtitle, setSubtitle] = useState('Explore programs at Cordillera School of Digital Arts in Baguio.');
  const [accent, setAccent] = useState(CAROUSEL_ACCENTS[0]);
  const [assets, setAssets] = useState<Array<SlideAsset | null>>([null, null, null, null]);
  const [caption, setCaption] = useState('');
  const [stage, setStage] = useState<CarouselStage>('Idle');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const operationRef = useRef<CarouselStage | null>(null);
  const objectUrlsRef = useRef(new Set<string>());
  const fileInputsRef = useRef<Array<HTMLInputElement | null>>([]);

  const selectedApp = activeApps.find(app => app.app_id === appId);
  const ctaIndex = ctaPosition - 1;
  const preset = CAROUSEL_PRESETS[ratio];
  const trackingLink = appId ? trackingUrl(appId, ctaPosition, totalSlides, ratio) : '';
  const generatedCaption = captionTemplate(selectedApp?.display_name || 'CSDA', headline, trackingLink);
  const complete = assets.slice(0, totalSlides).every((asset, index) => index === ctaIndex || Boolean(asset));
  const busy = Boolean(operationRef.current);
  const error = stage === 'Error';

  useEffect(() => { setCaption(generatedCaption); }, [appId, ctaPosition, generatedCaption, totalSlides]);
  useEffect(() => () => { objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url)); }, []);
  useEffect(() => {
    if (!appId && activeApps[0]) setAppId(activeApps[0].app_id);
  }, [activeApps, appId]);

  function enter(stageName: CarouselStage) {
    if (operationRef.current) return false;
    operationRef.current = stageName;
    setStage(stageName);
    setMessage('');
    setCopied(false);
    setCopiedCaption(false);
    return true;
  }

  function finish(next: CarouselStage) {
    operationRef.current = null;
    setStage(next);
  }

  async function uploadSlide(index: number, event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!enter('UploadingSlide')) return;
    if (!validateSlideFile(file)) {
      setMessage(file.size > 10 * 1024 * 1024 ? 'Images must be 10 MB or smaller.' : 'Choose a PNG, JPG, or WebP image file.');
      finish('Error');
      return;
    }
    try {
      setStage('RenderingWebP');
      operationRef.current = 'RenderingWebP';
      const webp = await renderWebP(file, ratio);
      const preview = URL.createObjectURL(file);
      objectUrlsRef.current.add(preview);
      setAssets(current => {
        const next = [...current];
        const previous = next[index];
        if (previous) {
          URL.revokeObjectURL(previous.preview);
          objectUrlsRef.current.delete(previous.preview);
        }
        next[index] = { source: file, webp, preview };
        return next;
      });
      setMessage(`Slide ${index + 1} converted to ${preset.width} × ${preset.height} WebP.`);
      finish('Ready');
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to convert this image. Choose another file.');
      finish('Error');
    }
  }

  function chooseRatio(nextRatio: CarouselRatio) {
    if (busy || nextRatio === ratio) return;
    setRatio(nextRatio);
    if (nextRatio === '3x2') {
      setTotalSlides(3);
      setActiveSlide(current => Math.min(current, 3));
      setCtaPosition(current => Math.min(current, 3));
    }
    setMessage('Uploaded source images will be cover-fitted to the selected canvas when exported.');
    setStage(assets.some(Boolean) ? 'Ready' : 'Idle');
  }

  async function copyText(text: string, captionCopy = false) {
    if (busy || !text || !navigator.clipboard?.writeText) {
      if (!navigator.clipboard?.writeText) setMessage('Clipboard access is unavailable in this browser.');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      if (captionCopy) setCopiedCaption(true);
      else setCopied(true);
      setMessage(captionCopy ? 'Caption and tracking link copied.' : 'Tracking link copied.');
    } catch {
      setMessage('Clipboard access is unavailable. Select the text and copy it manually.');
    }
  }

  async function exportBundle() {
    if (!complete || !enter('ExportingBundle')) return;
    try {
      for (let index = 0; index < totalSlides; index += 1) {
        const asset = assets[index];
        const blob = index === ctaIndex
          ? await renderCtaWebP(asset?.source || null, ratio, accent, headline, subtitle, index + 1, totalSlides)
          : asset ? await renderWebP(asset.source, ratio) : null;
        if (!blob) throw new Error(`Upload Slide ${index + 1} before exporting the bundle.`);
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${String(index + 1).padStart(2, '0')}-${index === ctaIndex ? 'cta-slide' : 'slide'}.webp`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      }
      setMessage('All slides exported as sequential WebP files.');
      finish('Ready');
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to export the slide bundle.');
      finish('Error');
    }
  }

  const safeZoneStyle = { width: `${preset.safeWidth / preset.width * 100}%`, height: `${preset.safeHeight / preset.height * 100}%` };
  const modeStatus = stage === 'UploadingSlide' ? 'Uploading slide…' : stage === 'RenderingWebP' ? 'Rendering WebP…' : stage === 'ExportingBundle' ? 'Exporting slides…' : stage === 'Error' ? 'Action needs attention' : stage === 'Ready' ? 'Ready' : 'Idle';

  return <section className="grid min-w-0 gap-4 social-post-grid">
    <div className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[#0F5C6E]">Carousel configuration</p><h2 className="mt-1 text-lg font-bold text-[#0D2B3E]">Social Media Post</h2></div><span className="rounded-md bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#64748B]" aria-live="polite">{modeStatus}</span></div>
      <label className="mt-4 block text-sm font-semibold text-[#0D2B3E]">Enrolled app<select value={appId} onChange={event => setAppId(event.target.value)} disabled={busy || activeApps.length === 0} className="mt-1.5 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base text-[#0D2B3E]">{activeApps.length ? activeApps.map(app => <option key={app.id} value={app.app_id}>{app.display_name}</option>) : <option value="">No active enrolled apps</option>}</select></label>
      <fieldset className="mt-4"><legend className="text-sm font-semibold text-[#0D2B3E]">Canvas format</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{(['4x5', '3x2'] as const).map(item => <button key={item} type="button" aria-pressed={ratio === item} disabled={busy} onClick={() => chooseRatio(item)} className={`min-h-[44px] rounded-[10px] border px-3 py-2 text-left text-sm font-semibold ${ratio === item ? 'border-[#0F5C6E] bg-[#F4F8FA] text-[#0D2B3E]' : 'border-[#CBD5E1] bg-white text-[#475569]'}`}>{CAROUSEL_PRESETS[item].label}</button>)}</div></fieldset>
      <fieldset className="mt-4"><legend className="flex w-full items-center justify-between gap-2 text-sm font-semibold text-[#0D2B3E]">Total slides{ratio === '3x2' && <span className="rounded-md bg-[#F8FAFC] px-2 py-1 text-xs font-medium text-[#64748B]">Locked to 3 slides for 3:2</span>}</legend><div className="mt-2 flex flex-wrap gap-2">{[2, 3, 4].map(count => <button key={count} type="button" disabled={busy || ratio === '3x2' && count !== 3} aria-pressed={totalSlides === count} onClick={() => { setTotalSlides(count); setActiveSlide(current => Math.min(current, count)); setCtaPosition(current => Math.min(current, count)); }} className={`min-h-[44px] min-w-[52px] rounded-[10px] border px-4 text-sm font-semibold tabular-nums ${totalSlides === count ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white' : 'border-[#CBD5E1] bg-white text-[#475569] disabled:opacity-40'}`}>{count}</button>)}</div></fieldset>
      <fieldset className="mt-4"><legend className="text-sm font-semibold text-[#0D2B3E]">CTA link slide position</legend><div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">{Array.from({ length: totalSlides }, (_, index) => <button key={index + 1} type="button" disabled={busy} aria-pressed={ctaPosition === index + 1} onClick={() => setCtaPosition(index + 1)} className={`min-h-[44px] rounded-[10px] border px-3 text-sm font-semibold ${ctaPosition === index + 1 ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white' : 'border-[#CBD5E1] bg-white text-[#475569]'}`}>{['1st', '2nd', '3rd', '4th'][index]}</button>)}</div></fieldset>
      <div className="mt-4 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold text-[#0D2B3E]">Slide image slots</h3><span className="text-xs text-[#64748B]">PNG, JPG, WebP · up to 10 MB</span></div><div className="mt-2 grid gap-2 sm:grid-cols-2">{Array.from({ length: totalSlides }, (_, index) => <div key={index + 1} className="flex min-w-0 items-center gap-2 rounded-[10px] border border-[#E2E8F0] bg-white p-2"><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-[#0D2B3E]">Slide <span className="tabular-nums">{index + 1}</span>{index === ctaIndex && <span className="ml-1 text-xs font-bold text-[#B55923]">(CTA)</span>}</p><p className="truncate text-xs text-[#64748B]">{assets[index]?.source.name || (index === ctaIndex ? 'Optional CTA background' : 'No image selected')}</p></div><input ref={element => { fileInputsRef.current[index] = element; }} type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" disabled={busy} onChange={event => void uploadSlide(index, event)} aria-label={`Upload image for slide ${index + 1}`} className="min-h-[44px] max-w-[145px] text-base file:min-h-[44px] file:rounded-[10px] file:border-0 file:bg-[#F4F8FA] file:px-2 file:font-semibold file:text-[#0D2B3E]"/></div>)}</div></div>
      {activeSlide === ctaPosition && <div className="mt-4 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"><h3 className="text-sm font-bold text-[#0D2B3E]">Branded CTA slide</h3><label className="mt-3 block text-sm font-semibold text-[#0D2B3E]">Headline<input value={headline} maxLength={100} disabled={busy} onChange={event => setHeadline(event.target.value)} className="mt-1.5 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base"/></label><label className="mt-3 block text-sm font-semibold text-[#0D2B3E]">Subtitle<input value={subtitle} maxLength={180} disabled={busy} onChange={event => setSubtitle(event.target.value)} className="mt-1.5 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base"/></label><fieldset className="mt-3"><legend className="text-sm font-semibold text-[#0D2B3E]">Brand accent</legend><div className="mt-2 flex flex-wrap gap-2">{CAROUSEL_ACCENTS.map(color => <button key={color} type="button" disabled={busy} aria-label={`CTA accent ${color}`} aria-pressed={accent === color} onClick={() => setAccent(color)} style={{ backgroundColor: color }} className={`min-h-[44px] min-w-[64px] rounded-[10px] border-2 px-2 text-xs font-semibold text-white ${accent === color ? 'border-[#0D2B3E] ring-2 ring-[#B55923]' : 'border-white ring-1 ring-[#CBD5E1]'}`}>{color}</button>)}</div></fieldset></div>}
    </div>
    <div className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[#0F5C6E]">Live preview</p><h2 className="mt-1 text-lg font-bold text-[#0D2B3E]">Slide <span className="tabular-nums">{activeSlide}</span> of <span className="tabular-nums">{totalSlides}</span></h2></div><button type="button" aria-pressed={safeZoneVisible} onClick={() => setSafeZoneVisible(value => !value)} className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-semibold text-[#475569]">{safeZoneVisible ? 'Hide' : 'Show'} Safe Zone Guide</button></div>
      <div className="mt-3 flex flex-wrap gap-2">{Array.from({ length: totalSlides }, (_, index) => <button key={index + 1} type="button" aria-pressed={activeSlide === index + 1} onClick={() => setActiveSlide(index + 1)} className={`min-h-[44px] rounded-[10px] border px-3 text-sm font-semibold ${activeSlide === index + 1 ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white' : 'border-[#CBD5E1] bg-white text-[#475569]'}`}>Slide {index + 1}{index + 1 === ctaPosition ? ' (CTA)' : ''}</button>)}</div>
      <div className={`relative mx-auto mt-4 w-full max-w-[460px] overflow-hidden rounded-2xl border border-[#CBD5E1] bg-[#F4F8FA] ${ratio === '4x5' ? 'aspect-[4/5]' : 'aspect-[3/2]'}`}>
        {activeSlide === ctaPosition ? <div className="absolute inset-0 flex flex-col justify-between overflow-hidden p-[7.5%] text-white" style={{ backgroundColor: accent }}>{assets[ctaIndex] && <img src={assets[ctaIndex]?.preview} alt="CTA background" className="absolute inset-0 h-full w-full object-cover opacity-50"/>}<div className="relative z-10 text-xs font-bold tracking-wide">CORDILLERA SCHOOL OF DIGITAL ARTS</div><div className="relative z-10"><h3 className="text-pretty text-[clamp(1.1rem,4vw,2.25rem)] font-bold leading-tight">{headline}</h3><p className="mt-3 text-sm leading-6">{subtitle}</p></div><div className="relative z-10 -mx-[8.1%] -mb-[8.1%] bg-white px-2 py-3 text-center text-[clamp(.55rem,1.5vw,.85rem)] font-bold text-[#0D2B3E]">SLIDE {ctaPosition} OF {totalSlides} • TAP LINK IN CAPTION OR COMMENT TO INQUIRE</div></div> : assets[activeSlide - 1] ? <img src={assets[activeSlide - 1]?.preview} alt={`Slide ${activeSlide} preview`} className="absolute inset-0 h-full w-full object-cover"/> : <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm font-semibold text-[#64748B]">Upload an image for Slide {activeSlide} to preview.</div>}
        {safeZoneVisible && <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 border-2 border-dashed border-white/90 shadow-[0_0_0_999px_rgba(13,43,62,.12)]" style={{ ...safeZoneStyle, transform: 'translate(-50%, -50%)' }} />}
      </div>
      <div className="mt-4 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold text-[#0D2B3E]">Tracking URL</h3><button type="button" disabled={!trackingLink || busy} onClick={() => void copyText(trackingLink)} aria-label="Copy tracking URL" className="min-h-[44px] min-w-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-semibold text-[#475569]">{copied ? 'Copied' : <><svg viewBox="0 0 24 24" aria-hidden="true" className="mr-1.5 inline h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>Copy link</>}</button></div><p className="mt-2 break-all rounded-[10px] border border-[#E2E8F0] bg-white p-3 text-sm text-[#475569]">{trackingLink || 'Select an active app to create the tracking link.'}</p></div>
      <div className="mt-4 flex items-center justify-between gap-2"><label htmlFor="social-post-caption" className="text-sm font-semibold text-[#0D2B3E]">Editable post caption</label><button type="button" disabled={busy} onClick={() => setCaption(generatedCaption)} className="min-h-[44px] rounded-[10px] px-2 text-xs font-semibold text-[#64748B] hover:text-[#0D2B3E]">Reset caption</button></div><textarea id="social-post-caption" value={caption} onChange={event => setCaption(event.target.value)} rows={5} className="mt-1.5 min-h-[140px] w-full rounded-[10px] border border-[#CBD5E1] bg-white p-3 text-base text-[#0D2B3E]"/>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row"><button type="button" disabled={!complete || busy} onClick={() => void exportBundle()} className="min-h-[44px] flex-1 rounded-[10px] bg-[#B55923] px-4 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{stage === 'ExportingBundle' ? 'Exporting…' : 'Download All Slides (.webp)'}</button><button type="button" disabled={!caption.trim() || !trackingLink || busy} onClick={() => void copyText(caption.includes(trackingLink) ? caption.trim() : `${caption.trim()}\n\n${trackingLink}`, true)} className="min-h-[44px] flex-1 rounded-[10px] border border-[#CBD5E1] bg-white px-4 py-3 text-sm font-bold text-[#0D2B3E]">{copiedCaption ? 'Copied' : 'Copy Caption + Link'}</button></div>
      {message && <p role={error ? 'alert' : 'status'} aria-live="polite" className={`mt-3 rounded-md border px-3 py-2.5 text-sm ${error ? 'border-red-200 bg-red-50 text-red-800' : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'}`}>{message}</p>}
    </div>
    <style jsx>{`@media (min-width: 768px) and (orientation: landscape) { .social-post-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } } @media (prefers-reduced-motion: reduce) { .social-post-grid *, .social-post-grid *::before, .social-post-grid *::after { scroll-behavior: auto !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; } }`}</style>
  </section>;
}
