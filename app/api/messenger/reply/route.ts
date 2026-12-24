import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { verifyActiveSession } from '@/lib/staffAuth';

export const dynamic = 'force-dynamic';

type Submission = { id: string; app_id: string; status: string | null; raw_payload: unknown; registrar_notes?: string | null };

function payloadRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function bindingProof(psid: string, secret: string) {
  return `v1:${createHmac('sha256', secret).update(`messenger-binding:${psid}`).digest('hex')}`;
}

function stableMessages(messages: Array<Record<string, unknown>>) {
  return messages.sort((a, b) => {
    const time = Date.parse(String(a.timestamp || '')) - Date.parse(String(b.timestamp || ''));
    return (Number.isFinite(time) ? time : 0) || String(a.mid || '').localeCompare(String(b.mid || ''));
  });
}

async function authorize(request: NextRequest) {
  const auth = await verifyActiveSession(request);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  return null;
}

async function loadSubmission(id: string) {
  const { data, error } = await supabase.from('submissions')
    .select('id,app_id,status,raw_payload,registrar_notes')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data as Submission | null;
}

async function compareAndSwap(row: Submission, nextPayload: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const currentRaw = payloadRecord(row.raw_payload);
  const revision = Number.isSafeInteger(Number(currentRaw.messenger_revision)) && Number(currentRaw.messenger_revision) >= 0 ? Number(currentRaw.messenger_revision) : 0;
  const versionedPayload = { ...nextPayload, messenger_revision: revision + 1 };
  const hasRevision = currentRaw.messenger_revision !== undefined && currentRaw.messenger_revision !== null;
  let query = supabase.from('submissions').update({ ...extra, raw_payload: versionedPayload }).eq('id', row.id);
  query = hasRevision
    ? query.eq('raw_payload->>messenger_revision', String(currentRaw.messenger_revision))
    : query.is('raw_payload->>messenger_revision', null);
  if (Object.prototype.hasOwnProperty.call(extra, 'status')) {
    query = row.status == null ? query.is('status', null) : query.eq('status', row.status);
  }
  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

async function finalizeAttempt(submissionId: string, key: string, outbound: Record<string, unknown>) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const row = await loadSubmission(submissionId);
    if (!row) return { saved: false, statusChanged: false };
    const raw = payloadRecord(row.raw_payload);
    const attempts = Array.isArray(raw.messenger_reply_attempts) ? raw.messenger_reply_attempts.filter(item => item && typeof item === 'object') as Array<Record<string, unknown>> : [];
    const currentAttempt = attempts.find(item => item.idempotency_key === key);
    if (!currentAttempt) return { saved: false, statusChanged: false };
    if (currentAttempt.status === 'sent') return { saved: true, statusChanged: row.status !== 'Replied' };
    const messages = Array.isArray(raw.messenger_messages) ? raw.messenger_messages.filter(item => item && typeof item === 'object') as Array<Record<string, unknown>> : [];
    if (!messages.some(item => item.mid === outbound.mid)) messages.push(outbound);
    stableMessages(messages);
    currentAttempt.status = 'sent';
    currentAttempt.message_id = outbound.mid;
    currentAttempt.sent_at = outbound.timestamp;
    const nextPayload = { ...raw, messenger_messages: messages, messenger_reply_attempts: attempts };
    // Preserve a concurrent registrar status change rather than replacing it with stale state.
    const statusStillCurrent = row.status === currentAttempt.initial_status;
    const extra = statusStillCurrent ? { status: 'Replied' } : {};
    try {
      if (await compareAndSwap(row, nextPayload, extra)) return { saved: true, statusChanged: !statusStillCurrent };
    } catch (error) {
      if (attempt === 7) throw error;
    }
  }
  return { saved: false, statusChanged: false };
}

async function setAttemptFailed(submissionId: string, key: string, errorMessage: string) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const row = await loadSubmission(submissionId);
    if (!row) return;
    const raw = payloadRecord(row.raw_payload);
    const attempts = Array.isArray(raw.messenger_reply_attempts) ? raw.messenger_reply_attempts.filter(item => item && typeof item === 'object') as Array<Record<string, unknown>> : [];
    const savedAttempt = attempts.find(item => item.idempotency_key === key);
    if (!savedAttempt || savedAttempt.status !== 'pending') return;
    savedAttempt.status = 'failed';
    savedAttempt.error = errorMessage.slice(0, 240);
    if (await compareAndSwap(row, { ...raw, messenger_reply_attempts: attempts })) return;
  }
}

export async function GET(request: NextRequest) {
  const denied = await authorize(request);
  if (denied) return denied;
  return NextResponse.json({ configured: Boolean(process.env.META_PAGE_ACCESS_TOKEN && process.env.META_APP_SECRET) });
}

