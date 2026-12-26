import { createHmac, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { Metadata } from 'next';
import InquiryForm from './InquiryForm';
import { sanitizeCarouselAttribution } from '@/lib/socialPostCarousel';

const DEFAULT_TITLE = 'Quick Inquiry | CSDA Baguio';
const DEFAULT_DESCRIPTION = 'Ask about courses and programs at Cordillera School of Digital Arts in Baguio.';
const DEFAULT_IMAGE = '/og-csda-default.jpg';

function sanitizePlainText(value: string | string[] | undefined, limit: number) {
  const input = Array.isArray(value) ? value[0] : value;
  if (!input) return '';
  return input.replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

const ALLOWED_CHANNELS = ['facebook', 'instagram', 'tiktok', 'messenger'];
function normalizeChannels(channels?: string | string[], channel?: string | string[]) {
  const raw = Array.isArray(channels) ? channels[0] : channels;
  const legacy = Array.isArray(channel) ? channel[0] : channel;
  const values = (raw || legacy || '').split(',').map(value => value.trim().toLowerCase()).filter(value => ALLOWED_CHANNELS.includes(value));
  return [...new Set(values)];
}

function verifyCardSignature(appId: string, title: string, desc: string, signature: string | string[] | undefined) {
  const suppliedValue = Array.isArray(signature) ? signature[0] : signature;
  const key = process.env.TERMINAL_SESSION_SECRET || process.env.TERMINAL_LOGIN_PASSWORD || '';
  if (!key || !suppliedValue || !/^[A-Za-z0-9_-]{22}$/.test(suppliedValue)) return false;
  try {
    const expected = createHmac('sha256', key).update(`social-card-v1\n${appId}\n${title}\n${desc}`).digest().subarray(0, 16);
    const supplied = Buffer.from(suppliedValue, 'base64url');
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  } catch {
    return false;
  }
}

async function getApp(slug: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  try {
    const client = createClient(url, key, { auth: { persistSession: false } });
    const { data } = await client.from('registered_apps').select('app_id,display_name,is_active')
      .eq('app_id', slug).eq('is_active', true).maybeSingle();
    return data;
  } catch {
    return null;
  }
}

function publicBaseUrl() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured) return 'https://theterminal-lake.vercel.app';
  try {
    const parsed = new URL(configured);
    if (parsed.protocol !== 'https:') return 'https://theterminal-lake.vercel.app';
    return parsed.origin;
  } catch {
    return 'https://theterminal-lake.vercel.app';
  }
}

