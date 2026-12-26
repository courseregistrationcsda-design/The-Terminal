export type CarouselRatio = '4x5' | '3x2';
export type CarouselStage = 'Idle' | 'UploadingSlide' | 'RenderingWebP' | 'Ready' | 'ExportingBundle' | 'Error';
export type CarouselApp = { id: string; app_id: string; display_name: string; is_active: boolean };

export const CAROUSEL_PRESETS: Record<CarouselRatio, { label: string; width: number; height: number; safeWidth: number; safeHeight: number }> = {
  '4x5': { label: 'Portrait 4:5 (1080 × 1350 px)', width: 1080, height: 1350, safeWidth: 920, safeHeight: 1150 },
  '3x2': { label: 'Landscape 3:2 (1200 × 800 px)', width: 1200, height: 800, safeWidth: 1040, safeHeight: 680 },
};

export const CAROUSEL_ACCENTS = ['#B55923', '#12303C', '#285867', '#5A332F', '#06090E'];
export const ACCEPTED_SLIDE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_SLIDE_BYTES = 10 * 1024 * 1024;

export function clampInteger(value: unknown, min: number, max: number, fallback: number) {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

export function sanitizeCarouselAttribution(slideValue: unknown, totalValue: unknown, ratioValue: unknown) {
  const ratio: CarouselRatio = ratioValue === '3x2' ? '3x2' : '4x5';
  const total = ratio === '3x2' ? 3 : clampInteger(totalValue, 2, 4, 4);
  const slide = clampInteger(slideValue, 1, total, 1);
  return { slide, total, ratio };
}

export function validateSlideFile(file: Pick<File, 'type' | 'name' | 'size'>) {
  const extensionAllowed = /\.(png|jpe?g|webp)$/i.test(file.name);
  return extensionAllowed && ACCEPTED_SLIDE_TYPES.includes(file.type) && file.size <= MAX_SLIDE_BYTES;
}

export function trackingUrl(appSlug: string, slide: number, total: number, ratio: CarouselRatio, baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://theterminal-lake.vercel.app') {
  let origin = 'https://theterminal-lake.vercel.app';
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))) origin = parsed.origin;
  } catch {}
  const query = new URLSearchParams({ slide: String(slide), total: String(total), ratio });
  return `${origin}/c/${encodeURIComponent(appSlug)}?${query.toString()}`;
}

export function captionTemplate(appName: string, headline: string, url: string) {
  return `${appName}: ${headline}\n\nDiscover more and send an inquiry through our latest carousel.\n\n${url}`;
}
