import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { verifyActiveSession } from '@/lib/staffAuth';

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await verifyActiveSession(request);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const { id } = await context.params;
  if (!id) return NextResponse.json({ error: 'Submission id is required.' }, { status: 400 });
  const { data: submission, error: submissionError } = await supabase.from('submissions').select('id,status').eq('id', id).maybeSingle();
  if (submissionError) return NextResponse.json({ error: 'Unable to load submission.' }, { status: 500 });
  if (!submission) return NextResponse.json({ error: 'Submission not found.' }, { status: 404 });
  if (submission.status !== 'Archived') return NextResponse.json({ error: 'Only Archived submissions can be deleted.' }, { status: 400 });

  const { count, error: paymentsError } = await supabase.from('submission_payments').select('id', { count: 'exact', head: true }).eq('submission_id', id);
  if (paymentsError) return NextResponse.json({ error: 'Unable to verify confirmed payments.' }, { status: 500 });
  if ((count || 0) > 0) return NextResponse.json({ error: 'Cannot delete: this record has confirmed payment entries. Download the full .zip archive in Settings instead.' }, { status: 409 });

  const { error: emailsError } = await supabase.from('submission_emails').delete().eq('submission_id', id);
  if (emailsError) return NextResponse.json({ error: 'Unable to delete dependent email thread rows.' }, { status: 500 });
  const { error: deleteError } = await supabase.from('submissions').delete().eq('id', id);
  if (deleteError) return NextResponse.json({ error: 'Unable to delete archived submission.' }, { status: 500 });
  return NextResponse.json({ ok: true }, { status: 200 });
}
