import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { hasActiveVaultProof } from '@/lib/vaultProof';
import { verifyActiveSession } from '@/lib/staffAuth';
export const dynamic = 'force-dynamic';
function createAuditEntry(actor: { actorName: string; actorRole: string }, action: string, summary: string) {
  return { id: crypto.randomUUID(), at: new Date().toISOString(), actorName: actor.actorName, actorRole: actor.actorRole, action, summary };
}
async function reconcilePendingEmailAudits(submissionIds: string[]) {
  if (!submissionIds.length) return;
  const { data: pending, error } = await supabase.from('submission_email_send_attempts')
    .select('submission_id,idempotency_key,actor_name,actor_role,email_subject,sent_at')
    .in('submission_id', submissionIds).eq('state', 'sent')
    .not('sent_at', 'is', null).is('audit_completed_at', null)
    .order('sent_at', { ascending: true }).limit(10);
  if (error) { console.error('Pending email audit read failed:', error); return; }
  for (const message of pending || []) {
    if (!message.idempotency_key || !message.sent_at) continue;
    const actorName = message.actor_name || 'Unknown staff';
    const actorRole = message.actor_role || 'Unknown role';
    const entry = { id: message.idempotency_key, at: message.sent_at, actorName, actorRole, action: 'email', summary: `Sent email reply: "${String(message.email_subject || '').slice(0, 250)}"` };
    const { error: auditError } = await supabase.rpc('update_submission_with_audit', {
      p_submission_id: message.submission_id, p_values: {}, p_audit_entries: [entry],
      p_actor_label: `${actorName} · ${actorRole}`,
    });
    if (auditError) { console.error('Pending email audit append failed:', auditError); continue; }
    const { error: markerError } = await supabase.from('submission_email_send_attempts')
      .update({ audit_completed_at: new Date().toISOString() }).eq('idempotency_key', message.idempotency_key);
    if (markerError) console.error('Pending email audit completion marker failed:', markerError);
  }
}
export async function GET(req: NextRequest) {
  const auth = await verifyActiveSession(req);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 }); const table = req.nextUrl.searchParams.get('table') || 'submissions'; const app = req.nextUrl.searchParams.get('app');
 if (!['submissions','banners','terminal_settings'].includes(table)) return NextResponse.json({error:'Invalid table'}, {status:400});
 let query = supabase.from(table).select('*').order('created_at',{ascending:false}); if (table==='submissions' && app && app!=='all') query=query.eq('app_id',app);
 try {
  const {data,error}=await query;
  if(error){if(table==='banners'||table==='terminal_settings')return NextResponse.json({data:[]});return NextResponse.json({error:error.message},{status:500})}
  if (table === 'submissions' && Array.isArray(data)) {
    await reconcilePendingEmailAudits(data.map((row: any) => String(row.id)));
    let refreshed = supabase.from('submissions').select('*').order('created_at', { ascending: false });
    if (app && app !== 'all') refreshed = refreshed.eq('app_id', app);
    const result = await refreshed;
    return NextResponse.json(result.error ? data : result.data);
  }
  return NextResponse.json(data);
 } catch (error) {
  if(table==='banners'||table==='terminal_settings')return NextResponse.json({data:[]});
  return NextResponse.json({error:error instanceof Error?error.message:'Unable to load data.'},{status:500});
 }
}
export async function PATCH(req:NextRequest){
  const auth = await verifyActiveSession(req);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  const actor = { actorName: auth.session.fullName, actorRole: auth.session.role };
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const body=await req.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body))return NextResponse.json({error:'Invalid request body.'},{status:400});
  const {table,id,registrar_name,selfie_path,selfie_url,registrar_notes_base,...values}=body;
  if(!['submissions','banners','terminal_settings'].includes(table))return NextResponse.json({error:'Invalid table'},{status:400});
  if(table==='submissions'){
    const verificationNote=typeof values.registrar_notes==='string'&&/\b(?:CALL VERIFIED|PROMO APPROVED|PROMO REVERTED|SEAT LOCKED):/i.test(values.registrar_notes);
    const verificationStatus=typeof values.status==='string'&&['called','confirmed'].includes(values.status.toLowerCase());
    const payload=values.raw_payload&&typeof values.raw_payload==='object'?values.raw_payload as Record<string,unknown>:null;
    const promoVerification=Boolean(payload&&['approved','reverted','verified'].includes(String(payload.promo_status||'').toLowerCase()));
    if(verificationNote||verificationStatus||promoVerification){
      const proof={registrar_name,selfie_path,selfie_url};
      if(!await hasActiveVaultProof(String(id||''),proof))return NextResponse.json({error:'A valid active registrar selfie verification is required for this enrollment update.'},{status:403});
    }
  }
  if (table === 'submissions') {
    if (!id) return NextResponse.json({ error: 'Submission id is required.' }, { status: 400 });
    if ('audit_log' in values || 'last_updated_by' in values || 'id' in values) return NextResponse.json({ error: 'Audit fields cannot be supplied by the client.' }, { status: 400 });
    if ('status' in values && (typeof values.status !== 'string' || !['New', 'Called', 'Confirmed', 'Archived'].includes(values.status))) {
      return NextResponse.json({ error: 'Invalid submission status.' }, { status: 400 });
    }
    if ('registrar_notes' in values && values.registrar_notes !== null && typeof values.registrar_notes !== 'string') {
      return NextResponse.json({ error: 'Registrar Notes must be text or null.' }, { status: 400 });
    }
    if ('registrar_notes' in values && registrar_notes_base !== null && typeof registrar_notes_base !== 'string') {
      return NextResponse.json({ error: 'Registrar Notes base must be text or null.' }, { status: 400 });
    }
    const verificationNote=typeof values.registrar_notes==='string'&&/\b(?:CALL VERIFIED|PROMO APPROVED|PROMO REVERTED|SEAT LOCKED):/i.test(values.registrar_notes);
    const verificationStatus=typeof values.status==='string'&&['Called','Confirmed'].includes(values.status);
    const payload=values.raw_payload&&typeof values.raw_payload==='object'?values.raw_payload as Record<string,unknown>:null;
    const promoVerification=Boolean(payload&&['approved','reverted','verified'].includes(String(payload.promo_status||'').toLowerCase()));
    if(verificationNote||verificationStatus||promoVerification){
      const proof={registrar_name,selfie_path,selfie_url};
      if(!await hasActiveVaultProof(String(id),proof))return NextResponse.json({error:'A valid active registrar selfie verification is required for this enrollment update.'},{status:403});
    }
    const events = [];
    if ('status' in values) events.push(createAuditEntry(actor, 'status', ''));
    if ('registrar_notes' in values) events.push(createAuditEntry(actor, 'note', ''));
    if (events.length) {
      const { data, error } = await supabase.rpc('update_submission_with_audit', {
        p_submission_id: id,
        p_values: { ...values, __expected_registrar_notes: registrar_notes_base ?? null },
        p_audit_entries: events,
        p_actor_label: `${actor.actorName} · ${actor.actorRole}`,
      });
      if (error) return NextResponse.json({ error: error.message }, { status: error.message.includes('changed concurrently') ? 409 : 500 });
      if (!data?.length) return NextResponse.json({ error: 'Submission not found.' }, { status: 404 });
      return NextResponse.json(data);
    }
  }
  let q:any=supabase.from(table).update(values); if(id)q=q.eq('id',id); const {data,error}=await q.select(); if(error)return NextResponse.json({error:error.message},{status:500}); return NextResponse.json(data);
}
export async function POST(req:NextRequest){
  const auth = await verifyActiveSession(req);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });const body=await req.json(); const table=body.table; if(!['banners','terminal_settings'].includes(table))return NextResponse.json({error:'Invalid table'},{status:400}); const {table:_,...values}=body; const {data,error}=await supabase.from(table).insert(values).select(); if(error)return NextResponse.json({error:error.message},{status:500});return NextResponse.json(data);}
export async function DELETE(req:NextRequest){
  const auth = await verifyActiveSession(req);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });const id=req.nextUrl.searchParams.get('id');const {error}=await supabase.from('banners').delete().eq('id',id);return NextResponse.json({ok:!error,error:error?.message});}
