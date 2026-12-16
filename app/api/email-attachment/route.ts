import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

export const runtime = 'nodejs';

function safeRefId(value: string): string {
  return value.normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'unknown';
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  }
  if (!request.headers.get('content-type')?.toLowerCase().includes('multipart/form-data')) {
    return NextResponse.json({ error: 'multipart/form-data is required.' }, { status: 400 });
  }
  let form: FormData;
  try { form = await request.formData(); }
  catch { return NextResponse.json({ error: 'Invalid multipart request.' }, { status: 400 }); }
  const file = form.get('file');
  const referenceId = String(form.get('reference_id') || '').trim();
  if (!referenceId) return NextResponse.json({ error: 'reference_id is required.' }, { status: 400 });
  if (!(file instanceof File) || file.size <= 0 || file.type !== 'image/webp') {
    return NextResponse.json({ error: 'A non-empty image/webp file is required.' }, { status: 400 });
  }
  if (file.size > 4 * 1024 * 1024) return NextResponse.json({ error: 'Image must be 4 MB or smaller.' }, { status: 413 });

  const storagePath = `email-attachments/${safeRefId(referenceId)}/${Date.now()}_${crypto.randomUUID()}.webp`;
  const { error } = await supabase.storage.from('payment-receipts').upload(storagePath, await file.arrayBuffer(), {
    contentType: 'image/webp', upsert: false,
  });
  if (error) return NextResponse.json({ error: 'Unable to store the email image.' }, { status: 500 });
  const url = supabase.storage.from('payment-receipts').getPublicUrl(storagePath).data.publicUrl;
  return NextResponse.json({ url, path: storagePath }, { status: 201 });
}
