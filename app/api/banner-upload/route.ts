import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

export const runtime = 'nodejs';
export async function POST(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Image file required.' }, { status: 400 });
  if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'Image must be under 10 MB.' }, { status: 413 });
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return NextResponse.json({ error: 'Upload a PNG, JPG, JPEG, or WebP image.' }, { status: 415 });
  const bytes = Buffer.from(await file.arrayBuffer());
  let jpg = bytes;
  try {
    const sharp = (await import('sharp')).default;
    for (let width = 600; width >= 240; width -= 60) {
      jpg = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().resize({ width, withoutEnlargement: true }).jpeg({ quality: 85, mozjpeg: true }).toBuffer();
      if (jpg.byteLength <= 220 * 1024) break;
    }
  } catch (error) {
    if (file.type !== 'image/jpeg') return NextResponse.json({ error: 'Image optimizer unavailable for this image type.' }, { status: 503 });
  }
  if (jpg.byteLength > 220 * 1024) return NextResponse.json({ error: 'Optimized image is over 220 KB. Choose a smaller image.' }, { status: 413 });
  const safeName = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'ad-image';
  const path = `campaigns/${Date.now()}-${safeName}.jpg`;
  const { error } = await supabase.storage.from('banner-ads').upload(path, jpg, { contentType: 'image/jpeg', upsert: false });
  if (error) return NextResponse.json({ error: 'Unable to upload Banner image.' }, { status: 500 });
  const { data } = supabase.storage.from('banner-ads').getPublicUrl(path);
  return NextResponse.json({ url: data.publicUrl }, { status: 201 });
}
