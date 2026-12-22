import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { hasActiveVaultProof } from '@/lib/vaultProof';
import { verifyActiveSession } from '@/lib/staffAuth';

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

function truncatePaymentAuditField(value: string, limit: number): string {
  const normalized = value.trim();
  if (normalized.length <= limit) return normalized;
  return `${normalized.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

function paymentAuditSummary(amount: number, method: string, reference: string) {
  const safeMethod = truncatePaymentAuditField(method, 160);
  const safeReference = truncatePaymentAuditField(reference, 260);
  const amountText = amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const summary = `Payment recorded: ${amountText} via ${safeMethod} (Ref: ${safeReference})`;
  return {
    method: safeMethod,
    reference: safeReference,
    summary: truncatePaymentAuditField(summary, 480),
  };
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
  const auth = await verifyActiveSession(request);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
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
  const auth = await verifyActiveSession(request);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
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
  const suppliedMethod = textField(fields.method);
  const suppliedReference = textField(fields.or_reference);
  const confirmed_by = textField(fields.confirmed_by);
  const notes = textField(fields.notes);
  const amount = typeof fields.amount === 'number' || typeof fields.amount === 'string' ? Number(fields.amount) : NaN;
  const boundedAuditValues = paymentAuditSummary(Number.isFinite(amount) ? amount : 0, suppliedMethod, suppliedReference);
  const method = suppliedMethod;
  const or_reference = suppliedReference;

  if (!submission_id) return errorResponse('submission_id is required.', 400);
  if (!reference_id) return errorResponse('reference_id is required.', 400);
  if (!validDate(payment_date)) return errorResponse('payment_date must be a valid YYYY-MM-DD date.', 400);
  if (!method) return errorResponse('method is required.', 400);
  if (!or_reference) return errorResponse('or_reference is required.', 400);
  if (!Number.isFinite(amount) || amount <= 0) return errorResponse('amount must be a number greater than zero.', 400);
  if (confirmed_by.length < 2) return errorResponse('Confirming registrar name is required.', 400);
  const vaultProof = { registrar_name: textField(fields.registrar_name), selfie_path: textField(fields.selfie_path), selfie_url: textField(fields.selfie_url) };
  if (vaultProof.registrar_name !== confirmed_by || !await hasActiveVaultProof(submission_id, vaultProof)) return errorResponse('A valid active registrar selfie verification is required for this submission.', 403);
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

  const { data: recorded, error: recordError } = await supabase.rpc('record_submission_payment_audited', {
    p_submission_id: submission_id,
    p_reference_id: reference_id,
    p_app_id: app_id,
    p_payment_date: payment_date,
    p_method: method,
    p_or_reference: or_reference,
    p_amount: amount,
    p_receipt_path: receipt_path,
    p_receipt_url: receipt_url,
    p_confirmed_by: confirmed_by,
    p_notes: notes,
    p_net_total: netTotal,
    p_original_schedule: originalSchedule ?? null,
    p_revised_schedule: revisedSchedule ?? null,
    p_actor_name: auth.session.fullName,
    p_actor_role: auth.session.role,
  });
  if (recordError || !recorded) {
    if (receipt_path) await supabase.storage.from(RECEIPT_BUCKET).remove([receipt_path]);
    if (recordError?.code === '23505') return errorResponse('Duplicate OR / Bank Reference # — this payment reference has already been recorded.', 409);
    return errorResponse(recordError?.message?.includes('Submission not found') ? 'Submission not found.' : 'Unable to atomically record payment and schedule.', recordError?.message?.includes('Submission not found') ? 404 : 500);
  }
  return NextResponse.json({ ...recorded, audit_summary: boundedAuditValues.summary }, { status: 201 });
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
