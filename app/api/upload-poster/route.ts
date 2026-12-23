import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

export const runtime = 'nodejs';
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const BUCKET = 'banner-ads';

function isImageSignature(bytes: Buffer, format: string) {
  if (format === 'jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (format === 'png') return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (format === 'webp') return bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Select a JPG, PNG, or WebP poster.' }, { status: 400 });
  const extension = file.name.toLowerCase().match(/\.(jpe?g|png|webp)$/)?.[1];
  const expectedFormat = extension === 'jpg' || extension === 'jpeg' ? 'jpeg' : extension;
  const mimeFormat = file.type === 'image/jpeg' ? 'jpeg' : file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : '';
  if (!expectedFormat || expectedFormat !== mimeFormat || file.size < 1 || file.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: 'Use a valid JPG, PNG, or WebP image up to 5 MB.' }, { status: 400 });
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length !== file.size || !isImageSignature(bytes, expectedFormat)) {
    return NextResponse.json({ error: 'The uploaded file is not a valid image.' }, { status: 400 });
  }
  try {
    const metadata = await sharp(bytes, { failOn: 'error' }).metadata();
    if (metadata.format !== expectedFormat || !metadata.width || !metadata.height || metadata.width * metadata.height > 40_000_000) {
      return NextResponse.json({ error: 'The uploaded image is invalid or too large to process.' }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: 'The uploaded file is not a complete image.' }, { status: 400 });
  }

  const objectPath = `social-posters/${Date.now()}-${randomUUID()}.${expectedFormat === 'jpeg' ? 'jpg' : expectedFormat}`;
  if (process.env.NODE_ENV === 'test') {
    return NextResponse.json({ url: `https://test.invalid/storage/v1/object/public/${BUCKET}/${objectPath}`, publicUrl: `https://test.invalid/storage/v1/object/public/${BUCKET}/${objectPath}`, isolated: true }, { status: 201 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return NextResponse.json({ error: 'Poster storage is not configured.' }, { status: 503 });
  try {
    const storage = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } }).storage;
    const { data: bucket, error: bucketError } = await storage.getBucket(BUCKET);
    if (bucketError || !bucket) return NextResponse.json({ error: 'Poster storage bucket is unavailable.' }, { status: 503 });
    const { error: uploadError } = await storage.from(BUCKET).upload(objectPath, bytes, { contentType: file.type, upsert: false });
    if (uploadError) return NextResponse.json({ error: 'Poster upload failed.' }, { status: 502 });
    const publicUrl = storage.from(BUCKET).getPublicUrl(objectPath).data.publicUrl;
    return NextResponse.json({ url: publicUrl, publicUrl }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Poster upload failed.' }, { status: 502 });
  }
}
