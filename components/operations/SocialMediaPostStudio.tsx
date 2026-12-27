'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { CAROUSEL_PRESETS, type CarouselApp, type CarouselRatio, type CarouselStage, captionTemplate, trackingUrl, validateSlideFile } from '@/lib/socialPostCarousel';
import { buildSocialPostIcs, formatManilaDate, manilaIsoDate, manilaMonthGrid, manilaMonthKey, manilaMonthLabel, shiftManilaDate, shiftManilaMonth, SOCIAL_POST_STORAGE_KEY, type SocialPost, type SocialPostStatus } from '@/lib/socialPostSchedule';

type SlideAsset = { source: File; webp: Blob; ratio: CarouselRatio; preview: string };
type Props = { apps: CarouselApp[] };
type StudioView = 'Studio' | 'Repost Calendar' | 'Created Archive';
type BusyAction = 'UploadingSlide' | 'RenderingWebP' | 'ExportingBundle' | 'SavingPost' | 'LoadingPost' | 'ExportingICS' | 'UpdatingStatus' | null;
type CTAArtworkMode = 'clean' | 'standalone';
const CTA_ACCENTS = ['#B55923', '#12303C', '#0F5C6E'];

async function renderWebP(source: Blob, ratio: CarouselRatio, quality = 0.86) {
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
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('WebP conversion failed.')), 'image/webp', quality));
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

async function renderStandaloneCtaWebP(ratio: CarouselRatio, appName: string, headline: string, subtitle: string, accent: string, trackingLink: string) {
  const preset = CAROUSEL_PRESETS[ratio];
  const canvas = document.createElement('canvas');
  canvas.width = preset.width;
  canvas.height = preset.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the standalone CTA card.');
  const background = context.createLinearGradient(0, 0, canvas.width, canvas.height);
  background.addColorStop(0, '#12303C');
  background.addColorStop(1, '#0F5C6E');
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const margin = Math.round(preset.width * 0.09);
  context.fillStyle = accent;
  context.fillRect(margin, Math.round(preset.height * 0.20), Math.round(preset.width * 0.14), Math.max(8, Math.round(preset.width * 0.012)));
  context.fillStyle = '#FFFFFF';
  context.textAlign = 'left';
  context.font = `700 ${Math.round(preset.width * 0.026)}px Arial, sans-serif`;
  canvasText(context, appName.toUpperCase(), margin, Math.round(preset.height * 0.16), preset.width - margin * 2, Math.round(preset.width * 0.035), 2);
  context.font = `700 ${Math.round(preset.width * 0.068)}px Arial, sans-serif`;
  const headlineTop = Math.round(preset.height * 0.38);
  const headlineLineHeight = Math.round(preset.width * 0.062);
  const titleLines = canvasText(context, headline || 'Start your next chapter', margin, headlineTop, preset.width - margin * 2, headlineLineHeight, 2);
  context.fillStyle = '#E2E8F0';
  context.font = `400 ${Math.round(preset.width * 0.026)}px Arial, sans-serif`;
  const subtitleLineHeight = Math.round(preset.width * 0.03);
  const subtitleTop = headlineTop + titleLines * headlineLineHeight + Math.round(preset.height * 0.025);
  const subtitleLines = canvasText(context, subtitle || 'Explore programs and start your next chapter.', margin, subtitleTop, preset.width - margin * 2, subtitleLineHeight, 2);
  const pillY = Math.min(Math.round(preset.height * 0.76), subtitleTop + subtitleLines * subtitleLineHeight + Math.round(preset.height * 0.045));
  const pillWidth = Math.round(preset.width * 0.54);
  const pillHeight = Math.round(preset.height * 0.10);
  context.fillStyle = accent;
  context.beginPath();
  context.roundRect(margin, pillY, pillWidth, pillHeight, pillHeight / 2);
  context.fill();
  context.fillStyle = '#FFFFFF';
  context.textAlign = 'center';
  context.font = `700 ${Math.round(preset.width * 0.033)}px Arial, sans-serif`;
  context.fillText('Tap to Inquire', margin + pillWidth / 2, pillY + pillHeight * 0.64);
  context.textAlign = 'left';
  context.fillStyle = '#E2E8F0';
  context.font = `400 ${Math.round(preset.width * 0.020)}px Arial, sans-serif`;
  canvasText(context, trackingLink, margin, Math.round(preset.height * 0.90), preset.width - margin * 2, Math.round(preset.width * 0.027), 2);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not render the CTA card.')), 'image/webp', 0.86));
  if (blob.type !== 'image/webp') throw new Error('This browser could not export WebP images.');
  return blob;
}

async function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not prepare the archive cover.'));
    reader.onerror = () => reject(new Error('Could not prepare the archive cover.'));
    reader.readAsDataURL(blob);
  });
}

async function createCoverDataUrl(source: Blob, ratio: CarouselRatio) {
  const bitmap = await createImageBitmap(source);
  try {
    for (const width of [320, 240, 160]) {
      const height = Math.round(width * CAROUSEL_PRESETS[ratio].height / CAROUSEL_PRESETS[ratio].width);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) continue;
      context.drawImage(bitmap, 0, 0, width, height);
      for (const quality of [0.7, 0.55, 0.4]) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
        if (!blob || blob.type !== 'image/webp') continue;
        const dataUrl = await blobToDataUrl(blob);
        if (dataUrl.length <= 120 * 1024) return dataUrl;
      }
    }
  } finally { bitmap.close(); }
  throw new Error('The archive cover could not be compressed below 120 KB.');
}

function localPosts() {
  try {
    const value = localStorage.getItem(SOCIAL_POST_STORAGE_KEY);
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed as SocialPost[] : [];
  } catch { return []; }
}

function writeLocalPost(post: SocialPost) {
  const posts = localPosts();
  localStorage.setItem(SOCIAL_POST_STORAGE_KEY, JSON.stringify([post, ...posts.filter(item => item.id !== post.id)]));
}

function statusLabel(post: SocialPost, today: string) {
  if (post.status === 'Scheduled' && post.scheduled_date === today) return 'Due Today';
  return post.status;
}

function statusClasses(label: string) {
  if (label === 'Due Today') return 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]';
  if (label === 'Scheduled') return 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0F5C6E]';
  if (label === 'Posted') return 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]';
  if (label === 'Archived') return 'border-[#CBD5E1] bg-[#F1F5F9] text-[#475569]';
  return 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]';
}

