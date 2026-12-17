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
  let webp: Buffer;
  try {
    const sharp = (await import('sharp')).default;
    webp = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 600, withoutEnlargement: true }).webp({ quality: 86, effort: 6, smartSubsample: true }).toBuffer();
  } catch {
    return NextResponse.json({ error: 'Image optimization failed. Choose a valid PNG, JPG, or WebP image.' }, { status: 415 });
  }
  const safeBaseName = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'ad-image';
  const path = `campaigns/${Date.now()}-${safeBaseName}.webp`;
  const { error } = await supabase.storage.from('banner-ads').upload(path, webp, { contentType: 'image/webp', upsert: false });
  if (error) return NextResponse.json({ error: 'Unable to upload Banner image.' }, { status: 500 });
  const { data } = supabase.storage.from('banner-ads').getPublicUrl(path);
  return NextResponse.json({ url: data.publicUrl, format: 'webp', sizeBytes: webp.byteLength }, { status: 201 });
}
