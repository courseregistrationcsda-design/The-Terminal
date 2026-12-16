import { NextRequest, NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import JSZip from 'jszip';
import { supabase } from '@/lib/supabase';

export const runtime = 'nodejs';
export const maxDuration = 300;
const VERIFIED_EMAIL = 'courseregistration.csda@gmail.com';
const TABLES = [
  ['submissions', 'submissions.csv'],
  ['submission_payments', 'confirmed_payments.csv'],
  ['submission_schedule_versions', 'schedule_versions.csv'],
  ['submission_vault_audits', 'vault_access_audits.csv'],
  ['submission_emails', 'email_threads.csv'],
] as const;

type ExportPayload = { email: string; exp: number; nonce: string };
function exportSecret(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SMTP_PASS || 'csda-terminal-export-secret';
}
function verifiedPayload(token: string): ExportPayload | null {
  const [encoded, signature, extra] = token.split('.');
  if (!encoded || !signature || extra) return null;
  const expected = createHmac('sha256', exportSecret()).update(encoded).digest();
  let supplied: Buffer;
  try { supplied = Buffer.from(signature, 'base64url'); } catch { return null; }
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<ExportPayload>;
    if (payload.email !== VERIFIED_EMAIL || typeof payload.exp !== 'number' || Date.now() > payload.exp || typeof payload.nonce !== 'string') return null;
    return payload as ExportPayload;
  } catch { return null; }
}
function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}
function rowsToCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '\uFEFF';
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return `\uFEFF${[columns.map(csvCell).join(','), ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(','))].join('\r\n')}`;
}
async function readAllRows(table: string): Promise<Record<string, unknown>[]> {
  const result: Record<string, unknown>[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from(table as any).select('*').range(offset, offset + pageSize - 1);
    if (error) throw new Error(`Unable to export ${table}: ${error.message}`);
    const page = (data || []) as Record<string, unknown>[];
    result.push(...page);
    if (page.length < pageSize) return result;
  }
}
async function addWebpFiles(zip: JSZip): Promise<void> {
  const bucket = supabase.storage.from('payment-receipts');
  const visited = new Set<string>();
  const queue = [''];
  while (queue.length) {
    const prefix = queue.shift()!;
    if (visited.has(prefix)) continue;
    visited.add(prefix);
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await bucket.list(prefix, { limit: 1000, offset });
      if (error) throw new Error(`Unable to list backup media: ${error.message}`);
      const entries = data || [];
      for (const entry of entries) {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (!entry.id) { queue.push(path); continue; }
        if (!/\.webp$/i.test(entry.name)) continue;
        const { data: blob, error: downloadError } = await bucket.download(path);
        if (downloadError || !blob) throw new Error(`Unable to download backup media file ${path}.`);
        zip.file(`files/${path}`, await blob.arrayBuffer());
      }
      if (entries.length < 1000) break;
    }
  }
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') || '';
  if (!verifiedPayload(token)) return NextResponse.json({ error: 'This backup link is invalid or has expired. Request a new verification link.' }, { status: 403 });
  try {
    const zip = new JSZip();
    for (const [table, filename] of TABLES) zip.file(filename, rowsToCsv(await readAllRows(table)));
    await addWebpFiles(zip);
    const archive = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const date = new Date().toISOString().slice(0, 10);
    return new Response(new Uint8Array(archive), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="CSDA_Terminal_Full_Backup_${date}.zip"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('[export-zip] backup generation failed:', error);
    return NextResponse.json({ error: 'Unable to generate the full backup archive.' }, { status: 500 });
  }
}