function downloadIcs(post: SocialPost) {
  const ics = buildSocialPostIcs(post);
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${post.app_id}-repost-${post.scheduled_date}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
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
  const [accent, setAccent] = useState(CTA_ACCENTS[0]);
  const [ctaArtworkMode, setCtaArtworkMode] = useState<CTAArtworkMode>('standalone');
  const [assets, setAssets] = useState<Array<SlideAsset | null>>([null, null, null, null]);
  const [caption, setCaption] = useState('');
  const [stage, setStage] = useState<CarouselStage>('Idle');
  const [view, setView] = useState<StudioView>('Studio');
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [copied, setCopied] = useState(false);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [localOnly, setLocalOnly] = useState(false);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [scheduleDate, setScheduleDate] = useState(() => shiftManilaDate(manilaIsoDate(), 1));
  const [scheduleTime, setScheduleTime] = useState('09:00');
  const [calendarMonth, setCalendarMonth] = useState(() => manilaMonthKey());
  const [selectedPost, setSelectedPost] = useState<SocialPost | null>(null);
  const [cloneDate, setCloneDate] = useState(() => shiftManilaDate(manilaIsoDate(), 1));
  const [archiveStatus, setArchiveStatus] = useState<'All' | SocialPostStatus>('All');
  const [archiveApp, setArchiveApp] = useState('All');
  const currentPostIdRef = useRef<string | null>(null);
  const captionTouchedRef = useRef(false);
  const operationRef = useRef<BusyAction>(null);
  const objectUrlsRef = useRef(new Set<string>());
  const fileInputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const today = manilaIsoDate();

  const selectedApp = activeApps.find(app => app.app_id === appId);
  const ctaIndex = ctaPosition - 1;
  const preset = CAROUSEL_PRESETS[ratio];
  const trackingLink = appId ? trackingUrl(appId, ctaPosition, totalSlides, ratio, 'https://theterminal-lake.vercel.app') : '';
  const generatedCaption = captionTemplate(selectedApp?.display_name || 'CSDA', headline, trackingLink);
  const complete = assets.slice(0, totalSlides).every((asset, index) => index === ctaIndex || Boolean(asset));
  const busy = Boolean(operationRef.current);
  const visiblePosts = useMemo(() => posts
    .filter(post => archiveStatus === 'All' || post.status === archiveStatus)
    .filter(post => archiveApp === 'All' || post.app_id === archiveApp)
    .sort((a, b) => `${a.scheduled_date} ${a.scheduled_time}`.localeCompare(`${b.scheduled_date} ${b.scheduled_time}`)), [posts, archiveStatus, archiveApp]);
  const calendarDates = useMemo(() => manilaMonthGrid(calendarMonth), [calendarMonth]);
  const upcomingPosts = useMemo(() => posts.filter(post => post.status !== 'Archived' && post.scheduled_date)
    .sort((a, b) => `${a.scheduled_date} ${a.scheduled_time}`.localeCompare(`${b.scheduled_date} ${b.scheduled_time}`)), [posts]);

  useEffect(() => { if (!captionTouchedRef.current) setCaption(generatedCaption); }, [appId, ctaPosition, generatedCaption, totalSlides]);
  useEffect(() => () => { objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url)); }, []);
  useEffect(() => {
    if (!appId && activeApps[0]) setAppId(activeApps[0].app_id);
  }, [activeApps, appId]);
  useEffect(() => {
    let cancelled = false;
    async function loadInitialPosts() {
      operationRef.current = 'LoadingPost';
      setBusyAction('LoadingPost');
      try {
        if (process.env.NODE_ENV !== 'test') {
          const response = await fetch('/api/social-posts', { cache: 'no-store' });
          if (!response.ok) throw new Error('Archive service is unavailable.');
          const result = await response.json();
          const serverPosts = Array.isArray(result.posts) ? result.posts as SocialPost[] : [];
          const byId = new Map(serverPosts.map(post => [post.id, post]));
          localPosts().forEach(post => { if (!byId.has(post.id)) byId.set(post.id, post); });
          if (!cancelled) { setPosts([...byId.values()]); setLocalOnly(false); }
        } else if (!cancelled) {
          setPosts(localPosts());
          setLocalOnly(true);
        }
      } catch {
        if (!cancelled) { setPosts(localPosts()); setLocalOnly(true); setMessage('Showing this device’s saved archive; cloud sync is unavailable.'); }
      } finally {
        operationRef.current = null;
        if (!cancelled) { setBusyAction(null); setPostsLoading(false); }
      }
    }
    void loadInitialPosts();
    return () => { cancelled = true; };
  }, []);

  const setFeedback = useCallback((text: string, error = false) => {
    setMessage(text);
    setIsError(error);
  }, []);

  async function runLocked(action: Exclude<BusyAction, null>, task: () => Promise<void>) {
    if (operationRef.current) return;
    operationRef.current = action;
    setBusyAction(action);
    setFeedback('');
    try { await task(); }
    catch (caught) { setFeedback(caught instanceof Error ? caught.message : 'The action could not be completed. Please retry.', true); }
    finally { operationRef.current = null; setBusyAction(null); }
  }

  async function refreshPosts() {
    await runLocked('LoadingPost', async () => {
      setPostsLoading(true);
      try {
        const response = await fetch('/api/social-posts', { cache: 'no-store' });
        if (!response.ok) throw new Error('Archive service is unavailable.');
        const result = await response.json();
        const serverPosts = Array.isArray(result.posts) ? result.posts as SocialPost[] : [];
        const byId = new Map(serverPosts.map(post => [post.id, post]));
        localPosts().forEach(post => { if (!byId.has(post.id)) byId.set(post.id, post); });
        setPosts([...byId.values()]);
        setLocalOnly(false);
        setFeedback('Archive refreshed from the shared post library.');
      } catch {
        setPosts(localPosts());
        setLocalOnly(true);
        setFeedback('Cloud archive is unavailable; showing this device’s saved posts.', true);
      } finally { setPostsLoading(false); }
    });
  }

  async function saveRecord(post: SocialPost) {
    if (process.env.NODE_ENV !== 'test') {
      try {
        const response = await fetch('/api/social-posts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ post }) });
        if (!response.ok) {
          if (response.status < 500) throw new Error('The post metadata was rejected. Check its date, slide count, and cover.');
          throw new Error('Cloud save failed.');
        }
        const result = await response.json();
        const saved = result.post as SocialPost;
        writeLocalPost(saved);
        setPosts(current => [saved, ...current.filter(item => item.id !== saved.id)]);
        setLocalOnly(false);
        return { saved, offline: false };
      } catch (caught) {
        if (caught instanceof Error && caught.message.startsWith('The post metadata')) throw caught;
      }
    }
    writeLocalPost(post);
    setPosts(current => [post, ...current.filter(item => item.id !== post.id)]);
    setLocalOnly(true);
    return { saved: post, offline: true };
  }

  async function patchRecord(post: SocialPost, changes: Partial<Pick<SocialPost, 'status' | 'scheduled_date' | 'scheduled_time'>>) {
    if (process.env.NODE_ENV !== 'test') {
      try {
        const response = await fetch('/api/social-posts', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: post.id, ...changes }) });
        if (!response.ok) {
          if (response.status < 500) throw new Error('The post update was rejected. Check its scheduled date and time.');
          throw new Error('Cloud update failed.');
        }
        const result = await response.json();
        const updated = { ...post, ...result.post } as SocialPost;
        writeLocalPost(updated);
        setPosts(current => [updated, ...current.filter(item => item.id !== updated.id)]);
        setLocalOnly(false);
        setSelectedPost(updated);
        return { updated, offline: false };
      } catch (caught) {
        if (caught instanceof Error && caught.message.startsWith('The post update')) throw caught;
      }
    }
    const updated = { ...post, ...changes };
    writeLocalPost(updated);
    setPosts(current => [updated, ...current.filter(item => item.id !== updated.id)]);
    setLocalOnly(true);
    setSelectedPost(updated);
    return { updated, offline: true };
  }

  function makePost(status: SocialPostStatus, cover: string, id = currentPostIdRef.current || crypto.randomUUID()) {
    const existing = posts.find(post => post.id === id);
    return {
      id,
      app_id: appId,
      app_name: selectedApp?.display_name || appId,
      ratio,
      total_slides: totalSlides,
      cta_slide: ctaPosition,
      headline: headline.trim(),
      subtitle: subtitle.trim(),
      caption: caption.trim(),
      tracking_url: trackingLink,
      status,
      scheduled_date: status === 'Scheduled' ? scheduleDate : '',
      scheduled_time: status === 'Scheduled' ? scheduleTime : '',
      cover_webp_data_url: cover,
      created_at: existing?.created_at || new Date().toISOString(),
    } satisfies SocialPost;
  }

  async function uploadSlide(index: number, event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!validateSlideFile(file)) {
      setFeedback(file.size > 10 * 1024 * 1024 ? 'Images must be 10 MB or smaller.' : 'Choose a PNG, JPG, or WebP image file.', true);
      setStage('Error');
      return;
    }
    await runLocked('UploadingSlide', async () => {
      try {
        setStage('UploadingSlide');
        setBusyAction('UploadingSlide');
        setBusyAction('RenderingWebP');
        setStage('RenderingWebP');
        const webp = await renderWebP(file, ratio);
        const preview = URL.createObjectURL(file);
        const old = assets[index];
        if (old) { URL.revokeObjectURL(old.preview); objectUrlsRef.current.delete(old.preview); }
        objectUrlsRef.current.add(preview);
        setAssets(current => { const next = [...current]; next[index] = { source: file, webp, ratio, preview }; return next; });
        if (index === ctaIndex) setCtaArtworkMode('clean');
        setStage('Ready');
        setFeedback(`Slide ${index + 1} is ready. It will be cover-fitted and converted to ${preset.width} × ${preset.height} WebP for export.`);
      } catch (caught) {
        setStage('Error');
        throw caught;
      }
    });
  }

  function chooseRatio(nextRatio: CarouselRatio) {
    if (busy || nextRatio === ratio) return;
    setRatio(nextRatio);
    if (nextRatio === '3x2') {
      setTotalSlides(3);
      setActiveSlide(current => Math.min(current, 3));
      setCtaPosition(current => Math.min(current, 3));
    }
    setFeedback('Uploaded source images will be cover-fitted to the selected canvas when exported.');
    setStage(assets.some(Boolean) ? 'Ready' : 'Idle');
  }

  async function copyText(text: string, success: string) {
    if (busy || !text || !navigator.clipboard?.writeText) {
      if (!navigator.clipboard?.writeText) setFeedback('Clipboard access is unavailable in this browser.', true);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setCopiedCaption(true);
      setFeedback(success);
    } catch { setFeedback('Clipboard access is unavailable. Select the text and copy it manually.', true); }
  }

  async function exportBundle() {
    if (!complete || busy) return;
    await runLocked('ExportingBundle', async () => {
      try {
        setStage('ExportingBundle');
        for (let index = 0; index < totalSlides; index += 1) {
          const asset = assets[index];
          let blob: Blob | null = null;
          if (index === ctaIndex) {
            blob = ctaArtworkMode === 'clean' && asset
              ? asset.ratio === ratio ? asset.webp : await renderWebP(asset.source, ratio)
              : await renderStandaloneCtaWebP(ratio, selectedApp?.display_name || 'Cordillera School of Digital Arts', headline, subtitle, accent, trackingLink);
          } else if (asset) blob = asset.ratio === ratio ? asset.webp : await renderWebP(asset.source, ratio);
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
        setStage('Ready');
        setFeedback('All slides exported as sequential WebP files.');
      } catch (caught) {
        setStage('Error');
        throw caught;
      }
    });
  }

  async function savePost(status: 'Draft' | 'Scheduled') {
    if (!appId || status === 'Scheduled' && (!scheduleDate || !scheduleTime)) {
      setFeedback('Choose an enrolled app and an Asia/Manila date and time to schedule.', true);
      return;
    }
    await runLocked('SavingPost', async () => {
      const ctaAsset = assets[ctaIndex];
      const coverSource = assets.find((asset, index) => Boolean(asset) && index !== ctaIndex)?.source
        || (ctaArtworkMode === 'clean' && ctaAsset ? ctaAsset.source : await renderStandaloneCtaWebP(ratio, selectedApp?.display_name || appId, headline, subtitle, accent, trackingLink));
      const cover = await createCoverDataUrl(coverSource, ratio);
      const requestedId = currentPostIdRef.current || crypto.randomUUID();
      const { saved, offline } = await saveRecord(makePost(status, cover, requestedId));
      currentPostIdRef.current = saved.id;
      setSelectedPost(saved);
      setFeedback(offline ? 'Saved on this device; cloud sync will resume when online.' : status === 'Scheduled' ? 'Post saved to the Asia/Manila repost calendar.' : 'Post saved to the Created Archive.');
    });
  }

  function startNewPost() {
    if (busy) return;
    currentPostIdRef.current = null;
    setAssets(current => { current.forEach(asset => { if (asset) { URL.revokeObjectURL(asset.preview); objectUrlsRef.current.delete(asset.preview); } }); return [null, null, null, null]; });
    setCtaArtworkMode('standalone');
    captionTouchedRef.current = false;
    setCaption(generatedCaption);
    setStage('Idle');
    setFeedback('New carousel draft started.');
  }

  async function loadIntoStudio(post: SocialPost) {
    if (busy) return;
    await runLocked('LoadingPost', async () => {
      setAppId(post.app_id);
      setRatio(post.ratio);
      setTotalSlides(post.total_slides);
      setCtaPosition(post.cta_slide);
      setActiveSlide(1);
      setHeadline(post.headline);
      setSubtitle(post.subtitle);
      captionTouchedRef.current = true;
      setCaption(post.caption);
      setAssets(current => { current.forEach(asset => { if (asset) { URL.revokeObjectURL(asset.preview); objectUrlsRef.current.delete(asset.preview); } }); return [null, null, null, null]; });
      setCtaArtworkMode('standalone');
      setScheduleDate(post.scheduled_date || shiftManilaDate(manilaIsoDate(), 1));
      setScheduleTime(post.scheduled_time || '09:00');
      currentPostIdRef.current = post.id;
      setView('Studio');
      setSelectedPost(post);
      setStage('Idle');
      setFeedback('Saved caption, link, and layout restored. Re-upload original full-resolution slide artwork before export.');
    });
  }

  async function copyPost(post: SocialPost) {
    const text = post.caption.includes(post.tracking_url) ? post.caption.trim() : `${post.caption.trim()}\n\n${post.tracking_url}`;
    await copyText(text, 'Caption and tracking link copied.');
  }

  async function exportPostIcs(post: SocialPost) {
    if (busy) return;
    await runLocked('ExportingICS', async () => {
      downloadIcs(post);
      setFeedback(`Calendar event downloaded for ${formatManilaDate(post.scheduled_date)} (${post.scheduled_time} Asia/Manila).`);
    });
  }

  async function updateStatus(post: SocialPost, status: SocialPostStatus) {
    await runLocked('UpdatingStatus', async () => {
      const { updated, offline } = await patchRecord(post, { status });
      setFeedback(offline ? `Updated locally: ${status}.` : `Post marked ${status}.`);
      if (selectedPost?.id === updated.id) setSelectedPost(updated);
    });
  }

  async function cloneForRepost(post: SocialPost) {
    if (!cloneDate) { setFeedback('Choose a new Asia/Manila date for the repost.', true); return; }
    await runLocked('SavingPost', async () => {
      const clone: SocialPost = { ...post, id: crypto.randomUUID(), status: 'Scheduled', scheduled_date: cloneDate, scheduled_time: post.scheduled_time || '09:00', created_at: new Date().toISOString() };
      const { saved, offline } = await saveRecord(clone);
      setSelectedPost(saved);
      setFeedback(offline ? `Repost clone saved on this device for ${formatManilaDate(cloneDate)}.` : `Repost scheduled for ${formatManilaDate(cloneDate)} (${clone.scheduled_time} Asia/Manila).`);
    });
  }

  function calendarPostsForDate(date: string) {
    return posts.filter(post => post.scheduled_date === date);
  }

  const safeZoneStyle = { width: `${preset.safeWidth / preset.width * 100}%`, height: `${preset.safeHeight / preset.height * 100}%` };
  const modeStatus = busyAction === 'UploadingSlide' ? 'Uploading slide…' : busyAction === 'RenderingWebP' ? 'Rendering WebP…' : busyAction === 'ExportingBundle' ? 'Exporting slides…' : busyAction === 'SavingPost' ? 'Saving post…' : busyAction === 'LoadingPost' ? 'Loading post…' : busyAction === 'ExportingICS' ? 'Preparing calendar…' : busyAction === 'UpdatingStatus' ? 'Updating archive…' : stage === 'Error' ? 'Action needs attention' : stage === 'Ready' ? 'Ready' : 'Idle';

  const actionButtons = (post: SocialPost, inCalendar = false) => <div className="flex flex-wrap gap-2">
    <button type="button" disabled={busy} onClick={() => void copyPost(post)} className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-semibold text-[#0D2B3E]">Copy Caption + Link</button>
    <button type="button" disabled={busy || !post.scheduled_date || !post.scheduled_time} onClick={() => void exportPostIcs(post)} className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-semibold text-[#0D2B3E]">Add to Phone Calendar (.ics)</button>
    {inCalendar && post.status === 'Scheduled' && <button type="button" disabled={busy} onClick={() => void updateStatus(post, 'Posted')} className="min-h-[44px] rounded-[10px] bg-[#0F5C6E] px-3 text-sm font-bold text-white">Mark as Posted</button>}
    <button type="button" disabled={busy} onClick={() => { setSelectedPost(post); setCloneDate(shiftManilaDate(today, 1)); }} className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-semibold text-[#0D2B3E]">Clone for Repost</button>
    <button type="button" disabled={busy} onClick={() => void loadIntoStudio(post)} className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-semibold text-[#0D2B3E]">{inCalendar ? 'Open in Studio' : 'Load into Studio'}</button>
  </div>;

  const postCard = (post: SocialPost) => {
    const label = statusLabel(post, today);
    return <article key={post.id} className="grid min-w-0 gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-3 sm:grid-cols-[120px_minmax(0,1fr)] sm:p-4">
      <img src={post.cover_webp_data_url} alt={`${post.app_name} carousel cover`} className="h-32 w-full rounded-[10px] border border-[#E2E8F0] object-cover sm:h-[120px] sm:w-[120px]"/>
      <div className="min-w-0"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words text-base font-bold text-[#0D2B3E]">{post.headline || post.app_name}</h3><p className="mt-1 text-sm tabular-nums text-[#475569]">{post.app_name} · {post.ratio === '4x5' ? '4:5' : '3:2'} · <span className="tabular-nums">{post.total_slides}</span> slides · Slide <span className="tabular-nums">{post.cta_slide} of {post.total_slides}</span></p></div><span className={`rounded-md border px-2.5 py-1 text-xs font-bold tabular-nums ${statusClasses(label)}`}>{label}</span></div>
        <p className="mt-2 text-sm tabular-nums text-[#64748B]">{post.scheduled_date ? `${formatManilaDate(post.scheduled_date)} · ${post.scheduled_time} Asia/Manila` : `Created ${formatManilaDate(manilaIsoDate(new Date(post.created_at)))}`}</p>
        <div className="mt-3">{actionButtons(post)}</div>
        <button type="button" disabled={busy} onClick={() => void updateStatus(post, post.status === 'Archived' ? 'Draft' : 'Archived')} className="mt-2 min-h-[44px] rounded-[10px] px-3 text-sm font-semibold text-[#475569]">{post.status === 'Archived' ? 'Restore to Draft' : 'Archive'}</button>
      </div>
    </article>;
  };

  return <section className="grid min-w-0 grid-cols-1 items-start gap-6 social-post-grid lg:grid-cols-2">
    <div className="social-post-header col-span-full flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white px-5 py-3.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        <h1 className="text-lg font-bold text-[#0D2B3E]">Social Media Post</h1>
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#64748B]"><span>Studio Mode</span><span aria-hidden="true">·</span><span>Asia/Manila (GMT+8)</span></div>
        <span className="rounded-md bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#64748B]" aria-live="polite">{modeStatus}</span>
      </div>
      <nav aria-label="Social Media Post views" className="flex flex-wrap items-center justify-end gap-2">{(['Studio', 'Repost Calendar', 'Created Archive'] as const).map(item => <button key={item} type="button" aria-current={view === item ? 'page' : undefined} aria-pressed={view === item} disabled={busy} onClick={() => { setView(item); if (item !== 'Studio' && !posts.length) void refreshPosts(); }} className={`min-h-[44px] rounded-[10px] border px-3 text-sm font-bold ${view === item ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white' : 'border-[#CBD5E1] bg-white text-[#475569]'}`}>{item}</button>)}</nav>
    </div>
    {localOnly && <p role="status" className="social-post-full col-span-full rounded-md border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-sm text-[#0F5C6E]">Device-only fallback is active; saved posts remain available on this device.</p>}

    {view === 'Studio' && <>
      <div className="min-w-0 space-y-5 rounded-2xl border border-[#E2E8F0] bg-white p-6">
        <div><h2 className="text-lg font-bold text-[#0D2B3E]">Post Configuration</h2><p className="mt-1 text-sm text-[#64748B]">Prepare carousel artwork, CTA placement, and slide details.</p></div>
        <label className="block text-sm font-semibold text-[#0D2B3E]">Enrolled App Target<select value={appId} onChange={event => setAppId(event.target.value)} disabled={busy || activeApps.length === 0} className="mt-1.5 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base text-[#0D2B3E]">{activeApps.length ? activeApps.map(app => <option key={app.id} value={app.app_id}>{app.display_name}</option>) : <option value="">No active enrolled apps</option>}</select></label>
        <fieldset><legend className="text-sm font-semibold text-[#0D2B3E]">Canvas Aspect Ratio</legend><div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">{(['4x5', '3x2'] as const).map(item => <button key={item} type="button" aria-pressed={ratio === item} disabled={busy} onClick={() => chooseRatio(item)} className={`min-h-[44px] rounded-[10px] border px-3 py-2 text-left text-sm font-semibold tabular-nums ${ratio === item ? 'border-[#0F5C6E] bg-[#F4F8FA] text-[#0D2B3E]' : 'border-[#CBD5E1] bg-white text-[#475569]'}`}>{CAROUSEL_PRESETS[item].label}</button>)}</div></fieldset>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <fieldset><legend className="text-sm font-semibold text-[#0D2B3E]">Total Carousel Slides</legend>{ratio === '3x2' && <p className="mt-1 text-xs text-[#64748B]">Locked to 3 slides for 3:2.</p>}<div className="mt-2 flex flex-wrap gap-2">{[2, 3, 4].map(count => <button key={count} type="button" disabled={busy || ratio === '3x2' && count !== 3} aria-pressed={totalSlides === count} onClick={() => { setTotalSlides(count); setActiveSlide(current => Math.min(current, count)); setCtaPosition(current => Math.min(current, count)); }} className={`min-h-[44px] min-w-[52px] rounded-[10px] border px-4 text-sm font-semibold tabular-nums ${totalSlides === count ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white' : 'border-[#CBD5E1] bg-white text-[#475569] disabled:opacity-40'}`}>{count}</button>)}</div></fieldset>
          <div className="space-y-4">
            <label className="block text-sm font-semibold text-[#0D2B3E]">CTA Slide Assignment<select value={ctaPosition} onChange={event => { const next = Number(event.target.value); setCtaPosition(next); setActiveSlide(next); }} disabled={busy} className="mt-2 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base text-[#0D2B3E]">{Array.from({ length: totalSlides }, (_, index) => <option key={index + 1} value={index + 1}>Slide {index + 1}</option>)}</select></label>
            <fieldset><legend className="text-sm font-semibold text-[#0D2B3E]">CTA Artwork Mode</legend><div className="mt-2 grid grid-cols-1 gap-2"><button type="button" disabled={busy || !assets[ctaIndex]} aria-pressed={ctaArtworkMode === 'clean'} onClick={() => setCtaArtworkMode('clean')} className={`min-h-[44px] rounded-[10px] border px-3 py-2 text-left text-sm font-semibold ${ctaArtworkMode === 'clean' ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white' : 'border-[#CBD5E1] bg-white text-[#475569] disabled:opacity-50'}`}>Clean Uploaded Image</button><button type="button" disabled={busy} aria-pressed={ctaArtworkMode === 'standalone'} onClick={() => setCtaArtworkMode('standalone')} className={`min-h-[44px] rounded-[10px] border px-3 py-2 text-left text-sm font-semibold ${ctaArtworkMode === 'standalone' ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white' : 'border-[#CBD5E1] bg-white text-[#475569]'}`}>Standalone CSDA CTA Card</button></div></fieldset>
          </div>
        </div>
        {ctaArtworkMode === 'standalone' && <div className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"><div><h3 className="text-sm font-bold text-[#0D2B3E]">Standalone CTA Card Details</h3><p className="mt-1 text-xs leading-5 text-[#64748B]">Uploading artwork to the CTA slot automatically selects clean image mode. The uploaded slide exports without text, footer, or tint overlays.</p></div><label className="block text-sm font-semibold text-[#0D2B3E]">CTA headline<input value={headline} maxLength={100} disabled={busy} onChange={event => setHeadline(event.target.value)} className="mt-1.5 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base"/></label><label className="block text-sm font-semibold text-[#0D2B3E]">Supporting line<input value={subtitle} maxLength={180} disabled={busy} onChange={event => setSubtitle(event.target.value)} className="mt-1.5 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base"/></label><div className="flex flex-wrap gap-2">{CTA_ACCENTS.map(color => <button key={color} type="button" disabled={busy} aria-label={`Brand accent ${color}`} aria-pressed={accent === color} onClick={() => setAccent(color)} style={{ backgroundColor: color }} className={`min-h-[44px] min-w-[64px] rounded-[10px] border-2 px-2 text-xs font-semibold text-white ${accent === color ? 'border-[#0D2B3E] ring-2 ring-[#B55923]' : 'border-white ring-1 ring-[#CBD5E1]'}`}>{color}</button>)}</div></div>}
        <div><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold text-[#0D2B3E]">Slide Uploads</h3><span className="text-xs text-[#64748B]">PNG, JPG, WebP · up to 10 MB</span></div><div className="mt-3 grid grid-cols-1 gap-3.5 sm:grid-cols-2">{Array.from({ length: totalSlides }, (_, index) => { const asset = assets[index]; const isCta = index === ctaIndex; return <article key={index + 1} className={`flex min-w-0 flex-col justify-between gap-3 rounded-2xl border p-3.5 ${isCta ? 'border-[#0F5C6E] bg-[#F4F8FA]' : 'border-[#E2E8F0] bg-[#F8FAFC]'}`}><div><div className="flex flex-wrap items-center justify-between gap-1"><h4 className="text-sm font-bold text-[#0D2B3E]">Slide <span className="tabular-nums">{index + 1}</span></h4>{isCta && <span className="rounded-md bg-white px-2 py-1 text-[10px] font-bold text-[#0F5C6E]">CTA · Tap to Inquire</span>}</div><div className="mt-3 flex min-w-0 items-center gap-3"><div className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#E2E8F0]/60 ${ratio === '4x5' ? 'h-16 w-14' : 'h-14 w-20'}`}>{asset ? <img src={asset.preview} alt={`Slide ${index + 1} upload preview`} className="h-full w-full object-cover"/> : <span className="px-1 text-center text-[10px] text-[#64748B]">No file</span>}</div><div className="min-w-0 text-xs text-[#475569]"><p className="font-semibold tabular-nums">{preset.width} × {preset.height} px</p><p className="mt-1 tabular-nums">{asset ? `${(asset.webp.size / 1024).toFixed(1)} KB WebP` : 'No file chosen'}</p>{asset && <p className="mt-1 truncate" title={asset.source.name}>{asset.source.name}</p>}</div></div></div><div className="flex items-center gap-2"><input ref={element => { fileInputsRef.current[index] = element; }} type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" disabled={busy} onChange={event => void uploadSlide(index, event)} aria-label={`Upload image for slide ${index + 1}`} className="hidden"/><button type="button" disabled={busy} onClick={() => fileInputsRef.current[index]?.click()} className="min-h-[44px] flex-1 rounded-[10px] bg-[#0F5C6E] px-3 text-sm font-semibold text-white">{asset ? 'Replace' : 'Choose File'}</button><button type="button" disabled={busy || !asset} onClick={() => { const currentAsset = assets[index]; if (currentAsset) { URL.revokeObjectURL(currentAsset.preview); objectUrlsRef.current.delete(currentAsset.preview); } setAssets(current => { const next = [...current]; next[index] = null; return next; }); if (isCta) setCtaArtworkMode('standalone'); setStage('Idle'); }} className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-semibold text-[#475569] disabled:opacity-50">Remove</button></div></article>; })}</div></div>
      </div>

      <div className="min-w-0 space-y-5 rounded-2xl border border-[#E2E8F0] bg-white p-6">
        <div><h2 className="text-lg font-bold text-[#0D2B3E]">Live Preview &amp; Publishing</h2><p className="mt-1 text-sm text-[#64748B]">Review each slide and publish or schedule your carousel.</p></div>
        <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap items-center gap-2">{Array.from({ length: totalSlides }, (_, index) => <button key={index + 1} type="button" aria-pressed={activeSlide === index + 1} onClick={() => setActiveSlide(index + 1)} className={`min-h-[44px] rounded-[10px] border px-3 text-sm font-semibold ${activeSlide === index + 1 ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white' : 'border-[#CBD5E1] bg-white text-[#475569]'}`}>Slide {index + 1}{index + 1 === ctaPosition ? ' (CTA)' : ''}</button>)}</div><button type="button" aria-pressed={safeZoneVisible} onClick={() => setSafeZoneVisible(value => !value)} className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-semibold text-[#475569]">Safe Zone Guides {safeZoneVisible ? 'On' : 'Off'}</button></div>
        <div className="flex items-center justify-center rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-5"><div className={`relative mx-auto w-full overflow-hidden rounded-2xl border border-[#CBD5E1] bg-[#F4F8FA] ${ratio === '4x5' ? 'max-w-[260px] aspect-[4/5]' : 'max-w-[360px] aspect-[3/2]'}`}>
          {activeSlide === ctaPosition ? ctaArtworkMode === 'clean' && assets[ctaIndex] ? <img src={assets[ctaIndex]?.preview} alt="Clean uploaded CTA artwork preview" className="absolute inset-0 h-full w-full object-cover"/> : <div className="absolute inset-0 flex flex-col justify-between overflow-hidden p-[9%] text-white" style={{ background: 'linear-gradient(145deg,#12303C,#0F5C6E)' }}><div><div className="h-1.5 w-14 rounded-[10px]" style={{ backgroundColor: accent }} /><p className="mt-3 text-xs font-bold tracking-wide">{selectedApp?.display_name || 'Cordillera School of Digital Arts'}</p></div><div><h3 className="text-pretty text-[clamp(1.1rem,4vw,2.25rem)] font-bold leading-tight">{headline}</h3><p className="mt-2 text-sm leading-6 text-[#E2E8F0]">{subtitle}</p><p style={{ backgroundColor: accent }} className="mt-3 inline-flex min-h-[44px] items-center rounded-full px-5 text-sm font-bold text-white">Tap to Inquire</p></div><p className="break-all text-[clamp(.55rem,1.5vw,.75rem)] leading-5 text-[#E2E8F0]">{trackingLink}</p></div>
            : assets[activeSlide - 1] ? <img src={assets[activeSlide - 1]?.preview} alt={`Slide ${activeSlide} preview`} className="absolute inset-0 h-full w-full object-cover"/> : <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm font-semibold text-[#64748B]">Upload an image for Slide {activeSlide} to preview.</div>}
          {safeZoneVisible && !(activeSlide === ctaPosition && ctaArtworkMode === 'clean') && <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 border-2 border-dashed border-white/90 shadow-[0_0_0_999px_rgba(13,43,62,.12)]" style={{ ...safeZoneStyle, transform: 'translate(-50%, -50%)' }} />}
        </div></div>
        {activeSlide === ctaPosition && ctaArtworkMode === 'clean' && <p className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] p-2 text-xs text-[#15803D]">Clean CTA artwork: no text or graphic overlay is rendered in preview or export.</p>}
        <div><label htmlFor="social-post-tracking-url" className="text-sm font-semibold text-[#0D2B3E]">Tracking URL</label><div className="mt-2 flex flex-col gap-2 sm:flex-row"><input id="social-post-tracking-url" type="text" readOnly value={trackingLink} placeholder="Select an active app to create the tracking link." className="min-h-[44px] min-w-0 flex-1 rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base tabular-nums text-[#475569]"/><button type="button" disabled={!trackingLink || busy} onClick={() => void copyText(trackingLink, 'Tracking link copied.')} className="min-h-[44px] rounded-[10px] bg-[#0D2B3E] px-4 text-sm font-semibold text-white">{copied ? 'Copied' : 'Copy URL'}</button></div></div>
        <div><div className="flex flex-wrap items-center justify-between gap-2"><label htmlFor="social-post-caption" className="text-sm font-semibold text-[#0D2B3E]">Post Caption</label><div className="flex flex-wrap gap-2"><button type="button" disabled={busy || !caption.trim()} onClick={() => void copyText(caption.trim(), 'Caption copied.')} className="min-h-[44px] rounded-[10px] px-2 text-sm font-semibold text-[#0F5C6E]">{copiedCaption ? 'Copied' : 'Copy Caption'}</button><button type="button" disabled={busy} onClick={() => { captionTouchedRef.current = false; setCaption(generatedCaption); }} className="min-h-[44px] rounded-[10px] px-2 text-sm font-semibold text-[#64748B]">Reset caption</button></div></div><textarea id="social-post-caption" value={caption} disabled={busy} onChange={event => { captionTouchedRef.current = true; setCaption(event.target.value); }} rows={3} className="mt-1.5 min-h-[100px] w-full rounded-[10px] border border-[#CBD5E1] bg-white p-3 text-base text-[#0D2B3E]"/></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block text-sm font-semibold text-[#0D2B3E]">Schedule Date <span className="font-normal text-[#64748B]">(Asia/Manila)</span><input type="date" value={scheduleDate} min={today} disabled={busy} onChange={event => setScheduleDate(event.target.value)} className="mt-1.5 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base tabular-nums"/></label><label className="block text-sm font-semibold text-[#0D2B3E]">Time (PH Time)<input type="time" value={scheduleTime} disabled={busy} onChange={event => setScheduleTime(event.target.value)} className="mt-1.5 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base tabular-nums"/></label></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><button type="button" disabled={!complete || busy || !appId} onClick={() => void exportBundle()} className="min-h-[44px] rounded-[10px] bg-[#B55923] px-4 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{busyAction === 'ExportingBundle' ? 'Exporting…' : 'Download All Slides (.webp)'}</button><button type="button" disabled={!caption.trim() || !trackingLink || busy} onClick={() => void copyText(caption.includes(trackingLink) ? caption.trim() : `${caption.trim()}\n\n${trackingLink}`, 'Caption and tracking link copied.')} className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-4 py-3 text-sm font-bold text-[#0D2B3E]">{copiedCaption ? 'Copied' : 'Copy Caption + Link'}</button><button type="button" disabled={busy || !complete || !appId} onClick={() => void savePost('Draft')} className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-4 py-3 text-sm font-bold text-[#0D2B3E]">Save to Archive</button><button type="button" disabled={busy || !complete || !appId || !scheduleDate || !scheduleTime} onClick={() => void savePost('Scheduled')} className="min-h-[44px] rounded-[10px] bg-[#0F5C6E] px-4 py-3 text-sm font-bold text-white">Schedule Repost</button></div>
        <button type="button" disabled={busy} onClick={startNewPost} className="min-h-[44px] rounded-[10px] px-3 text-sm font-semibold text-[#64748B]">Start a new post</button>
      </div>
    </>}

    {view === 'Repost Calendar' && <div className="social-post-full min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[#0F5C6E]">Asia/Manila schedule</p><h2 className="mt-1 text-lg font-bold text-[#0D2B3E]">Repost Calendar</h2></div><div className="flex items-center gap-2"><button type="button" disabled={busy} aria-label="Previous month" onClick={() => setCalendarMonth(value => shiftManilaMonth(value, -1))} className="min-h-[44px] min-w-[44px] rounded-[10px] border border-[#CBD5E1] text-lg">‹</button><span className="min-w-[150px] text-center font-bold tabular-nums text-[#0D2B3E]">{manilaMonthLabel(calendarMonth)}</span><button type="button" disabled={busy} aria-label="Next month" onClick={() => setCalendarMonth(value => shiftManilaMonth(value, 1))} className="min-h-[44px] min-w-[44px] rounded-[10px] border border-[#CBD5E1] text-lg">›</button></div></div>
      <p className="mt-2 text-sm text-[#64748B]">Dates and times use Asia/Manila. Choose a post in the calendar or list to open its quick actions.</p>
      <div className="mt-4 grid grid-cols-7 gap-1 text-center text-xs font-bold text-[#64748B]">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <div key={day} className="py-2">{day}</div>)}</div>
      <div className="grid grid-cols-7 gap-1">{calendarDates.map(date => {
        const datePosts = calendarPostsForDate(date);
        const inMonth = date.slice(0, 7) === calendarMonth.slice(0, 7);
        return <div key={date} className={`min-h-[84px] min-w-0 rounded-[10px] border p-1 sm:min-h-[112px] sm:p-2 ${date === today ? 'border-[#B55923] bg-[#FFFBEB]' : 'border-[#E2E8F0] bg-white'} ${!inMonth ? 'opacity-50' : ''}`}><p className="text-right text-xs font-bold tabular-nums text-[#475569]">{Number(date.slice(-2))}</p><div className="mt-1 grid gap-1">{datePosts.slice(0, 2).map(post => <button key={post.id} type="button" disabled={busy} onClick={() => { setSelectedPost(post); setCloneDate(shiftManilaDate(today, 1)); }} className={`min-h-[44px] w-full min-w-0 truncate rounded-md border px-1 text-left text-[10px] font-bold tabular-nums sm:text-xs ${statusClasses(statusLabel(post, today))}`}>{post.scheduled_time} · {post.app_name}</button>)}{datePosts.length > 2 && <span className="text-center text-[10px] tabular-nums text-[#64748B]">+{datePosts.length - 2} more</span>}</div></div>;
      })}</div>
      {selectedPost && <section aria-label="Selected post actions" className="mt-4 rounded-2xl border border-[#CBD5E1] bg-[#F8FAFC] p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-bold text-[#0D2B3E]">{selectedPost.headline || selectedPost.app_name}</h3><p className="mt-1 text-sm tabular-nums text-[#475569]">{formatManilaDate(selectedPost.scheduled_date)} · {selectedPost.scheduled_time} · <span className="tabular-nums">Slide {selectedPost.cta_slide} of {selectedPost.total_slides}</span></p></div><button type="button" aria-label="Close post actions" onClick={() => setSelectedPost(null)} className="min-h-[44px] min-w-[44px] rounded-[10px] border border-[#CBD5E1] bg-white">×</button></div><div className="mt-3">{actionButtons(selectedPost, true)}</div><div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"><label className="text-sm font-semibold text-[#0D2B3E]">Clone date <span className="font-normal text-[#64748B]">(Asia/Manila)</span><input type="date" min={today} value={cloneDate} disabled={busy} onChange={event => setCloneDate(event.target.value)} className="mt-1 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base tabular-nums"/></label><button type="button" disabled={busy || !cloneDate} onClick={() => void cloneForRepost(selectedPost)} className="min-h-[44px] self-end rounded-[10px] bg-[#0F5C6E] px-4 text-sm font-bold text-white">Save Repost Clone</button></div></section>}
      <div className="mt-5"><h3 className="text-base font-bold text-[#0D2B3E]">Upcoming and recent posts</h3>{postsLoading ? <p className="mt-2 text-sm text-[#64748B]">Loading calendar…</p> : upcomingPosts.length ? <div className="mt-3 grid gap-3">{upcomingPosts.map(post => <article key={post.id} className="rounded-2xl border border-[#E2E8F0] bg-white p-3"><div className="flex flex-wrap items-center justify-between gap-2"><button type="button" disabled={busy} onClick={() => setSelectedPost(post)} className="min-h-[44px] text-left font-semibold text-[#0D2B3E]">{post.app_name} · {post.headline}</button><span className={`rounded-md border px-2.5 py-1 text-xs font-bold tabular-nums ${statusClasses(statusLabel(post, today))}`}>{statusLabel(post, today)}</span></div><p className="text-sm tabular-nums text-[#64748B]">{formatManilaDate(post.scheduled_date)} · {post.scheduled_time} Asia/Manila</p><div className="mt-2">{actionButtons(post, true)}</div></article>)}</div> : <p className="mt-2 rounded-[10px] bg-[#F8FAFC] p-4 text-sm text-[#64748B]">No scheduled posts yet. Save a draft or schedule a repost in Studio.</p>}</div>
    </div>}

    {view === 'Created Archive' && <div className="social-post-full min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[#0F5C6E]">Saved templates</p><h2 className="mt-1 text-lg font-bold text-[#0D2B3E]">Created Archive</h2></div><button type="button" disabled={busy} onClick={() => void refreshPosts()} className="min-h-[44px] rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-sm font-semibold text-[#0D2B3E]">Refresh archive</button></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold text-[#0D2B3E]">Status filter<select value={archiveStatus} disabled={busy} onChange={event => setArchiveStatus(event.target.value as 'All' | SocialPostStatus)} className="mt-1 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base"><option>All</option><option>Scheduled</option><option>Posted</option><option>Draft</option><option>Archived</option></select></label><label className="text-sm font-semibold text-[#0D2B3E]">Enrolled app<select value={archiveApp} disabled={busy} onChange={event => setArchiveApp(event.target.value)} className="mt-1 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base"><option value="All">All apps</option>{activeApps.map(app => <option key={app.id} value={app.app_id}>{app.display_name}</option>)}</select></label></div>
      {selectedPost && <div className="mt-3 grid gap-2 rounded-2xl border border-[#BAE6FD] bg-[#F0F9FF] p-3 sm:grid-cols-[minmax(0,1fr)_auto]"><p className="self-center text-sm font-semibold text-[#0F5C6E]">Clone “{selectedPost.headline || selectedPost.app_name}” onto another Asia/Manila date.</p><label className="text-xs font-semibold text-[#0D2B3E]">New repost date<input type="date" min={today} value={cloneDate} disabled={busy} onChange={event => setCloneDate(event.target.value)} className="mt-1 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-3 text-base tabular-nums"/></label><button type="button" disabled={busy || !cloneDate} onClick={() => void cloneForRepost(selectedPost)} className="min-h-[44px] self-end rounded-[10px] bg-[#0F5C6E] px-4 text-sm font-bold text-white">Save Repost Clone</button></div>}
      {postsLoading ? <p className="mt-4 text-sm text-[#64748B]">Loading created posts…</p> : visiblePosts.length ? <div className="mt-4 grid gap-3">{visiblePosts.map(post => postCard(post))}</div> : <p className="mt-4 rounded-[10px] bg-[#F8FAFC] p-4 text-sm text-[#64748B]">No posts match this filter. Save a draft in Studio to start your archive.</p>}
    </div>}

    {message && <p role={isError ? 'alert' : 'status'} aria-live="polite" className={`social-post-full col-span-full rounded-md border px-3 py-2.5 text-sm ${isError ? 'border-red-200 bg-red-50 text-red-800' : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'}`}>{message}</p>}
    <style jsx>{`.social-post-full { grid-column: 1 / -1; } @media (min-width: 768px) and (max-width: 1023px) and (orientation: landscape) { .social-post-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } } @media (prefers-reduced-motion: reduce) { .social-post-grid *, .social-post-grid *::before, .social-post-grid *::after { scroll-behavior: auto !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; } }`}</style>
  </section>;
}
