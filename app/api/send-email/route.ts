import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { createHash } from 'node:crypto';
import { supabase } from '@/lib/supabase';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { verifyActiveSession } from '@/lib/staffAuth';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FOOTER = 'Cordillera School of Digital Arts, Inc. · Baguio City, Philippines';

async function withPersistenceDeadline<T>(operation: (signal: AbortSignal) => Promise<T>, timeoutMs = 5000): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('Post-send persistence deadline exceeded.'));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation(controller.signal), deadline]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function persistAfterDeliveryWithDeadline(operation: (signal: AbortSignal) => Promise<unknown>, timeoutMs = 5000): Promise<string> {
  try {
    const result = await withPersistenceDeadline(operation, timeoutMs);
    return typeof result === 'string' ? result : '';
  } catch {
    return 'Email delivered, but send-status persistence timed out or failed. Check the thread before retrying.';
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>\"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' })[character] || character);
}

function normalizeMessageId(value: unknown): string {
  if (typeof value !== 'string') return '';
  const id = value.trim().replace(/^in:/i, '').replace(/^<|>$/g, '');
  return id ? `<${id}>` : '';
}

function collectMessageIds(value: unknown): string[] {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.match(/<[^>]+>|[^\s]+/g) || [] : [];
  return values.map(normalizeMessageId).filter(Boolean);
}

function emailHtml(body: string, imageUrls: string[] = []): string {
  const paragraphs = body.split(/\n\s*\n/).map((paragraph) => `<p style=\"margin:0 0 16px;\">${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`).join('');
  const images = imageUrls.map((url) => `<p><img src=\"${escapeHtml(url)}\" alt=\"Attachment\" style=\"max-width:100%;border-radius:8px;margin-top:12px;\" /></p>`).join('');
  return `<div style=\"font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.6; color: #18181B;\">${paragraphs}${images}<p style=\"margin:24px 0 0; color:#52525B;\">${FOOTER}</p></div>`;
}

export async function POST(request: NextRequest) {
  const auth = await verifyActiveSession(request);
  if (!auth.session) return NextResponse.json({ error: 'Unauthorized — active verified staff session required.' }, { status: auth.status });
  const session = auth.session;
  if (!isAuthorizedRegistrarRequest(request)) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: 'Invalid JSON request.' }, { status: 400 });
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON request.' }, { status: 400 });
  }

  const to = typeof payload.to === 'string' ? payload.to.trim() : '';
  let subject = typeof payload.subject === 'string' ? payload.subject.trim() : '';
  const body = typeof payload.body === 'string' ? payload.body.trim() : '';
  const requestedImageUrls = Array.isArray(payload.imageUrls) ? payload.imageUrls : Array.isArray(payload.attachments) ? payload.attachments : [];
  const imageUrls = requestedImageUrls.slice(0, 8).filter((value): value is string => {
    if (typeof value !== 'string') return false;
    try { const url = new URL(value); return url.protocol === 'https:' && /\.webp$/i.test(url.pathname); } catch { return false; }
  });
  const storedBody = imageUrls.length ? `${body}${String.fromCharCode(10)}${String.fromCharCode(10)}[Image attachments]${String.fromCharCode(10)}${imageUrls.join(String.fromCharCode(10))}` : body;
  const replyTo = 'courseregistration.csda@gmail.com';
  const appName = typeof payload.appName === 'string' ? payload.appName.trim() : '';
  const requestedInReplyTo = typeof payload.in_reply_to === 'string' ? payload.in_reply_to.trim() : typeof payload.inReplyTo === 'string' ? payload.inReplyTo.trim() : '';
  let rootSubject = typeof payload.rootSubject === 'string' ? payload.rootSubject.trim() : '';
  const threadLocked = payload.threadLocked === true;
  const inReplyTo = requestedInReplyTo ? normalizeMessageId(requestedInReplyTo) : '';
  const submissionId = typeof payload.submissionId === 'string' ? payload.submissionId.trim() : '';
  const idempotencyKey = typeof payload.idempotencyKey === 'string' ? payload.idempotencyKey.trim() : '';
  let targetInReplyTo = inReplyTo;
  let storedTargetMessageId = requestedInReplyTo;
  let lockedReferences: string[] = [];
  if (threadLocked) {
    if (!submissionId) return NextResponse.json({ ok: false, error: 'A submission is required for a thread-locked schedule copy.' }, { status: 400 });
    const [{ data: recentRows, error: recentError }, { data: firstRows, error: firstError }] = await Promise.all([
      supabase.from('submission_emails').select('subject,message_id,sent_at').eq('submission_id', submissionId).order('sent_at', { ascending: false }).limit(200),
      supabase.from('submission_emails').select('subject').eq('submission_id', submissionId).order('sent_at', { ascending: true }).limit(1),
    ]);
    if (recentError || firstError) return NextResponse.json({ ok: false, error: 'Unable to resolve the existing email thread.' }, { status: 500 });
    const rows = [...(recentRows || [])].reverse();
    const latestThreadMessage = recentRows?.find((message) => typeof message.message_id === 'string' && message.message_id.trim());
    const earliestSubject = firstRows?.find((message) => typeof message.subject === 'string' && message.subject.trim())?.subject?.trim() || '';
    if (!latestThreadMessage || !earliestSubject) return NextResponse.json({ ok: false, error: 'No existing email thread is available; refusing to create a new thread.' }, { status: 409 });
    storedTargetMessageId = latestThreadMessage.message_id;
    targetInReplyTo = normalizeMessageId(latestThreadMessage.message_id);
    rootSubject = earliestSubject;
    lockedReferences = collectMessageIds(rows.map((message) => message.message_id));
  }
  if (rootSubject) subject = `Re: ${rootSubject.replace(/^(?:(?:re|fwd):\s*)+/i, '').trim()}`;
  let targetReferences = '';
  const suppliedReferences = collectMessageIds(payload.references ?? payload.referencesChain);
  const allSuppliedReferences = [...lockedReferences, ...suppliedReferences];
  if (!targetInReplyTo && submissionId) {
    const { data: latest } = await supabase.from('submission_emails').select('message_id,sender_email,recipient_email').eq('submission_id', submissionId).order('sent_at', { ascending: false }).limit(1).maybeSingle();
    if (latest?.message_id) { targetInReplyTo = normalizeMessageId(latest.message_id); storedTargetMessageId = latest.message_id; }
  }
  const storeOutbound = async (senderEmail: string, messageId: string | null, sentAt: string): Promise<{ threadError?: unknown; auditError?: unknown; auditEntryId?: string }> => {
    if (!submissionId) return {};
    const auditEntry = { id: idempotencyKey, at: sentAt, actorName: session.fullName, actorRole: session.role, action: 'email', summary: `Sent email reply: "${subject}"` };
    let auditError: unknown = null;
    try {
      const result = await supabase.rpc('update_submission_with_audit', {
        p_submission_id: submissionId, p_values: {}, p_audit_entries: [auditEntry],
        p_actor_label: `${session.fullName} · ${session.role}`,
      });
      auditError = result.error;
    } catch (error) { auditError = error; }
    if (!auditError) {
      const { error: markerError } = await supabase.from('submission_email_send_attempts').update({ audit_completed_at: new Date().toISOString() }).eq('idempotency_key', idempotencyKey);
      if (markerError) auditError = markerError;
    }
    const { error: threadError } = await supabase.from('submission_emails').insert({
      submission_id: submissionId, direction: 'outbound', sender_email: senderEmail,
      recipient_email: to, subject, body: storedBody, message_id: messageId, sent_at: sentAt,
      audit_entry_id: auditEntry.id, audit_actor_name: session.fullName,
      audit_actor_role: session.role,
      audit_completed_at: auditError ? null : new Date().toISOString(),
    });
    return { ...(threadError ? { threadError } : {}), ...(auditError ? { auditError } : {}), auditEntryId: auditEntry.id };
  };

  const reconcilePendingEmailAudit = async (targetSubmissionId: string) => {
    const { data: pending, error: queryError } = await supabase.from('submission_email_send_attempts')
      .select('idempotency_key,actor_name,actor_role,email_subject,sent_at')
      .eq('submission_id', targetSubmissionId).eq('state', 'sent').not('sent_at', 'is', null)
      .is('audit_completed_at', null).order('sent_at', { ascending: true }).limit(10);
    if (queryError) throw queryError;
    for (const message of pending || []) {
      if (!message.idempotency_key || !message.sent_at) continue;
      const name = message.actor_name || 'Unknown staff';
      const role = message.actor_role || 'Unknown role';
      const event = { id: message.idempotency_key, at: message.sent_at, actorName: name, actorRole: role, action: 'email', summary: `Sent email reply: "${String(message.email_subject || '').slice(0, 250)}"` };
      const { error } = await supabase.rpc('update_submission_with_audit', {
        p_submission_id: targetSubmissionId, p_values: {}, p_audit_entries: [event],
        p_actor_label: `${name} · ${role}`,
      });
      if (error) throw error;
      const { error: completionError } = await supabase.from('submission_email_send_attempts').update({ audit_completed_at: new Date().toISOString() }).eq('idempotency_key', message.idempotency_key);
      if (completionError) throw completionError;
    }
  };

  const settleEmailAudit = async (storage: { threadError?: unknown; auditError?: unknown; auditEntryId?: string }) => {
    let reconciliationWarning = '';
    try { await reconcilePendingEmailAudit(submissionId); }
    catch (error) {
      console.error('Pending email audit reconciliation failed:', error);
      reconciliationWarning = 'Email delivered; audit reconciliation remains pending.';
    }
    if (storage.auditError && !storage.threadError && storage.auditEntryId) {
      try {
        const { data: marker, error } = await supabase.from('submission_email_send_attempts').select('audit_completed_at').eq('idempotency_key', storage.auditEntryId).maybeSingle();
        if (error) console.error('Unable to confirm email audit reconciliation:', error);
        if (!error && marker?.audit_completed_at) storage.auditError = undefined;
      } catch (error) { console.error('Unable to confirm email audit reconciliation:', error); }
    }
    return storage.auditError
      ? 'Email delivered, but audit log update failed.'
      : storage.threadError
        ? 'Email delivered, but its conversation record could not be saved.'
        : reconciliationWarning;
  };

  const persistThreadAndAudit = (senderEmail: string, messageId: string | null, sentAt: string) =>
    persistAfterDeliveryWithDeadline(async () => {
      let storage: { threadError?: unknown; auditError?: unknown; auditEntryId?: string } = {};
      try { storage = await storeOutbound(senderEmail, messageId, sentAt); }
      catch (storageError) { storage = { threadError: storageError }; }
      if (storage.threadError) console.error('Email delivered, but its thread row could not be saved:', storage.threadError);
      if (storage.auditError) console.error('Email delivered and thread saved, but submission audit append failed:', storage.auditError);
      return settleEmailAudit(storage);
    });

  if (!rootSubject) {
    if (!targetInReplyTo) subject = subject.replace(/^Re:\s*/i, '');
    subject = subject.replace(/^(?:\s*\[Ref\s+[^\]]+\]\s*)+/i, '');
    const existingReference = subject.match(/(?:\(Ref\s+[^)]+\)|\[Ref\s+[^\]]+\])\s*$/i)?.[0];
    if (existingReference) {
      const referenceValue = existingReference.match(/[A-Z0-9][A-Z0-9-]*\s*\)?\s*$/i)?.[0]?.replace(/[)\s]+$/, '');
      subject = subject.replace(/\s*(?:\(Ref\s+[^)]+\)|\[Ref\s+[^\]]+\])\s*$/ig, '');
      if (referenceValue) subject = `${subject} (Ref ${referenceValue})`;
    }
    if (submissionId && !/\bRef\s+[^)\]]+\)?/i.test(subject)) {
      const { data: submission } = await supabase.from('submissions').select('reference_id,raw_payload').eq('id', submissionId).maybeSingle();
      let raw: Record<string, unknown> = {};
      if (typeof submission?.raw_payload === 'string') {
        try { raw = JSON.parse(submission.raw_payload) as Record<string, unknown>; } catch { raw = {}; }
      } else if (submission?.raw_payload && typeof submission.raw_payload === 'object') raw = submission.raw_payload as Record<string, unknown>;
      const reference = submission?.reference_id || raw.referenceId || raw.reference_id || raw.reference || raw.ref;
      if (typeof reference === 'string' && reference.trim()) subject = `${subject} (Ref ${reference.trim()})`;
    }
  }

  if (targetInReplyTo) {
    if (!submissionId) return NextResponse.json({ ok: false, error: 'A submission is required to validate email threading.' }, { status: 400 });
    const rawTarget = targetInReplyTo.replace(/^<|>$/g, '');
    const databaseTarget = storedTargetMessageId || requestedInReplyTo;
    let { data: priorMessage } = await supabase.from('submission_emails')
      .select('id,submission_id,sender_email,recipient_email,message_id')
      .eq('submission_id', submissionId)
      .eq('message_id', databaseTarget)
      .maybeSingle();
    if (!priorMessage && rawTarget !== databaseTarget) {
      const result = await supabase.from('submission_emails')
        .select('id,submission_id,sender_email,recipient_email,message_id')
        .eq('submission_id', submissionId)
        .eq('message_id', rawTarget)
        .maybeSingle();
      priorMessage = result.data;
    }
    const recipientMatches = [priorMessage?.sender_email, priorMessage?.recipient_email]
      .some((address) => typeof address === 'string' && address.trim().toLowerCase() === to.toLowerCase());
    if (!priorMessage || !recipientMatches) {
      return NextResponse.json({ ok: false, error: 'The reply target does not belong to this recipient thread.' }, { status: 400 });
    }
    const chain = [...allSuppliedReferences, targetInReplyTo].filter((id, index, list) => list.indexOf(id) === index);
    targetReferences = chain.join(' ');
  }
  if (!submissionId) return NextResponse.json({ ok: false, error: 'A submission is required to record this outbound reply.' }, { status: 400 });
  const { data: submissionRow, error: submissionLookupError } = await supabase.from('submissions').select('id').eq('id', submissionId).maybeSingle();
  if (submissionLookupError) return NextResponse.json({ ok: false, error: 'Unable to validate submission for this reply.' }, { status: 503 });
  if (!submissionRow) return NextResponse.json({ ok: false, error: 'Submission not found.' }, { status: 404 });
  if (!EMAIL_PATTERN.test(to)) {
    return NextResponse.json({ ok: false, error: 'A valid recipient email address is required.' }, { status: 400 });
  }
  if (!subject || !body) {
    return NextResponse.json({ ok: false, error: 'Subject and message body are required.' }, { status: 400 });
  }
  if (subject.length > 250 || /[\r\n]/.test(subject)) {
    return NextResponse.json({ ok: false, error: 'Subject must be 250 characters or fewer and cannot contain line breaks.' }, { status: 400 });
  }


  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
    return NextResponse.json({ ok: false, error: 'A valid idempotencyKey is required to safely send a reply.' }, { status: 400 });
  }
  const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
  const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  const hasSmtp = Boolean(smtpUser && smtpPass);
  const hasResend = Boolean(process.env.RESEND_API_KEY);
  if (!hasSmtp && !hasResend) return NextResponse.json({ ok: false, error: 'Email sender credentials not configured in Vercel environment variables.' }, { status: 503 });
  const fingerprint = createHash('sha256').update(JSON.stringify({
    submissionId, to,
    subject: typeof payload.subject === 'string' ? payload.subject.trim() : '',
    body,
    imageUrls,
    appName,
    inReplyTo: requestedInReplyTo,
    rootSubject: typeof payload.rootSubject === 'string' ? payload.rootSubject.trim() : '',
    references: collectMessageIds(payload.references ?? payload.referencesChain),
  })).digest('hex');
  const { data: claim, error: claimError } = await supabase.rpc('claim_submission_email_send', {
    p_idempotency_key: idempotencyKey,
    p_submission_id: submissionId,
    p_request_fingerprint: fingerprint,
    p_actor_name: session.fullName,
    p_actor_role: session.role,
    p_email_subject: subject,
    p_recipient_email: to,
  });
  if (claimError || !claim) return NextResponse.json({ ok: false, error: 'Unable to reserve this email send safely.' }, { status: 503 });
  if (!claim.claimed) {
    if (claim.state === 'conflict') return NextResponse.json({ ok: false, error: 'This idempotency key was already used for different email content. Start a new send attempt.' }, { status: 409 });
    if (claim.state === 'sent') return NextResponse.json({ ok: true, ...(claim.response || {}), subject, warning: claim.response?.warning });
    return NextResponse.json({ ok: true, retrySameKey: true, warning: 'A send attempt with this key is already in progress or has uncertain delivery. No duplicate was sent; check the thread before retrying.' }, { status: 202 });
  }
  const writeFinishedSend = async (state: 'sent' | 'failed' | 'uncertain', response: Record<string, unknown>, sentAt: string | null, messageId: string | null, signal: AbortSignal) => {
    const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!baseUrl || !serviceRoleKey) throw new Error('Post-send persistence is not configured.');
    const result = await fetch(`${baseUrl.replace(/\/+$/, '')}/rest/v1/rpc/finish_submission_email_send`, {
      method: 'POST',
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`, 'content-type': 'application/json' },
      signal,
      body: JSON.stringify({ p_idempotency_key: idempotencyKey, p_state: state, p_response: response, p_sent_at: sentAt, p_message_id: messageId }),
    });
    if (!result.ok) throw new Error(`Email attempt persistence failed with status ${result.status}.`);
  };
  const finishSend = async (state: 'sent' | 'failed' | 'uncertain', response: Record<string, unknown>, sentAt: string | null = null, messageId: string | null = null) => {
    try {
      await withPersistenceDeadline(signal => writeFinishedSend(state, response, sentAt, messageId, signal));
      return null;
    } catch (error) {
      console.error(`Unable to persist outbound email attempt state ${state}:`, error);
      return error;
    }
  };
  const persistSentAfterDelivery = (response: Record<string, unknown>, sentAt: string, messageId: string | null) =>
    persistAfterDeliveryWithDeadline(signal => writeFinishedSend('sent', response, sentAt, messageId, signal));
  if (hasSmtp && smtpUser && smtpPass) {
    const smtpHost = (process.env.SMTP_HOST || 'https://gmail.com').replace(/^https?:\/\//, '');
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      const replyHeaders = { replyTo };
      const threadingHeaders = targetInReplyTo ? { inReplyTo: targetInReplyTo, references: targetReferences } : {};
      const info = await transporter.sendMail({
        from: `\"CSDA Registrar\" <${smtpUser}>`,
        to,
        subject,
        text: body,
        html: emailHtml(body, imageUrls),
        ...replyHeaders,
        ...threadingHeaders,
        headers: {
          ...(appName ? { 'X-CSDA-App': appName } : {}),
          ...(targetInReplyTo ? { 'In-Reply-To': targetInReplyTo, References: targetReferences } : {}),
        },
      });
      const sentAt = new Date().toISOString();
      const persistenceWarning = await persistSentAfterDelivery({ messageId: info?.messageId || null, subject, inReplyTo: targetInReplyTo, references: targetReferences }, sentAt, info?.messageId || null);
      if (persistenceWarning) return NextResponse.json({ ok: true, messageId: info?.messageId || null, subject, inReplyTo: targetInReplyTo, references: targetReferences, warning: persistenceWarning });
      const warning = await persistThreadAndAudit(smtpUser, info?.messageId || null, sentAt);
      const result = { messageId: info?.messageId || null, subject, inReplyTo: targetInReplyTo, references: targetReferences, ...(warning ? { warning } : {}) };
      const finalPersistenceError = await finishSend('sent', result, sentAt, info?.messageId || null);
      const responseResult = finalPersistenceError ? { ...result, warning: result.warning || 'Email delivered; final persistence is pending. Check the thread before retrying.' } : result;
      return NextResponse.json({ ok: true, ...responseResult });
    } catch (error) {
      console.error('Registrar SMTP delivery failed or could not be confirmed:', error);
      await finishSend('uncertain', { warning: 'SMTP delivery could not be confirmed. Do not retry this request key; verify the email thread.' });
      return NextResponse.json({ ok: false, error: 'Unable to confirm email delivery; check the thread before retrying.' }, { status: 502 });
    }
  }

  if (process.env.RESEND_API_KEY) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL || 'CSDA Registrar <onboarding@resend.dev>',
          to: [to],
          subject,
          text: body,
          html: emailHtml(body, imageUrls),
          reply_to: replyTo,
          ...(targetInReplyTo ? { headers: { 'In-Reply-To': targetInReplyTo, References: targetReferences } } : {}),
        }),
      });
      if (!response.ok) {
        const detail = await response.text();
        console.error('Registrar Resend delivery failed:', detail);
        await finishSend('failed', { error: 'Unable to send email through the configured sender.' });
        return NextResponse.json({ ok: false, error: 'Unable to send email through the configured sender.' }, { status: 502 });
      }
      const resendResult = await response.json().catch(() => ({}));
      const sentAt = new Date().toISOString();
      const persistenceWarning = await persistSentAfterDelivery({ messageId: typeof resendResult.id === 'string' ? resendResult.id : null, subject, inReplyTo: targetInReplyTo, references: targetReferences }, sentAt, typeof resendResult.id === 'string' ? resendResult.id : null);
      if (persistenceWarning) return NextResponse.json({ ok: true, messageId: typeof resendResult.id === 'string' ? resendResult.id : null, subject, inReplyTo: targetInReplyTo, references: targetReferences, warning: persistenceWarning });
      const sender = process.env.RESEND_FROM_EMAIL || 'CSDA Registrar <onboarding@resend.dev>';
      const senderEmail = sender.match(/<([^>]+)>/)?.[1] || sender;
      const warning = await persistThreadAndAudit(senderEmail, typeof resendResult.id === 'string' ? resendResult.id : null, sentAt);
      const result = { messageId: typeof resendResult.id === 'string' ? resendResult.id : null, subject, inReplyTo: targetInReplyTo, references: targetReferences, ...(warning ? { warning } : {}) };
      const finalPersistenceError = await finishSend('sent', result, sentAt, typeof resendResult.id === 'string' ? resendResult.id : null);
      const responseResult = finalPersistenceError ? { ...result, warning: result.warning || 'Email delivered; final persistence is pending. Check the thread before retrying.' } : result;
      return NextResponse.json({ ok: true, ...responseResult });
    } catch (error) {
      console.error('Registrar Resend request failed or delivery could not be confirmed:', error);
      await finishSend('uncertain', { warning: 'Email delivery could not be confirmed. Do not retry this request key; verify the email thread.' });
      return NextResponse.json({ ok: false, error: 'Unable to confirm email delivery; check the thread before retrying.' }, { status: 502 });
    }
  }

  return NextResponse.json({
    ok: false,
    error: 'Email sender credentials not configured in Vercel environment variables.',
  }, { status: 503 });
}
