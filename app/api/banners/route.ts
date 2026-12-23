import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

export async function GET(req: NextRequest) {
  const appId = req.nextUrl.searchParams.get('app_id')?.trim();
  if (!appId) {
    return NextResponse.json({ error: 'Missing app_id' }, { status: 400, headers: corsHeaders });
  }

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from('banners')
    .select('id,message,expires_at,created_at')
    .eq('is_active', true)
    .contains('target_apps', [appId])
    .or(`expires_at.is.null,expires_at.gt.${now}`)
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500, headers: corsHeaders });
  }

  return NextResponse.json(
    { banners: data ?? [] },
    { status: 200, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } },
  );
}
