import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

export const maxDuration = 60;
const isWebp = (bytes: Buffer) => bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
const validLink = (value: unknown) => typeof value === 'string' && (!value || /^https?:\/\//i.test(value));

export async function POST(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Invalid image grid payload.' }, { status: 400 });
  let manifest: Array<{ row: number; col: number; width: number; linkUrl: string; alt?: string }>;
  try { manifest = JSON.parse(String(form.get('manifest') || '[]')); } catch { return NextResponse.json({ error: 'Invalid image grid manifest.' }, { status: 400 }); }
  const files = form.getAll('tiles').filter((item): item is File => item instanceof File);
  if (!Array.isArray(manifest) || !manifest.length || manifest.length > 324 || files.length !== manifest.length) return NextResponse.json({ error: 'Image grid must contain between 1 and 324 matching WebP tiles.' }, { status: 400 });
  if (files.reduce((sum, file) => sum + file.size, 0) > 3 * 1024 * 1024) return NextResponse.json({ error: 'Compiled grid exceeds the 3 MB total limit. Reduce the number of hotspots or use smaller artwork.' }, { status: 413 });
  const output: Array<{ row: number; col: number; width: number; src: string; linkUrl: string; alt: string }> = [];
  const storedPaths: string[] = [];
  const cleanupStoredPaths = async () => { if (storedPaths.length) await supabase.storage.from('banner-ads').remove(storedPaths); };
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index]; const tile = manifest[index];
    if (!tile || !Number.isInteger(tile.row) || tile.row < 0 || tile.row > 17 || !Number.isInteger(tile.col) || tile.col < 0 || tile.col > 17 || !Number.isInteger(tile.width) || tile.width < 1 || tile.width > 600 || !validLink(tile.linkUrl) || (tile.alt !== undefined && typeof tile.alt !== 'string')) { await cleanupStoredPaths(); return NextResponse.json({ error: 'Image grid tile metadata is invalid.' }, { status: 400 }); }
    if (file.type !== 'image/webp' || file.size < 12 || file.size > 2 * 1024 * 1024) { await cleanupStoredPaths(); return NextResponse.json({ error: 'Every grid tile must be a verified WebP image.' }, { status: 400 }); }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!isWebp(bytes)) { await cleanupStoredPaths(); return NextResponse.json({ error: 'Every grid tile must contain a valid RIFF/WEBP signature.' }, { status: 400 }); }
    const path = `campaign-grids/${Date.now()}-${crypto.randomUUID()}-${index}.webp`;
    const { error } = await supabase.storage.from('banner-ads').upload(path, bytes, { contentType: 'image/webp', upsert: false });
    if (error) { await cleanupStoredPaths(); return NextResponse.json({ error: 'Unable to store compiled image grid.' }, { status: 500 }); }
    storedPaths.push(path);
    const { data } = supabase.storage.from('banner-ads').getPublicUrl(path);
    output.push({ row: tile.row, col: tile.col, width: tile.width, src: data.publicUrl, linkUrl: tile.linkUrl, alt: tile.alt || 'Promotional artwork' });
  }
  return NextResponse.json({ tiles: output }, { status: 201 });
}


export async function DELETE(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const payload = await request.json().catch(() => null);
  const prefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/banner-ads/campaign-grids/`;
  const paths: string[] = Array.isArray(payload?.tiles) ? payload.tiles.flatMap((tile: any): string[] => {
    if (typeof tile?.src !== 'string' || !tile.src.startsWith(prefix)) return [];
    try { const path = decodeURIComponent(new URL(tile.src).pathname.split('/banner-ads/').slice(1).join('/banner-ads/')); return path.startsWith('campaign-grids/') && !path.split('/').some((part) => part === '.' || part === '..') ? [path] : []; } catch { return []; }
  }) : [];
  if (!paths.length) return NextResponse.json({ ok: true, removed: 0 });
  const { error } = await supabase.storage.from('banner-ads').remove([...new Set(paths)]);
  if (error) return NextResponse.json({ error: 'Unable to remove unclaimed compiled grid files.' }, { status: 500 });
  return NextResponse.json({ ok: true, removed: paths.length });
}
