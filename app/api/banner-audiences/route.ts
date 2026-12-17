import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const errorResponse = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return errorResponse('Unauthorized — registrar login required.', 401);
  const detailId = request.nextUrl.searchParams.get('id')?.trim();
  if (detailId) {
    const { data: audience, error: audienceError } = await supabase.from('banner_audiences').select('*').eq('id', detailId).maybeSingle();
    if (audienceError || !audience) return errorResponse('Audience not found.', 404);
    const contacts: Array<{id:string;name:string|null;email:string;unsubscribed:boolean}> = [];
    for (let offset = 0; ; offset += 1000) {
      const { data: page, error: contactsError } = await supabase.from('banner_contacts').select('id,name,email,unsubscribed').eq('audience_id', detailId).order('created_at', { ascending: true }).order('id', { ascending: true }).range(offset, offset + 999);
      if (contactsError) return errorResponse('Unable to load audience contacts.', 500);
      contacts.push(...(page || []));
      if (!page || page.length < 1000) break;
    }
    return NextResponse.json({ audience: { ...audience, contact_count: (contacts || []).filter((contact) => !contact.unsubscribed).length, valid_row_count: (contacts || []).length }, contacts: (contacts || []).map((contact) => ({ name: contact.name || 'Friend', email: contact.email, status: contact.unsubscribed ? 'Unsubscribed' : 'Active' })) });
  }
  const { data, error } = await supabase.from('banner_audiences').select('*').order('created_at', { ascending: false });
  if (error) return errorResponse('Unable to load Banner audiences.', 500);
  const audienceResults = await Promise.all((data || []).map(async (audience) => {
    const [{ count, error: countError }, { data: sampleContacts, error: sampleError }] = await Promise.all([
      supabase.from('banner_contacts').select('id', { count: 'exact', head: true }).eq('audience_id', audience.id).eq('unsubscribed', false),
      supabase.from('banner_contacts').select('name,email').eq('audience_id', audience.id).eq('unsubscribed', false).order('created_at', { ascending: true }).limit(5),
    ]);
    return { audience, count, sampleContacts, hasError: Boolean(countError || sampleError) };
  }));
  if (audienceResults.some((result) => result.hasError)) return errorResponse('Unable to load Banner audience counts.', 500);
  const audiences = audienceResults.map(({ audience, count, sampleContacts }) => ({ ...audience, contact_count: count || 0, skipped_count: Number(audience.skipped_count || 0), detected_columns: audience.detected_columns || [], sample_contacts: (sampleContacts || []).map((contact) => ({ name: contact.name || 'Friend', email: contact.email })) }));
  return NextResponse.json({ audiences });
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return errorResponse('Unauthorized — registrar login required.', 401);
  let payload: any;
  try { payload = await request.json(); } catch { return errorResponse('Invalid JSON payload.'); }
  const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
  if (!name) return errorResponse('Audience name is required.');
  if (!Array.isArray(payload.contacts)) return errorResponse('contacts must be an array.');
  const deduped = new Map<string, { name: string; email: string }>();
  let skippedDuplicates = 0;
  for (const contact of payload.contacts) {
    const email = typeof contact?.email === 'string' ? contact.email.trim().toLowerCase() : '';
    if (!emailPattern.test(email)) { skippedDuplicates += 1; continue; }
    if (deduped.has(email)) { skippedDuplicates += 1; continue; }
    deduped.set(email, { name: typeof contact.name === 'string' && contact.name.trim() ? contact.name.trim() : 'Friend', email });
  }
  const skippedInvalid = Math.max(0, Math.floor(Number(payload.skippedInvalidCount ?? payload.skipped_count) || 0));
  const totalSkipped = skippedDuplicates + skippedInvalid;
  const { data: audience, error: audienceError } = await supabase.from('banner_audiences').insert({ name, description: typeof payload.description === 'string' ? payload.description.trim() || null : null, skipped_count: totalSkipped, detected_columns: Array.isArray(payload.detected_columns) ? payload.detected_columns.filter((column: unknown) => typeof column === 'string').slice(0, 100) : [] }).select('*').single();
  if (audienceError || !audience) return errorResponse('Unable to create Banner audience.', 500);
  const contacts = [...deduped.values()].map((contact) => ({ ...contact, audience_id: audience.id }));
  const { error: contactsError } = contacts.length ? await supabase.from('banner_contacts').insert(contacts) : { error: null };
  if (contactsError) { await supabase.from('banner_audiences').delete().eq('id', audience.id); return errorResponse('Unable to import Banner audience contacts.', 500); }
  const { data: updated, error: updateError } = await supabase.from('banner_audiences').update({ contact_count: contacts.length }).eq('id', audience.id).select('*').single();
  if (updateError || !updated) return errorResponse('Audience imported but its contact count could not be updated.', 500);
  return NextResponse.json({ audience: updated, importedCount: contacts.length, skippedDuplicates, skippedInvalid, totalSkipped }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return errorResponse('Unauthorized — registrar login required.', 401);
  const id = request.nextUrl.searchParams.get('id')?.trim();
  if (!id) return errorResponse('Audience id is required.');
  const { error } = await supabase.from('banner_audiences').delete().eq('id', id);
  if (error) return errorResponse('Unable to delete Banner audience.', 500);
  return NextResponse.json({ ok: true });
}