export async function POST(request: NextRequest) {
  const denied = await authorize(request);
  if (denied) return denied;
  const pageAccessToken = process.env.META_PAGE_ACCESS_TOKEN;
  const appSecret = process.env.META_APP_SECRET;
  if (!pageAccessToken || !appSecret) return NextResponse.json({ error: 'Direct Messenger replies are not configured.' }, { status: 503 });

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid request body.');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'A submission, message, and idempotency key are required.' }, { status: 400 });
  }
  const submissionId = typeof body.submissionId === 'string' ? body.submissionId.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  if (!submissionId || !message || message.length > 2000 || !/^[0-9a-f-]{36}$/i.test(idempotencyKey)) {
    return NextResponse.json({ error: 'A submission, a message of 1–2,000 characters, and a valid idempotency key are required.' }, { status: 400 });
  }

  let submission: Submission | null;
  try { submission = await loadSubmission(submissionId); }
  catch { return NextResponse.json({ error: 'Unable to load the inquiry.' }, { status: 500 }); }
  if (!submission) return NextResponse.json({ error: 'Inquiry not found.' }, { status: 404 });
  const raw = payloadRecord(submission.raw_payload);
  const psid = typeof raw.messenger_psid === 'string' ? raw.messenger_psid.trim() : '';
  const suppliedProof = typeof raw.messenger_binding_proof === 'string' ? raw.messenger_binding_proof : '';
  if (!psid || !safeEqual(suppliedProof, bindingProof(psid, appSecret))) {
    return NextResponse.json({ error: 'This inquiry has no verified Messenger conversation.' }, { status: 409 });
  }

  const messageHash = createHash('sha256').update(message).digest('hex');
  let attemptReserved = false;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const current = attempt === 0 ? submission : await loadSubmission(submissionId);
    if (!current) return NextResponse.json({ error: 'Inquiry not found.' }, { status: 404 });
    const currentRaw = payloadRecord(current.raw_payload);
    const currentPsid = typeof currentRaw.messenger_psid === 'string' ? currentRaw.messenger_psid.trim() : '';
    const currentProof = typeof currentRaw.messenger_binding_proof === 'string' ? currentRaw.messenger_binding_proof : '';
    if (currentPsid !== psid || !safeEqual(currentProof, bindingProof(psid, appSecret))) {
      return NextResponse.json({ error: 'The linked Messenger conversation changed. Refresh and try again.' }, { status: 409 });
    }
    const attempts = Array.isArray(currentRaw.messenger_reply_attempts) ? currentRaw.messenger_reply_attempts.filter(item => item && typeof item === 'object') as Array<Record<string, unknown>> : [];
    const previous = attempts.find(item => item.idempotency_key === idempotencyKey);
    if (previous?.status === 'sent') return NextResponse.json({ ok: true, status: 'Replied', messageId: previous.message_id, duplicate: true });
    if (previous) return NextResponse.json({ error: previous.status === 'pending' ? 'This reply may already have been accepted and is being reconciled; do not submit it again.' : String(previous.error || 'This idempotent send attempt already failed.'), pending: previous.status === 'pending' }, { status: 409 });
    if (attempts.some(item => item.status === 'pending' && item.message_hash === messageHash)) {
      return NextResponse.json({ error: 'An identical Messenger reply has an unresolved send attempt. Do not resend until it is reconciled.' }, { status: 409 });
    }
    const retained = attempts.filter(item => item.status === 'pending' || item.status === 'sent').slice(-29);
    retained.push({ idempotency_key: idempotencyKey, message_hash: messageHash, status: 'pending', initial_status: current.status, created_at: new Date().toISOString() });
    if (await compareAndSwap(current, { ...currentRaw, messenger_reply_attempts: retained })) {
      attemptReserved = true;
      break;
    }
  }
  if (!attemptReserved) return NextResponse.json({ error: 'The inquiry changed while preparing the reply. Refresh and try again.' }, { status: 409 });

  let apiResponse: Response;
  try {
    apiResponse = await fetch('https://graph.facebook.com/v24.0/me/messages', {
      method: 'POST',
      headers: { Authorization: `Bearer ${pageAccessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text: message } }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    // Outcome is unknown. Leave the durable pending attempt in place so a retry cannot duplicate a delivered reply.
    return NextResponse.json({ error: 'Messenger response is unknown. The attempt is locked against duplicate sends; reconcile it before retrying.', pending: true }, { status: 502 });
  }
  const apiResult = await apiResponse.json().catch(() => ({})) as Record<string, unknown>;
  if (!apiResponse.ok) {
    const upstreamError = apiResult.error && typeof apiResult.error === 'object' ? (apiResult.error as Record<string, unknown>).message : null;
    const reason = typeof upstreamError === 'string' ? upstreamError.slice(0, 240) : 'Messenger rejected the reply.';
    await setAttemptFailed(submissionId, idempotencyKey, reason).catch(() => undefined);
    return NextResponse.json({ error: reason }, { status: 502 });
  }
  if (typeof apiResult.message_id !== 'string' || !apiResult.message_id) {
    // A successful HTTP response without a message ID is ambiguous; keep the durable lock to avoid a duplicate send.
    return NextResponse.json({ error: 'Messenger accepted the request without a message ID. Reconcile the pending attempt before retrying.', pending: true }, { status: 502 });
  }

  const sentAt = new Date().toISOString();
  const outbound = {
    direction: 'outbound',
    text: message,
    mid: apiResult.message_id,
    timestamp: sentAt,
    sender: 'Cordillera School of Digital Arts',
  };
  try {
    const result = await finalizeAttempt(submissionId, idempotencyKey, outbound);
    if (!result.saved) return NextResponse.json({ error: 'Messenger accepted the reply; its durable pending attempt prevents duplicate sends while the inquiry log is reconciled.', pending: true }, { status: 500 });
    return NextResponse.json({ ok: true, status: result.statusChanged ? 'unchanged' : 'Replied', messageId: outbound.mid, statusPreserved: result.statusChanged });
  } catch {
    return NextResponse.json({ error: 'Messenger accepted the reply; its durable pending attempt prevents duplicate sends while the inquiry log is reconciled.', pending: true }, { status: 500 });
  }
}
