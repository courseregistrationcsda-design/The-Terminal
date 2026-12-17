import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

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
  const safeBaseName = file.name.replace(/\.webp$/i, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'ad-image';
  const path = `campaigns/${Date.now()}-${safeBaseName}.webp`;
  const { error } = await supabase.storage.from('banner-ads').upload(path, imageBuffer, { contentType: 'image/webp', upsert: true });
  if (error) return NextResponse.json({ error: `Banner image upload failed: ${error.message || 'Supabase Storage rejected the file.'}` }, { status: 502 });
  const { data } = supabase.storage.from('banner-ads').getPublicUrl(path);
  return NextResponse.json({ url: data.publicUrl }, { status: 201 });
}
