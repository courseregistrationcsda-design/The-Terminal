import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { hasActiveVaultProof } from '@/lib/vaultProof';
import { STAFF_SESSION_COOKIE, verifyStaffSession } from '@/lib/staffAuth';
export const dynamic = 'force-dynamic';
function verifiedActor(req: NextRequest) {
  const token = req.cookies.get(STAFF_SESSION_COOKIE)?.value || '';
  const session = verifyStaffSession(token);
  return session ? { actorName: session.fullName, actorRole: session.role } : null;
}
function createAuditEntry(actor: { actorName: string; actorRole: string }, action: string, summary: string) {
  return { id: crypto.randomUUID(), at: new Date().toISOString(), actorName: actor.actorName, actorRole: actor.actorRole, action, summary };
}
export async function GET(req: NextRequest) {
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 }); const table = req.nextUrl.searchParams.get('table') || 'submissions'; const app = req.nextUrl.searchParams.get('app');
 if (!['submissions','banners','terminal_settings'].includes(table)) return NextResponse.json({error:'Invalid table'}, {status:400});
 let query = supabase.from(table).select('*').order('created_at',{ascending:false}); if (table==='submissions' && app && app!=='all') query=query.eq('app_id',app);
 try {
  const {data,error}=await query;
  if(error){if(table==='banners'||table==='terminal_settings')return NextResponse.json({data:[]});return NextResponse.json({error:error.message},{status:500})}
  return NextResponse.json(data);
 } catch (error) {
  if(table==='banners'||table==='terminal_settings')return NextResponse.json({data:[]});
  return NextResponse.json({error:error instanceof Error?error.message:'Unable to load data.'},{status:500});
 }
}
export async function PATCH(req:NextRequest){
  const actor = verifiedActor(req);
  if (!actor) return NextResponse.json({ error: 'Unauthorized — verified staff session required.' }, { status: 401 });
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const body=await req.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body))return NextResponse.json({error:'Invalid request body.'},{status:400});
  const {table,id,registrar_name,selfie_path,selfie_url,...values}=body;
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
    const { data: existing, error: readError } = await supabase.from('submissions').select('status,registrar_notes').eq('id', id).maybeSingle();
    if (readError || !existing) return NextResponse.json({ error: readError?.message || 'Submission not found.' }, { status: readError ? 500 : 404 });
    const entries = [];
    if (typeof values.status === 'string' && values.status !== existing.status) entries.push(createAuditEntry(actor, 'status', `Status changed: ${String(existing.status || 'New')} → ${values.status}`));
    if (typeof values.registrar_notes === 'string' && values.registrar_notes !== existing.registrar_notes) entries.push(createAuditEntry(actor, 'note', 'Registrar Note updated'));
    const actorLabel = `${actor.actorName} · ${actor.actorRole}`;
    const { data, error } = await supabase.rpc('update_submission_with_audit', {
      p_submission_id: id,
      p_values: values,
      p_audit_entries: entries,
      p_actor_label: actorLabel,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json(data);
  }
  let q:any=supabase.from(table).update(values); if(id)q=q.eq('id',id); const {data,error}=await q.select(); if(error)return NextResponse.json({error:error.message},{status:500}); return NextResponse.json(data);
}
export async function POST(req:NextRequest){
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });const body=await req.json(); const table=body.table; if(!['banners','terminal_settings'].includes(table))return NextResponse.json({error:'Invalid table'},{status:400}); const {table:_,...values}=body; const {data,error}=await supabase.from(table).insert(values).select(); if(error)return NextResponse.json({error:error.message},{status:500});return NextResponse.json(data);}
export async function DELETE(req:NextRequest){
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });const id=req.nextUrl.searchParams.get('id');const {error}=await supabase.from('banners').delete().eq('id',id);return NextResponse.json({ok:!error,error:error?.message});}
