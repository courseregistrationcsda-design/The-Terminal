import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { hasActiveVaultProof } from '@/lib/vaultProof';
import { verifyActiveSession } from '@/lib/staffAuth';
import sharp from 'sharp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BUCKET = 'payment-receipts';
const MAX_SELFIE_BYTES = 5 * 1024 * 1024;
const IMMUTABLE_ERROR = 'Registrar audit logs are permanent and cannot be modified or deleted.';

type VaultAction = 'VAULT_OPEN' | 'PRINT_VERSION';

function responseError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function safeSegment(value: string) {
  return value.normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'unknown';
}

async function reconcileVaultAuditRow(row: any) {
  const event = { id: row.audit_event_id, at: row.accessed_at, actorName: row.audit_actor_name, actorRole: row.audit_actor_role, action: 'note', summary: 'Registrar Note updated with verified vault access activity' };
  const { data, error } = await supabase.rpc('update_submission_with_audit', {
    p_submission_id: row.submission_id,
    p_values: { __append_registrar_note: row.audit_note_line },
    p_audit_entries: [event],
    p_actor_label: `${row.audit_actor_name} · ${row.audit_actor_role}`,
  });
  if (error) return error;
  if (!Array.isArray(data) || data.length === 0) return new Error('Submission not found while reconciling vault audit.');
  const { error: markerError } = await supabase.from('submission_vault_audits')
    .update({ audit_completed_at: new Date().toISOString() }).eq('id', row.id);
  return markerError || null;
}

export async function GET(request: NextRequest) {
  const auth = await verifyActiveSession(request);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const submissionId = request.nextUrl.searchParams.get('submissionId')?.trim();
  if (!submissionId) return responseError('submissionId is required', 400);
  const { data: pending, error: pendingError } = await supabase.from('submission_vault_audits').select('*')
    .eq('submission_id', submissionId).is('audit_completed_at', null).not('audit_event_id', 'is', null).not('audit_note_line', 'is', null).not('audit_actor_name', 'is', null).not('audit_actor_role', 'is', null)
    .order('audit_reconcile_after', { ascending: true, nullsFirst: true })
    .order('accessed_at', { ascending: true }).limit(10);
  if (pendingError) return responseError('Unable to check pending registrar audit records.', 500);
  let reconciliationPending = false;
  for (const row of pending || []) {
    const reconcileError = await reconcileVaultAuditRow(row);
    if (reconcileError) {
      reconciliationPending = true;
      console.error('Vault audit reconciliation remains pending:', reconcileError);
      await supabase.from('submission_vault_audits').update({ audit_reconcile_after: new Date().toISOString() }).eq('id', row.id);
    }
  }
  const { data, error } = await supabase.from('submission_vault_audits')
    .select('*').eq('submission_id', submissionId).order('accessed_at', { ascending: false });
  if (error) return responseError('Unable to retrieve registrar access history.', 500);
  return NextResponse.json({ audits: data ?? [], ...(reconciliationPending ? { warning: 'Some access events remain pending in the activity trail and will be retried.' } : {}) });
}

