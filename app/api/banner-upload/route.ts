import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';

const webpSignatureMatches = (bytes: Buffer) => bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
export const runtime = 'nodejs';
export async function POST(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Only verified .webp images are accepted.' }, { status: 400 });
  const webpName = file.name.toLowerCase().endsWith('.webp');
  if (file.type !== 'image/webp' || !webpName || file.size < 12 || file.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'Only verified .webp images are accepted.' }, { status: 400 });
  const imageBuffer = Buffer.from(await file.arrayBuffer());
  if (!webpSignatureMatches(imageBuffer)) return NextResponse.json({ error: 'Only verified .webp images are accepted.' }, { status: 400 });
  try { const image = sharp(imageBuffer, { failOn: 'error' }); const metadata = await image.metadata(); if (metadata.format !== 'webp' || !metadata.width || !metadata.height || metadata.width * metadata.height > 40000000) return NextResponse.json({ error: 'The uploaded file is not a complete, supported WebP image.' }, { status: 400 }); await image.stats(); } catch { return NextResponse.json({ error: 'The uploaded file is not a complete, supported WebP image.' }, { status: 400 }); }
  const safeBaseName = file.name.replace(/\.webp$/i, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'ad-image';
  const path = `campaigns/${Date.now()}-${randomUUID()}-${safeBaseName}.webp`;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const storageKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !storageKey) return NextResponse.json({ error: 'Banner image upload failed: Supabase Storage credentials are not configured.' }, { status: 500 });
  const storage = createClient(supabaseUrl, storageKey, { auth: { persistSession: false, autoRefreshToken: false } }).storage;
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const { data: bucket, error: lookupError } = await storage.getBucket('banner-ads');
    if (lookupError || !bucket) {
      const { error: createError } = await storage.createBucket('banner-ads', { public: true });
      if (createError && !/already exists|duplicate/i.test(createError.message || '')) return NextResponse.json({ error: `Banner image upload failed: ${createError.message || 'Could not ensure storage bucket.'}` }, { status: 502 });
    }
  }
  const { error } = await storage.from('banner-ads').upload(path, imageBuffer, { contentType: 'image/webp', upsert: true });
  if (error) return NextResponse.json({ error: `Banner image upload failed: ${error.message || 'Supabase Storage rejected the file.'}` }, { status: 502 });
  const { data } = storage.from('banner-ads').getPublicUrl(path);
  return NextResponse.json({ url: data.publicUrl }, { status: 201 });
}
