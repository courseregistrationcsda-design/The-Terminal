import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
export const dynamic = 'force-dynamic';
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
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });const body=await req.json(); const {table,id,...values}=body; if(!['submissions','banners','terminal_settings'].includes(table))return NextResponse.json({error:'Invalid table'},{status:400}); let q:any=supabase.from(table).update(values); if(id)q=q.eq('id',id); const {data,error}=await q.select(); if(error)return NextResponse.json({error:error.message},{status:500}); return NextResponse.json(data);}
export async function POST(req:NextRequest){
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });const body=await req.json(); const table=body.table; if(!['banners','terminal_settings'].includes(table))return NextResponse.json({error:'Invalid table'},{status:400}); const {table:_,...values}=body; const {data,error}=await supabase.from(table).insert(values).select(); if(error)return NextResponse.json({error:error.message},{status:500});return NextResponse.json(data);}
export async function DELETE(req:NextRequest){
  if (!isAuthorizedRegistrarRequest(req)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });const id=req.nextUrl.searchParams.get('id');const {error}=await supabase.from('banners').delete().eq('id',id);return NextResponse.json({ok:!error,error:error?.message});}
