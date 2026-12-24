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
  const { data: recoveries, error: recoveryError } = await supabase.from('submission_email_send_attempts')
    .select('idempotency_key,outbound_payload,message_id,sent_at,actor_name,actor_role,email_subject,recipient_email,submission_id')
    .in('submission_id', submissionIds)
    .or('and(state.eq.sent,outbound_payload.not.is.null),and(state.eq.sending,message_id.not.is.null),and(state.eq.sent,message_id.not.is.null)')
    .order('updated_at', { ascending: true }).limit(10);
  if (recoveryError) { console.error('Outbound email recovery read failed:', recoveryError); return; }
  for (const recovery of recoveries || []) {
    const payload = (recovery.outbound_payload as any) || {
      thread: { submission_id: recovery.submission_id, direction: 'outbound', sender_email: 'courseregistration.csda@gmail.com', recipient_email: recovery.recipient_email, subject: recovery.email_subject, body: '', message_id: recovery.message_id, sent_at: recovery.sent_at || new Date().toISOString(), audit_entry_id: recovery.idempotency_key, audit_actor_name: recovery.actor_name || 'Unknown staff', audit_actor_role: recovery.actor_role || 'Unknown role', audit_completed_at: null },
      auditEntry: { id: recovery.idempotency_key, at: recovery.sent_at, actorName: recovery.actor_name || 'Unknown staff', actorRole: recovery.actor_role || 'Unknown role', action: 'email', summary: `Sent email reply: \"${String(recovery.email_subject || '').slice(0, 220)}\"` },
    };
    payload.thread.message_id = recovery.message_id || payload.thread.message_id;
    payload.thread.sent_at = recovery.sent_at || payload.thread.sent_at;
    const thread = payload?.thread;
    const event = payload?.auditEntry;
    if (!thread || !event || !event.id) continue;
    const { error: threadError } = await supabase.from('submission_emails')
      .upsert(thread, { onConflict: 'audit_entry_id' }).select('id').maybeSingle();
    if (threadError) {
      console.error('Outbound email thread recovery failed:', threadError);
      await supabase.from('submission_email_send_attempts').update({ updated_at: new Date().toISOString() }).eq('idempotency_key', recovery.idempotency_key);
      continue;
    }
    const { data: auditData, error: auditError } = await supabase.rpc('update_submission_with_audit', {
      p_submission_id: thread.submission_id, p_values: {}, p_audit_entries: [event],
      p_actor_label: `${event.actorName} · ${event.actorRole}`,
    });
    if (auditError || !Array.isArray(auditData) || auditData.length === 0) {
      console.error('Outbound email audit recovery remains pending:', auditError || 'Submission not found.');
      await supabase.from('submission_email_send_attempts').update({ updated_at: new Date().toISOString() }).eq('idempotency_key', recovery.idempotency_key);
      continue;
    }
    const { error: markerError } = await supabase.from('submission_emails')
      .update({ audit_completed_at: new Date().toISOString() }).eq('audit_entry_id', event.id);
    if (markerError) {
      console.error('Outbound email completion marker remains pending:', markerError);
      await supabase.from('submission_email_send_attempts').update({ updated_at: new Date().toISOString() }).eq('idempotency_key', recovery.idempotency_key);
      continue;
    }
    const { error: finishError } = await supabase.rpc('finish_submission_email_send', {
      p_idempotency_key: recovery.idempotency_key,
      p_state: 'sent',
      p_response: { messageId: thread.message_id, subject: thread.subject },
      p_sent_at: thread.sent_at,
      p_message_id: thread.message_id,
    });
    if (finishError) { console.error('Outbound email send-state recovery remains pending:', finishError); continue; }
    const { error: clearError } = await supabase.from('submission_email_send_attempts')
      .update({ outbound_payload: null, updated_at: new Date().toISOString() }).eq('idempotency_key', recovery.idempotency_key);
    if (clearError) console.error('Outbound email recovery payload cleanup failed:', clearError);
  }
  const { data: pending, error } = await supabase.from('submission_emails')
    .select('id,submission_id,audit_entry_id,audit_actor_name,audit_actor_role,subject,sent_at')
    .in('submission_id', submissionIds).eq('direction', 'outbound')
    .is('audit_completed_at', null)
    .order('audit_reconcile_after', { ascending: true, nullsFirst: true })
    .order('sent_at', { ascending: true }).limit(10);
  if (error) { console.error('Pending email audit read failed:', error); return; }
  for (const message of pending || []) {
    const auditEntryId = message.audit_entry_id || message.id;
    const actorName = message.audit_actor_name || 'Unknown staff';
    const actorRole = message.audit_actor_role || 'Unknown role';
    const entry = { id: auditEntryId, at: message.sent_at || new Date().toISOString(), actorName, actorRole, action: 'email', summary: `Sent email reply: "${String(message.subject || '').slice(0, 220)}"`.slice(0, 240) };
    const { data, error: auditError } = await supabase.rpc('update_submission_with_audit', {
      p_submission_id: message.submission_id, p_values: {}, p_audit_entries: [entry],
      p_actor_label: `${actorName} · ${actorRole}`,
    });
    if (auditError || !Array.isArray(data) || data.length === 0) {
      console.error('Pending email audit append failed:', auditError || 'Submission not found.');
      await supabase.from('submission_emails').update({ audit_reconcile_after: new Date().toISOString() }).eq('id', message.id);
      continue;
    }
    const { error: markerError } = await supabase.from('submission_emails')
      .update({ audit_completed_at: new Date().toISOString(), audit_entry_id: auditEntryId }).eq('id', message.id);
    if (markerError) {
      console.error('Pending email audit completion marker failed:', markerError);
      await supabase.from('submission_emails').update({ audit_reconcile_after: new Date().toISOString() }).eq('id', message.id);
    }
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
  const {table,id,registrar_name,selfie_path,selfie_url,expected_registrar_notes,append_registrar_note,...values}=body;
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
    if ('status' in values && (typeof values.status !== 'string' || !['New', 'Called', 'Confirmed', 'Replied', 'Archived'].includes(values.status))) {
      return NextResponse.json({ error: 'Invalid submission status.' }, { status: 400 });
    }
    if ('registrar_notes' in values && values.registrar_notes !== null && typeof values.registrar_notes !== 'string') {
      return NextResponse.json({ error: 'Registrar Notes must be text or null.' }, { status: 400 });
    }
    if (append_registrar_note !== undefined && (typeof append_registrar_note !== 'string' || 'registrar_notes' in values)) {
      return NextResponse.json({ error: 'A Registrar Note append must be text and cannot replace the full note.' }, { status: 400 });
    }
    if ('registrar_notes' in values && expected_registrar_notes !== null && typeof expected_registrar_notes !== 'string') {
      return NextResponse.json({ error: 'Expected Registrar Notes must be text or null.' }, { status: 400 });
    }
    if ('registrar_notes' in values && !Object.prototype.hasOwnProperty.call(body, 'expected_registrar_notes')) {
      return NextResponse.json({ error: 'Refresh the submission before saving Registrar Notes.' }, { status: 400 });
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
    if ('registrar_notes' in values || typeof append_registrar_note === 'string') events.push(createAuditEntry(actor, 'note', ''));
    if (events.length) {
      const auditedValues = { ...values, ...(Object.prototype.hasOwnProperty.call(body, 'expected_registrar_notes') ? { __expected_registrar_notes: expected_registrar_notes } : {}), ...(typeof append_registrar_note === 'string' ? { __append_registrar_note: append_registrar_note } : {}) };
      const { data, error } = await supabase.rpc('update_submission_with_audit', {
        p_submission_id: id,
        p_values: auditedValues,
        p_audit_entries: events,
        p_actor_label: `${actor.actorName} · ${actor.actorRole}`,
      });
      if (error) return NextResponse.json({ error: error.message }, { status: error.code === '40001' ? 409 : 500 });
      if (!data?.length) return NextResponse.json({ error: 'Submission not found.' }, { status: 404 });
      return NextResponse.json(data);
    }
  }
  let q:any=supabase.from(table).update(values); if(id)q=q.eq('id',id); const {data,error}=await q.select(); if(error)return NextResponse.json({error:error.message},{status:500}); return NextResponse.json(data);
}
export async function POST(req:NextRequest){
  const auth = await verifyActiveSession(req);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });const body=await req.json(); const table=body.table; if(!['banners','terminal_settings'].includes(table))return NextResponse.json({error:'Invalid table'},{status:400}); const {table:_,...rawValues}=body; const values=table==='banners'?{...rawValues,expires_at:rawValues.expires_at||null}:rawValues; const {data,error}=await supabase.from(table).insert(values).select(); if(error)return NextResponse.json({error:error.message},{status:500});return NextResponse.json(data);}
export async function DELETE(req:NextRequest){
  const auth = await verifyActiveSession(req);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });const id=req.nextUrl.searchParams.get('id');const {error}=await supabase.from('banners').delete().eq('id',id);return NextResponse.json({ok:!error,error:error?.message});}
