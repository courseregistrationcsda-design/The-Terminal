import { createElement } from 'react';
import { ImageResponse } from 'next/og';
import { sanitizeCarouselAttribution } from '@/lib/socialPostCarousel';

export const runtime = 'edge';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const attribution = sanitizeCarouselAttribution(url.searchParams.get('slide'), url.searchParams.get('total'), url.searchParams.get('ratio'));
  const ratioLabel = attribution.ratio === '3x2' ? 'LANDSCAPE 3:2' : 'PORTRAIT 4:5';
  return new ImageResponse(
    createElement('div', { style: { display: 'flex', width: '100%', height: '100%', background: '#12303C', color: '#FFFFFF', padding: '64px', flexDirection: 'column', justifyContent: 'space-between', fontFamily: 'Arial, sans-serif' } },
      createElement('div', { style: { display: 'flex', fontSize: 26, fontWeight: 700, letterSpacing: 2 } }, 'CORDILLERA SCHOOL OF DIGITAL ARTS'),
      createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 18 } },
        createElement('div', { style: { display: 'flex', fontSize: 62, fontWeight: 800 } }, `Slide ${attribution.slide} of ${attribution.total}`),
        createElement('div', { style: { display: 'flex', fontSize: 30, color: '#DDE8EC' } }, `${ratioLabel} · TAP LINK IN CAPTION OR COMMENT TO INQUIRE`),
      ),
      createElement('div', { style: { display: 'flex', height: 12, borderRadius: 8, background: '#B55923', width: '100%' } }),
    ),
    { width: 1200, height: 630 },
  );
}
