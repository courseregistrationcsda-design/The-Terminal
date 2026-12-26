'use client';

import { useState } from 'react';
import SocialMediaCatcherTab from '@/components/operations/SocialMediaCatcherTab';
import SocialMediaPostStudio from '@/components/operations/SocialMediaPostStudio';
import type { CarouselApp } from '@/lib/socialPostCarousel';

export default function SocialPublishingWorkspace({ apps }: { apps: CarouselApp[] }) {
  const [mode, setMode] = useState<'catcher' | 'post'>('catcher');
  return <div className="min-w-0">
    <div role="group" aria-label="Social publishing mode" className="mb-4 grid grid-cols-2 gap-1 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-1">
      <button type="button" aria-pressed={mode === 'catcher'} onClick={() => setMode('catcher')} className={`min-h-[44px] rounded-[10px] px-3 text-sm font-semibold ${mode === 'catcher' ? 'bg-white text-[#0D2B3E] shadow-sm' : 'text-[#64748B]'}`}>Social Media Catcher</button>
      <button type="button" aria-pressed={mode === 'post'} onClick={() => setMode('post')} className={`min-h-[44px] rounded-[10px] px-3 text-sm font-semibold ${mode === 'post' ? 'bg-white text-[#0D2B3E] shadow-sm' : 'text-[#64748B]'}`}>Social Media Post</button>
    </div>
    <div hidden={mode !== 'catcher'}><SocialMediaCatcherTab /></div>
    <div hidden={mode !== 'post'}><SocialMediaPostStudio apps={apps} /></div>
  </div>;
}