export async function POST(request: NextRequest) {
  const auth = await verifyActiveSession(request);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const contentType = request.headers.get('content-type')?.toLowerCase() || '';

  if (contentType.includes('application/json')) {
    let payload: any;
    try { payload = await request.json(); } catch { return responseError('Invalid JSON request.', 400); }
    const submission_id = typeof payload.submission_id === 'string' ? payload.submission_id.trim() : '';
    const reference_id = typeof payload.reference_id === 'string' ? payload.reference_id.trim() : '';
    const registrar_name = typeof payload.registrar_name === 'string' ? payload.registrar_name.trim() : '';
    const selfie_path = typeof payload.selfie_path === 'string' ? payload.selfie_path.trim() : '';
    const selfie_url = typeof payload.selfie_url === 'string' ? payload.selfie_url.trim() : '';
    if (!submission_id || !reference_id || registrar_name.length < 2 || !selfie_path || !selfie_url) return responseError('submission_id, reference_id, registrar_name, selfie_path, and selfie_url are required.', 400);
    const action_type = typeof payload.action_type === 'string' && payload.action_type ? payload.action_type : 'VAULT_OPEN_SESSION';
    if (action_type !== 'VAULT_OPEN_SESSION') return responseError('JSON audit events are only accepted for an existing verified vault session.', 400);
    if (!await hasActiveVaultProof(submission_id, { registrar_name, selfie_path, selfie_url })) return responseError('An active verified .webp selfie record is required for this submission.', 403);
    const accessed_at = new Date().toISOString();
    const auditLine = `[${accessed_at.slice(0, 16).replace('T', ' ')}] VAULT ACCESS (SESSION): Opened by ${registrar_name} [15m Verified Session]`;
    const { data: insertedRow, error: insertError } = await supabase.from('submission_vault_audits').insert({
      submission_id, reference_id, registrar_name, action_type: action_type === 'VAULT_OPEN_SESSION' ? 'VAULT_OPEN' : action_type, selfie_path, selfie_url,
      user_agent: request.headers.get('user-agent') || '', accessed_at,
      audit_event_id: crypto.randomUUID(), audit_note_line: auditLine,
      audit_actor_name: auth.session.fullName, audit_actor_role: auth.session.role,
    }).select('*').single();
    if (insertError || !insertedRow) return responseError('Unable to save permanent registrar access log.', 500);
    const noteError = await reconcileVaultAuditRow(insertedRow);
    if (noteError) {
      console.error('Vault access saved; submission audit append will be retried:', noteError);
      return NextResponse.json({ audit: insertedRow, warning: 'Access was recorded; its submission activity entry is pending reconciliation.' }, { status: 201 });
    }
    return NextResponse.json({ audit: insertedRow }, { status: 201 });
  }

  if (!contentType.includes('multipart/form-data')) return responseError('multipart/form-data or application/json is required.', 400);
  let form: FormData;
  try { form = await request.formData(); } catch { return responseError('Invalid multipart request.', 400); }
  const submission_id = String(form.get('submission_id') || '').trim();
  const reference_id = String(form.get('reference_id') || '').trim();
  const registrar_name = String(form.get('registrar_name') || '').trim();
  const action_type = String(form.get('action_type') || '').trim() as VaultAction;
  const selfie = form.get('selfie');
  if (!submission_id || !reference_id || registrar_name.length < 2) return responseError('submission_id, reference_id, and Registrar full name are required.', 400);
  if (action_type !== 'VAULT_OPEN' && action_type !== 'PRINT_VERSION') return responseError('Invalid action_type.', 400);
  if (!(selfie instanceof File) || selfie.size <= 0) return responseError('A registrar selfie is required.', 400);
  if (selfie.type !== 'image/webp' || !selfie.name.toLowerCase().endsWith('.webp')) return responseError('Registrar selfie must be in .webp format.', 400);
  if (selfie.size > MAX_SELFIE_BYTES) return responseError('Registrar selfie must be 5 MB or smaller.', 400);
  const selfieBytes = Buffer.from(await selfie.arrayBuffer());
  if (selfieBytes.length < 12 || selfieBytes.toString('ascii', 0, 4) !== 'RIFF' || selfieBytes.toString('ascii', 8, 12) !== 'WEBP') return responseError('Registrar selfie must be a valid WebP image.', 400);
  try {
    const metadata = await sharp(selfieBytes, { failOn: 'error' }).metadata();
    if (metadata.format !== 'webp' || !metadata.width || !metadata.height || metadata.width * metadata.height > 40_000_000) return responseError('Registrar selfie must be a valid WebP image.', 400);
  } catch { return responseError('Registrar selfie must be a valid WebP image.', 400); }

  const selfie_path = `audit-selfies/${safeSegment(reference_id)}/${Date.now()}_${crypto.randomUUID()}.webp`;
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(selfie_path, selfieBytes, { contentType: 'image/webp', upsert: false });
  if (uploadError) return responseError('Unable to store registrar selfie.', 500);
  const selfie_url = supabase.storage.from(BUCKET).getPublicUrl(selfie_path).data.publicUrl;
  const accessed_at = new Date().toISOString();
  const auditLine = `[${accessed_at.slice(0, 16).replace('T', ' ')}] VAULT ACCESS (${action_type}): Opened by ${registrar_name} [Selfie Verified]`;
  const { data: insertedRow, error: insertError } = await supabase.from('submission_vault_audits').insert({
    submission_id, reference_id, registrar_name, action_type, selfie_path, selfie_url,
    user_agent: request.headers.get('user-agent') || '', accessed_at,
    audit_event_id: crypto.randomUUID(), audit_note_line: auditLine,
    audit_actor_name: auth.session.fullName, audit_actor_role: auth.session.role,
  }).select('*').single();
  if (insertError || !insertedRow) {
    await supabase.storage.from(BUCKET).remove([selfie_path]);
    return responseError('Unable to save permanent registrar access log.', 500);
  }
  const noteError = await reconcileVaultAuditRow(insertedRow);
  if (noteError) {
    console.error('Vault access saved; submission audit append will be retried:', noteError);
    return NextResponse.json({ audit: insertedRow, warning: 'Access was recorded; its submission activity entry is pending reconciliation.' }, { status: 201 });
  }
  return NextResponse.json({ audit: insertedRow }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 }); return responseError(IMMUTABLE_ERROR, 405); }
export async function PUT(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  return responseError(IMMUTABLE_ERROR, 405);
}
export async function DELETE(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 }); return responseError(IMMUTABLE_ERROR, 405); }