export async function generateMetadata({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ img?: string | string[]; poster?: string | string[]; title?: string | string[]; desc?: string | string[]; channel?: string | string[]; channels?: string | string[]; sig?: string | string[]; slide?: string | string[]; total?: string | string[]; ratio?: string | string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const query = await searchParams;
  const attribution = query.slide === undefined ? null : sanitizeCarouselAttribution(Array.isArray(query.slide) ? query.slide[0] : query.slide, Array.isArray(query.total) ? query.total[0] : query.total, Array.isArray(query.ratio) ? query.ratio[0] : query.ratio);
  const app = await getApp(slug);
  const customTitle = sanitizePlainText(query.title, 90);
  const customDescription = sanitizePlainText(query.desc, 160);
  const signedCopy = verifyCardSignature(slug, customTitle, customDescription, query.sig);
  const title = signedCopy && customTitle ? customTitle : app?.display_name ? `${app.display_name} | CSDA Baguio` : DEFAULT_TITLE;
  const description = signedCopy && customDescription ? customDescription : DEFAULT_DESCRIPTION;
  const base = publicBaseUrl();
  const path = `/c/${encodeURIComponent(slug)}`;
  const cardParams = new URLSearchParams();
  const channels = normalizeChannels(query.channels, query.channel);
  if (attribution) {
    cardParams.set('slide', String(attribution.slide));
    cardParams.set('total', String(attribution.total));
    cardParams.set('ratio', attribution.ratio);
  }
  if (channels.length > 1) cardParams.set('channels', channels.join(','));
  else if (channels.length === 1) cardParams.set('channel', channels[0]);
  if (signedCopy) {
    cardParams.set('title', customTitle);
    cardParams.set('desc', customDescription);
    cardParams.set('sig', Array.isArray(query.sig) ? query.sig[0] : query.sig || '');
  }
  const requestedImage = query.poster ?? query.img;
  const imageParam = Array.isArray(requestedImage) ? requestedImage[0] : requestedImage;
  let image = attribution
    ? `${base}${path}/carousel-og?${new URLSearchParams({ slide: String(attribution.slide), total: String(attribution.total), ratio: attribution.ratio }).toString()}`
    : `${base}${DEFAULT_IMAGE}`;
  if (imageParam && !attribution) {
    try {
      const requestedImage = new URL(imageParam);
      if (requestedImage.protocol === 'https:') {
        image = requestedImage.toString();
        cardParams.set('img', image);
      }
    } catch {
      image = `${base}${DEFAULT_IMAGE}`;
    }
  }
  const pageUrl = `${base}${path}${cardParams.size ? `?${cardParams.toString()}` : ''}`;
  return {
    title,
    description,
    openGraph: {
      type: 'website',
      title,
      description,
      url: pageUrl,
      images: [{ url: image, width: 1200, height: 630, alt: title }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}

export default async function InquiryPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ title?: string | string[]; desc?: string | string[]; channel?: string | string[]; channels?: string | string[]; sig?: string | string[]; slide?: string | string[]; total?: string | string[]; ratio?: string | string[] }> }) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const attribution = query.slide === undefined ? null : sanitizeCarouselAttribution(Array.isArray(query.slide) ? query.slide[0] : query.slide, Array.isArray(query.total) ? query.total[0] : query.total, Array.isArray(query.ratio) ? query.ratio[0] : query.ratio);
  const app = await getApp(slug);
  const customTitle = sanitizePlainText(query.title, 90);
  const customDescription = sanitizePlainText(query.desc, 160);
  const signedCopy = verifyCardSignature(slug, customTitle, customDescription, query.sig);
  const title = signedCopy && customTitle ? customTitle : app?.display_name || 'CSDA Baguio';
  const description = signedCopy && customDescription ? customDescription : DEFAULT_DESCRIPTION;
  const channels = normalizeChannels(query.channels, query.channel);
  return (
    <main className="min-h-dvh w-full overflow-x-hidden bg-[#F4F8FA] px-4 py-8 text-[#475569] sm:px-6 sm:py-12">
      <div className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-2xl flex-col justify-center">
        <header className="mb-6 text-center sm:mb-8">
          <p className="text-sm font-bold tracking-wide text-[#0F5C6E]">CORDILLERA SCHOOL OF DIGITAL ARTS</p>
          <h1 className="mt-3 text-3xl font-bold leading-tight text-[#0D2B3E] sm:text-4xl">{title}</h1>
          <p className="mx-auto mt-3 max-w-xl break-words text-base leading-7 text-[#475569]">{description}</p>{channels.length > 0 && <div className="mx-auto mt-3 flex flex-wrap justify-center gap-2">{channels.map(channel => <span key={channel} className="rounded-md bg-[#CCFBF1] px-3 py-1 text-xs font-bold capitalize text-[#115E59]">{channel}</span>)}</div>}{attribution && <div className="mx-auto mt-3 flex justify-center"><span className="rounded-md bg-[#0F5C6E] px-3 py-1 text-xs font-bold text-white">Slide {attribution.slide} of {attribution.total}</span></div>}
        </header>
        <InquiryForm program={slug} channels={channels.join(',')} carousel={attribution || undefined} />
        <footer className="mt-8 text-center text-sm font-medium text-[#475569]">Crafted by CSDA Baguio</footer>
      </div>
    </main>
  );
}
