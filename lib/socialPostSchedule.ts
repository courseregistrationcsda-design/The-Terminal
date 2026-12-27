import type { CarouselRatio } from '@/lib/socialPostCarousel';

export type SocialPostStatus = 'Draft' | 'Scheduled' | 'Posted' | 'Archived';

export type SocialPost = {
  id: string;
  app_id: string;
  app_name: string;
  ratio: CarouselRatio;
  total_slides: number;
  cta_slide: number;
  headline: string;
  subtitle: string;
  caption: string;
  tracking_url: string;
  status: SocialPostStatus;
  scheduled_date: string;
  scheduled_time: string;
  cover_webp_data_url: string;
  created_at: string;
};

export const SOCIAL_POST_STORAGE_KEY = 'csda-social-posts-v1';
export const MANILA_TIME_ZONE = 'Asia/Manila';

export function manilaIsoDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find(part => part.type === 'year')?.value || '1970';
  const month = parts.find(part => part.type === 'month')?.value || '01';
  const day = parts.find(part => part.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

export function shiftManilaDate(isoDate: string, dayOffset: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return manilaIsoDate();
  const [year, month, day] = isoDate.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day, 12));
  if (manilaIsoDate(parsed) !== isoDate) return manilaIsoDate();
  const shifted = new Date(Date.UTC(year, month - 1, day + dayOffset, 12));
  return manilaIsoDate(shifted);
}

export function manilaMonthKey(date = new Date()) {
  const iso = manilaIsoDate(date);
  return `${iso.slice(0, 7)}-01`;
}

export function shiftManilaMonth(monthDate: string, monthOffset: number) {
  const [year, month] = monthDate.slice(0, 7).split('-').map(Number);
  return manilaIsoDate(new Date(Date.UTC(year, month - 1 + monthOffset, 1, 12))).slice(0, 7) + '-01';
}

export function manilaMonthGrid(monthDate: string) {
  const [year, month] = monthDate.slice(0, 7).split('-').map(Number);
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1, 12)).getUTCDay();
  const mondayOffset = (firstWeekday + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => {
    const day = 1 - mondayOffset + index;
    return manilaIsoDate(new Date(Date.UTC(year, month - 1, day, 12)));
  });
}

export function formatManilaDate(isoDate: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return 'No date set';
  const parsed = new Date(`${isoDate}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== isoDate) return 'No date set';
  return new Intl.DateTimeFormat('en-PH', { ...options, timeZone: MANILA_TIME_ZONE }).format(parsed);
}

export function manilaMonthLabel(monthDate: string) {
  return formatManilaDate(`${monthDate.slice(0, 7)}-01`, { month: 'long', year: 'numeric' });
}

function escapeIcsText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function foldIcsLine(line: string) {
  const encoder = new TextEncoder();
  const segments: string[] = [];
  let segment = '';
  let byteLength = 0;
  for (const character of line) {
    const characterBytes = encoder.encode(character).length;
    if (byteLength + characterBytes > 75) {
      segments.push(segment);
      segment = ` ${character}`;
      byteLength = 1 + characterBytes;
    } else {
      segment += character;
      byteLength += characterBytes;
    }
  }
  segments.push(segment);
  return segments.join('\r\n');
}

export function buildSocialPostIcs(post: SocialPost, now = new Date()) {
  const parsedDate = new Date(`${post.scheduled_date}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(post.scheduled_date) || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== post.scheduled_date || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(post.scheduled_time)) {
    throw new Error('Choose a valid Asia/Manila date and time before exporting the calendar event.');
  }
  let trackingUrl: URL;
  try { trackingUrl = new URL(post.tracking_url); }
  catch { throw new Error('The saved tracking link is invalid.'); }
  if (trackingUrl.protocol !== 'https:' && trackingUrl.protocol !== 'http:') throw new Error('The saved tracking link is invalid.');
  const localDateTime = `${post.scheduled_date.replace(/-/g, '')}T${post.scheduled_time.replace(':', '')}00`;
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const description = `${post.app_name} · ${post.ratio === '4x5' ? '4:5' : '3:2'} carousel · Slide ${post.cta_slide} of ${post.total_slides}\n${post.caption}\n${post.tracking_url}`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CSDA//Social Post Repost Calendar//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-TIMEZONE:Asia/Manila',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Manila',
    'X-LIC-LOCATION:Asia/Manila',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'TZNAME:PHT',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${post.id}@social-posts.csda`,
    `DTSTAMP:${stamp}`,
    `DTSTART;TZID=Asia/Manila:${localDateTime}`,
    `SUMMARY:${escapeIcsText(`Repost: ${post.app_name} — ${post.headline}`)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    `URL:${trackingUrl.toString()}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Scheduled CSDA social post is due',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
