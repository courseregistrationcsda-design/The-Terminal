import { createClient } from '@supabase/supabase-js';
import type { Metadata } from 'next';
import InquiryForm from './InquiryForm';

const DEFAULT_TITLE = 'Quick Inquiry | CSDA Baguio';
const DEFAULT_DESCRIPTION = 'Ask about courses and programs at Cordillera School of Digital Arts in Baguio.';
const DEFAULT_IMAGE = '/og-csda-default.jpg';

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
  searchParams: Promise<{ img?: string | string[]; poster?: string | string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const query = await searchParams;
  const app = await getApp(slug);
  const title = app?.display_name ? `${app.display_name} | CSDA Baguio` : DEFAULT_TITLE;
  const description = DEFAULT_DESCRIPTION;
  const base = publicBaseUrl();
  const path = `/c/${encodeURIComponent(slug)}`;
  const requestedImage = query.poster ?? query.img;
  const imageParam = Array.isArray(requestedImage) ? requestedImage[0] : requestedImage;
  let image = `${base}${DEFAULT_IMAGE}`;
  if (imageParam) {
    try {
      const requestedImage = new URL(imageParam);
      if (requestedImage.protocol === 'https:') image = requestedImage.toString();
    } catch {
      image = `${base}${DEFAULT_IMAGE}`;
    }
  }
  const pageUrl = `${base}${path}`;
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

export default async function InquiryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const app = await getApp(slug);
  const title = app?.display_name || 'CSDA Baguio';
  return (
    <main className="min-h-dvh w-full overflow-x-hidden bg-[#F8FAFC] px-4 py-8 text-[#1E293B] sm:px-6 sm:py-12">
      <div className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-2xl flex-col justify-center">
        <header className="mb-6 text-center sm:mb-8">
          <p className="text-sm font-bold tracking-wide text-[#0F766E]">CORDILLERA SCHOOL OF DIGITAL ARTS</p>
          <h1 className="mt-3 text-3xl font-bold leading-tight sm:text-4xl">{title}</h1>
          <p className="mx-auto mt-3 max-w-xl text-base leading-7 text-[#475569]">Ask us about courses, schedules, and enrollment. Our team will get back to you.</p>
        </header>
        <InquiryForm program={slug} />
        <footer className="mt-8 text-center text-sm font-medium text-[#475569]">Crafted by CSDA Baguio</footer>
      </div>
    </main>
  );
}
