import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RECEIPT_BUCKET = 'payment-receipts';
const MAX_RECEIPT_SIZE = 5 * 1024 * 1024;
const IMMUTABLE_ERROR = 'Confirmed payment records are permanent and cannot be modified or deleted.';

type PaymentInput = {
  submission_id: string;
  reference_id: string;
  app_id: string;
  payment_date: string;
  method: string;
  or_reference: string;
  amount: number;
  confirmed_by: string;
  notes: string;
};

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function textField(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

async function readRequest(request: NextRequest): Promise<{ fields: Record<string, unknown>; receipt?: File }> {
  if (request.headers.get('content-type')?.toLowerCase().includes('multipart/form-data')) {
    const form = await request.formData();
    const fields: Record<string, unknown> = {};
    form.forEach((value, key) => {
      if (key !== 'receipt' && typeof value === 'string') fields[key] = value;
    });
    const candidate = form.get('receipt');
    return { fields, receipt: candidate instanceof File ? candidate : undefined };
  }
  const parsed: unknown = await request.json();
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Request body must be a JSON object or multipart form.');
  return { fields: parsed as Record<string, unknown> };
}

function safePathSegment(value: string): string {
  return value.normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'unknown';
}

export async function GET(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const submissionId = request.nextUrl.searchParams.get('submissionId')?.trim();
  if (!submissionId) return errorResponse('submissionId is required', 400);

  const { data, error } = await supabase
    .from('submission_payments')
    .select('*')
    .eq('submission_id', submissionId)
    .order('payment_date', { ascending: true })
    .order('confirmed_at', { ascending: true });
  if (error) return errorResponse('Unable to retrieve payment records.', 500);
  const { data: scheduleVersions, error: scheduleError } = await supabase
    .from('submission_schedule_versions')
    .select('*')
    .eq('submission_id', submissionId)
    .order('version_number', { ascending: true });
  if (scheduleError) return errorResponse('Unable to retrieve payment schedule versions.', 500);
  const versions = scheduleVersions ?? [];
  return NextResponse.json({ payments: data ?? [], scheduleVersions: versions, latestSchedule: versions.at(-1) ?? null });
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  let fields: Record<string, unknown>;
  let receipt: File | undefined;
  try {
    ({ fields, receipt } = await readRequest(request));
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : 'Invalid request body.', 400);
  }

  const submission_id = textField(fields.submission_id);
  const reference_id = textField(fields.reference_id);
  const app_id = textField(fields.app_id) || 'unknown';
  const payment_date = textField(fields.payment_date);
  const method = textField(fields.method);
  const or_reference = textField(fields.or_reference);
  const confirmed_by = textField(fields.confirmed_by);
  const notes = textField(fields.notes);
  const amount = typeof fields.amount === 'number' || typeof fields.amount === 'string' ? Number(fields.amount) : NaN;

  if (!submission_id) return errorResponse('submission_id is required.', 400);
  if (!reference_id) return errorResponse('reference_id is required.', 400);
  if (!validDate(payment_date)) return errorResponse('payment_date must be a valid YYYY-MM-DD date.', 400);
  if (!method) return errorResponse('method is required.', 400);
  if (!or_reference) return errorResponse('or_reference is required.', 400);
  if (!Number.isFinite(amount) || amount <= 0) return errorResponse('amount must be a number greater than zero.', 400);
  if (confirmed_by.length < 2) return errorResponse('Confirming registrar name is required.', 400);
  if (fields.notes !== undefined && typeof fields.notes !== 'string') return errorResponse('notes must be a string.', 400);
  const parseSchedule = (value: unknown): unknown[] | undefined => {
    if (value === undefined || value === null || value === '') return undefined;
    if (Array.isArray(value)) return value;
    if (typeof value !== 'string') throw new Error('Schedule values must be JSON arrays.');
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) throw new Error('Schedule values must be JSON arrays.');
    return parsed;
  };
  let originalSchedule: unknown[] | undefined;
  let revisedSchedule: unknown[] | undefined;
  try {
    originalSchedule = parseSchedule(fields.originalSchedule);
    revisedSchedule = parseSchedule(fields.revisedSchedule);
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : 'Invalid schedule data.', 400);
  }
  const inferredNetTotal = originalSchedule?.reduce<number>((sum, stage) => {
    if (!stage || typeof stage !== 'object') return sum;
    const record = stage as Record<string, unknown>;
    return sum + (Number(record.amountDue ?? record.amount) || 0);
  }, 0) || 0;
  const netTotal = Number(fields.net_total ?? fields.netTotal ?? inferredNetTotal);
  if (!Number.isFinite(netTotal) || netTotal < 0) return errorResponse('net_total must be a valid non-negative amount.', 400);

  let receipt_path: string | null = null;
  let receipt_url: string | null = null;
  if (receipt && receipt.size > 0) {
    if (receipt.type !== 'image/webp') return errorResponse('Deposit slip must be in .webp format.', 400);
    if (receipt.size > MAX_RECEIPT_SIZE) return errorResponse('Deposit slip must be 5 MB or smaller.', 400);

    const storagePath = `${safePathSegment(app_id)}/${safePathSegment(reference_id)}/${Date.now()}_${crypto.randomUUID()}.webp`;
    const { error: uploadError } = await supabase.storage
      .from(RECEIPT_BUCKET)
      .upload(storagePath, await receipt.arrayBuffer(), { contentType: 'image/webp', upsert: false });
    if (uploadError) return errorResponse('Unable to store the deposit slip.', 500);
    receipt_path = storagePath;
    receipt_url = supabase.storage.from(RECEIPT_BUCKET).getPublicUrl(storagePath).data.publicUrl;
  }

  const { data: existingVersions, error: versionsLookupError } = await supabase
    .from('submission_schedule_versions')
    .select('*')
    .eq('submission_id', submission_id)
    .order('version_number', { ascending: true });
  if (versionsLookupError) {
    if (receipt_path) await supabase.storage.from(RECEIPT_BUCKET).remove([receipt_path]);
    return errorResponse('Unable to load existing schedule versions.', 500);
  }
  const { data: priorPayments, error: priorPaymentsError } = await supabase
    .from('submission_payments')
    .select('amount')
    .eq('submission_id', submission_id);
  if (priorPaymentsError) {
    if (receipt_path) await supabase.storage.from(RECEIPT_BUCKET).remove([receipt_path]);
    return errorResponse('Unable to load existing payment totals.', 500);
  }
  const existingScheduleVersions = existingVersions ?? [];
  const maxVersion = existingScheduleVersions.reduce((max, version) => Math.max(max, Number(version.version_number) || 0), 0);
  const totalPaidBefore = (priorPayments ?? []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);

  const confirmed_at = new Date().toISOString();
  const { data: insertedRow, error: insertError } = await supabase
    .from('submission_payments')
    .insert({
      submission_id,
      reference_id,
      app_id,
      payment_date,
      method,
      or_reference,
      amount,
      receipt_path,
      receipt_url,
      confirmed_by,
      confirmed_at,
      notes,
    })
    .select('*')
    .single();

  if (insertError?.code === '23505') {
    if (receipt_path) await supabase.storage.from(RECEIPT_BUCKET).remove([receipt_path]);
    return errorResponse('Duplicate OR / Bank Reference # — this payment reference has already been recorded.', 409);
  }
  if (insertError || !insertedRow) {
    if (receipt_path) await supabase.storage.from(RECEIPT_BUCKET).remove([receipt_path]);
    return errorResponse('Unable to record payment.', 500);
  }

  const newTotalPaid = Math.round((totalPaidBefore + amount) * 100) / 100;
  if (!existingScheduleVersions.some((version) => Number(version.version_number) === 1) && originalSchedule) {
    const { error: originalVersionError } = await supabase.from('submission_schedule_versions').insert({
      submission_id,
      version_number: 1,
      version_label: 'v1 — Original Enrollment Schedule',
      reason: 'Initial student enrollment schedule',
      net_total: netTotal,
      total_paid: 0,
      balance_due: netTotal,
      schedule_snapshot: originalSchedule,
      confirmed_by,
    });
    if (originalVersionError) return errorResponse('Payment was recorded, but the original schedule version could not be saved.', 500);
  }
  const nextVersion = (maxVersion || 1) + 1;
  const latestExistingSnapshot = existingScheduleVersions.at(-1)?.schedule_snapshot;
  const scheduleSnapshot = revisedSchedule ?? (Array.isArray(latestExistingSnapshot) ? latestExistingSnapshot : originalSchedule ?? []);
  const versionLabel = `v${nextVersion} — Revised After ₱${Number(amount).toLocaleString('en-PH')} Payment`;
  const { error: revisedVersionError } = await supabase.from('submission_schedule_versions').insert({
    submission_id,
    version_number: nextVersion,
    version_label: versionLabel,
    reason: notes || `Payment recorded (Ref: ${or_reference})`,
    net_total: netTotal,
    total_paid: newTotalPaid,
    balance_due: Math.max(0, netTotal - newTotalPaid),
    schedule_snapshot: scheduleSnapshot,
    confirmed_by,
  });
  if (revisedVersionError) return errorResponse('Payment was recorded, but its revised schedule version could not be saved.', 500);
  const { data: savedVersions, error: savedVersionsError } = await supabase
    .from('submission_schedule_versions')
    .select('*')
    .eq('submission_id', submission_id)
    .order('version_number', { ascending: true });
  if (savedVersionsError) return errorResponse('Payment and schedule were recorded, but the latest version could not be loaded.', 500);
  const scheduleVersions = savedVersions ?? [];

  const timestamp = new Date().toISOString();
  const auditLine = `[${timestamp.slice(0, 16).replace('T', ' ')}] PERMANENT PAYMENT: ₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2 })} via ${method} (Ref: ${or_reference}) — Confirmed by ${confirmed_by}${receipt_url ? ' [Deposit Slip Attached]' : ''}`;
  const { data: submission, error: submissionError } = await supabase
    .from('submissions')
    .select('registrar_notes')
    .eq('id', submission_id)
    .maybeSingle();
  if (submissionError) return errorResponse('Payment was recorded, but the audit note could not be loaded.', 500);

  const existingNotes = typeof submission?.registrar_notes === 'string' ? submission.registrar_notes.trim() : '';
  const registrar_notes = existingNotes ? `${existingNotes}\n${auditLine}` : auditLine;
  const { error: auditError } = await supabase
    .from('submissions')
    .update({ registrar_notes })
    .eq('id', submission_id);
  if (auditError) return errorResponse('Payment was recorded, but its audit note could not be saved.', 500);

  return NextResponse.json({ payment: insertedRow, scheduleVersions, latestSchedule: scheduleVersions.at(-1) ?? null }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  return errorResponse(IMMUTABLE_ERROR, 405);
}

export async function PUT(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  return errorResponse(IMMUTABLE_ERROR, 405);
}

export async function DELETE(request: NextRequest) {
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  return errorResponse(IMMUTABLE_ERROR, 405);
}
