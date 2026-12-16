import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const { id } = await context.params;
  if (!id) return NextResponse.json({ error: 'Email message id is required.' }, { status: 400 });
  const { error } = await supabase.from('submission_emails').delete().eq('id', id);
  if (error) return NextResponse.json({ error: 'Unable to delete this email message.' }, { status: 500 });
  return NextResponse.json({ ok: true }, { status: 200 });
}
