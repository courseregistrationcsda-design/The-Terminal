import { NextResponse } from 'next/server';
import { isAuthorizedRegistrarRequest } from '@/lib/authGuard';
import { parseSubmissionDetails } from '@/lib/parseSubmission';
import { ImapFlow } from 'imapflow';
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function getErrorDetail(err: any): string {
  if (err?.responseText) return String(err.responseText);
  if (err?.message) return String(err.message);
  try { return JSON.stringify(err) || String(err); } catch { return String(err); }
}

function createServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Supabase server credentials are not configured.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const OWN_ADDRESSES = new Set(['courseregistration.csda@gmail.com', 'horizonenrollments.csda@gmail.com']);
const isValidEmail = (value: unknown): value is string => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
const isAutomatedSender = (address: string) => { const [localPart, domain=''] = address.toLowerCase().split('@'); return address.toLowerCase()==='notifications@github.com' || /^no.?reply(?:[+._-].*)?$/.test(localPart) || domain==='vercel.com' || domain.endsWith('.vercel.com'); };
function submissionPayload(submission: Record<string, any>) {
  const raw = submission.raw_payload;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string') { try { const value = JSON.parse(raw); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; } }
  return {};
}

function contactEmails(submission: Record<string, any>): string[] {
  const payload = submissionPayload(submission);
  const parsedEmail = parseSubmissionDetails(submission).parentEmail;
  const values = [submission.client_email, submission.email, submission.contact_email, payload.client_email, payload.clientEmail, payload.email, payload.parent_email, payload.parentEmail, payload.student_email, payload.studentEmail, parsedEmail];
  return [...new Set(values.filter(isValidEmail).map(value => value.trim().toLowerCase()))];
}

function submissionReferenceValues(submission: Record<string, any>): string[] {
  const payload = submissionPayload(submission);
  return [submission.reference_id, payload.reference_id, payload.referenceId, payload.reference, payload.ref]
    .filter(value => typeof value === 'string' || typeof value === 'number')
    .map(value => String(value).trim().toUpperCase()).filter(Boolean);
}


function asRawString(source: Buffer | Uint8Array | string): string {
  return typeof source === 'string' ? source : Buffer.from(source).toString('utf8');
}

function decodeQuotedPrintable(value: string): string {
  const bytes: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === '=' && value[index + 1] === '\r' && value[index + 2] === '\n') { index += 2; continue; }
    if (value[index] === '=' && value[index + 1] === '\n') { index += 1; continue; }
    const encoded = value.slice(index + 1, index + 3);
    if (value[index] === '=' && /^[0-9A-F]{2}$/i.test(encoded)) {
      bytes.push(parseInt(encoded, 16));
      index += 2;
    } else {
      bytes.push(...Buffer.from(value[index], 'utf8'));
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function decodeHtml(value: string): string {
  return value.replace(/<\s*br\s*\/?\s*>/gi, '\n').replace(/<\/(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'");
}

function decodePart(part: string): { contentType: string; text: string } {
  const separator = part.search(/\r?\n\r?\n/);
  const headers = separator < 0 ? '' : part.slice(0, separator);
  let text = separator < 0 ? part : part.slice(separator).replace(/^\r?\n\r?\n/, '');
  if (/content-transfer-encoding:\s*base64/i.test(headers)) {
    try { text = Buffer.from(text.replace(/\s/g, ''), 'base64').toString('utf8'); } catch { /* Keep best-effort body. */ }
  } else if (/content-transfer-encoding:\s*quoted-printable/i.test(headers)) {
    text = decodeQuotedPrintable(text);
  }
  return { contentType: headers.match(/content-type:\s*([^;\r\n]+)/i)?.[1]?.trim().toLowerCase() || '', text };
}

function cleanReplyBody(source: Buffer | Uint8Array | string): string {
  const raw = asRawString(source);
  const separator = raw.search(/\r?\n\r?\n/);
  const headers = separator < 0 ? '' : raw.slice(0, separator);
  const body = separator < 0 ? raw : raw.slice(separator).replace(/^\r?\n\r?\n/, '');
  const boundary = headers.match(/boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
  let text = '';
  if (boundary) {
    const boundaryValue = boundary[1] || boundary[2];
    const parts = body.split(new RegExp(`--${boundaryValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?\\s*`));
    const decoded = parts.map(decodePart);
    text = decoded.find((part) => part.contentType.startsWith('text/plain'))?.text
      || decoded.find((part) => part.contentType.startsWith('text/html'))?.text
      || '';
    if (!decoded.some((part) => part.contentType.startsWith('text/plain')) && text) text = decodeHtml(text);
  } else {
    const decoded = decodePart(`${headers}\r\n\r\n${body}`);
    text = decoded.contentType.startsWith('text/html') ? decodeHtml(decoded.text) : decoded.text;
  }
  const cleaned: string[] = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (/^\s*>/.test(line)
      || /^\s*On\s.+wrote:\s*$/i.test(line)
      || /^\s*-{2,}\s*Forwarded message\s*-{2,}\s*$/i.test(line)
      || /^\s*-{2,}\s*Original Message\s*-{2,}\s*$/i.test(line)) break;
    if (/^--[^\s]+--?\s*$/.test(line) || /^content-(?:type|transfer-encoding):/i.test(line)) continue;
    cleaned.push(line);
  }
  return cleaned.join('\n').replace(/[ \t]+\n/g, '\n').trim() || '(Reply received — open Gmail for full formatting)';
}

function referenceTokens(subject: string): string[] {
  const values = [...subject.matchAll(/\b(?:REF(?:ERENCE)?\s*)?[[(]?([A-Z0-9]+(?:-[A-Z0-9]+)*)[)\]]?/gi)]
    .map((match) => match[1].toUpperCase())
    .filter((token) => token.length >= 6 && (/[0-9]/.test(token) || token.includes('-')));
  return [...new Set(values)];
}

function collectExternalSenders(envelope: any): string[] {
  const from = (envelope?.from || []).map((item: any) => item?.address).filter(isValidEmail).map((address: string) => address.trim().toLowerCase());
  if (from.length && from.every((address: string) => isAutomatedSender(address))) return [];
  const replyTo = (envelope?.replyTo || []).map((item: any) => item?.address).filter(isValidEmail).map((address: string) => address.trim().toLowerCase());
  return [...new Set([...from, ...replyTo])].filter(address => !OWN_ADDRESSES.has(address) && !isAutomatedSender(address));
}

function findSubmission(submissions: Record<string, any>[], subject: string, senderEmails: string[], preferredSubmissionId = ''): { submission: Record<string, any>; senderEmail: string } | undefined {
  const emailMatches = submissions.flatMap(submission => {
    if (String(submission.status || '').toLowerCase() === 'archived') return [];
    const matchedEmail = senderEmails.find(email => contactEmails(submission).includes(email));
    return matchedEmail ? [{ submission, senderEmail: matchedEmail }] : [];
  });
  const tokens = referenceTokens(subject);
  const referenceMatch = emailMatches.find(({ submission }) => submissionReferenceValues(submission).some(reference => tokens.includes(reference)));
  return referenceMatch || emailMatches.find(({ submission }) => String(submission.id) === preferredSubmissionId) || emailMatches[0];
}

async function readThread(request: Request) {
  try {
    const supabase = createServerSupabase();
    const params = new URL(request.url).searchParams;
    const submissionId = params.get('submissionId');
    const requestedEmail = params.get('clientEmail')?.trim().toLowerCase() || '';
    if (!submissionId || !isValidEmail(requestedEmail)) return NextResponse.json({ ok: true, emails: [] });
    let query = supabase.from('submission_emails')
      .select('id,submission_id,direction,sender_email,recipient_email,subject,body,message_id,sent_at,is_read');
    query = query.eq('submission_id', submissionId);
    const { data, error } = await query.order('sent_at', { ascending: true });
    if (error) throw new Error(error.message);
    const emails = (data || []).filter(email => String(email.sender_email || '').trim().toLowerCase() === requestedEmail || String(email.recipient_email || '').trim().toLowerCase() === requestedEmail);
    return NextResponse.json({ ok: true, emails });
  } catch (err: any) {
    const detail = getErrorDetail(err);
    return NextResponse.json({ ok: false, error: detail }, { status: 200 });
  }
}

async function syncEmails(request: Request) {
  let requestBody: Record<string, unknown> = {};
  if (request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    requestBody = { submissionId: params.get('submissionId') || '', clientEmail: params.get('clientEmail') || '' };
  } else {
    try {
      const parsed: unknown = await request.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) requestBody = parsed as Record<string, unknown>;
    } catch { /* An empty body syncs the recent inbox. */ }
  }
  const requestedSubmissionId = typeof requestBody.submissionId === 'string' ? requestBody.submissionId : '';
  const deepScan = requestBody.deep === true;
  const requestedClientEmail = typeof requestBody.clientEmail === 'string' ? requestBody.clientEmail.trim().toLowerCase() : '';
  const imapUser = process.env.SMTP_USER || process.env.GMAIL_USER;
  const imapPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (!imapUser || !imapPass) return NextResponse.json({ ok: true, scannedCount: 0, matchedCount: 0, syncedCount: 0, alreadySavedCount: 0, newInboundReplies: [] });
  const imapHost = (process.env.IMAP_HOST || process.env.SMTP_HOST || 'imap.gmail.com')
    .replace(/^https?:\/\//i, '')
    .replace(/^smtp\./i, 'imap.')
    .split('/')[0]
    .trim() || 'imap.gmail.com';

  let client: ImapFlow | null = null;
  let syncedCount = 0;
  let scannedCount = 0;
  let matchedCount = 0;
  let alreadySavedCount = 0;
  let lastError = '';
  const matchedDetails: Array<{ sender: string; subject: string; status: 'saved' | 'already_saved' | 'skipped' }> = [];
  const newInboundReplies: Array<{ id?: string; submissionId: string; senderEmail: string; subject: string; messageId: string }> = [];
  const sampleSenders = new Set<string>();
  try {
    const imapClient = new ImapFlow({
      host: imapHost,
      port: 993,
      secure: true,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
      auth: { user: imapUser, pass: imapPass },
      logger: false,
    });
    client = imapClient;
    imapClient.on('error', (error) => { console.error('IMAP socket error:', error); });
    await imapClient.connect();
    const messages = [] as Array<{ envelope: any; source: Buffer | Uint8Array; seq: number }>;
    const seenMessageIds = new Set<string>();
    const seenUidKeys = new Set<string>();
    const fetchLatestFromMailbox = async (mailboxPath: string) => {
      await imapClient.mailboxOpen(mailboxPath);
      const total = imapClient.mailbox ? imapClient.mailbox.exists : 0;
      if (total <= 0) return;
      const limit = request.method === 'GET' ? 20 : deepScan ? 50 : 15;
      const start = Math.max(1, total - (limit - 1));
      for await (const msg of imapClient.fetch(`${start}:*`, { envelope: true, source: true, uid: true })) {
        if (!msg.envelope || !msg.source) continue;
        const rawSource = asRawString(msg.source);
        const fromAddress = String(msg.envelope.from?.[0]?.address || '').toLowerCase();
        const hasExternalForward = /^(?:x-forwarded-for|delivered-to):[^\\r\\n]*horizonenrollments\\.csda@gmail\\.com/im.test(rawSource);
        if (fromAddress === 'courseregistration.csda@gmail.com' && !hasExternalForward) continue;
        const uidKey = `${mailboxPath}:${msg.uid}`;
        const messageId = String(msg.envelope.messageId || '').trim().toLowerCase()
          || createHash('sha256').update(asRawString(msg.source)).digest('hex');
        if (seenUidKeys.has(uidKey) || seenMessageIds.has(messageId)) continue;
        seenUidKeys.add(uidKey);
        seenMessageIds.add(messageId);
        messages.push({ envelope: msg.envelope, source: msg.source, seq: msg.seq });
      }
    };
    await fetchLatestFromMailbox('INBOX');
    const mailboxes = await imapClient.list();
    const allMail = mailboxes.find((mailbox) => mailbox.path === '[Gmail]/All Mail' || mailbox.name === 'All Mail');
    if (allMail) await fetchLatestFromMailbox(allMail.path);
    scannedCount = messages.length;
    const supabase = createServerSupabase();

    const { data: submissions, error: submissionsError } = await supabase.from('submissions')
      .select('id, app_source, reference_id, client_email, email, status, raw_payload, created_at').order('created_at', { ascending: false }).limit(500);
    if (submissionsError) throw new Error(submissionsError.message);
    const candidateSubmissions = submissions || [];

    for (const msg of messages) {
      const rawSource = asRawString(msg.source);
      const externalSenders = collectExternalSenders(msg.envelope);
      for (const sender of externalSenders) {
        if (sampleSenders.size < 5) sampleSenders.add(sender);
      }
      if (!externalSenders.length) continue;
      const subject = String(msg.envelope.subject || '(no subject)');
      const requestedSubmission = requestedSubmissionId
        ? candidateSubmissions.find((submission) => String(submission.id) === requestedSubmissionId)
        : undefined;
      const requestedContactEmails = requestedSubmission ? contactEmails(requestedSubmission) : [];
      let matched: { submission: Record<string, any>; senderEmail: string } | undefined;
      if (requestedSubmissionId) {
        if (requestedSubmission && isValidEmail(requestedClientEmail) && requestedContactEmails.includes(requestedClientEmail) && externalSenders.includes(requestedClientEmail) && String(requestedSubmission.status||'').toLowerCase()!=='archived') {
          matched = { submission: requestedSubmission, senderEmail: requestedClientEmail };
        }
      } else {
        matched = findSubmission(candidateSubmissions, subject, externalSenders, requestedSubmissionId);
      }
      if (!matched) continue;
      matchedCount += 1;
      const submission = matched.submission;
      const externalSenderEmail = matched.senderEmail || externalSenders[0];
      const sentAtIso = msg.envelope.date instanceof Date && !Number.isNaN(msg.envelope.date.getTime())
        ? msg.envelope.date.toISOString() : new Date().toISOString();
      const rawMsgId = (msg.envelope?.messageId || '').trim();
      const uniqueMessageId = rawMsgId ? `in:${rawMsgId}` : `in:${submission.id}:${externalSenderEmail}:${sentAtIso}`;
      const { data: existing, error: lookupError } = await supabase.from('submission_emails')
        .select('id').eq('message_id', uniqueMessageId).maybeSingle();
      if (lookupError) throw new Error(lookupError.message);
      if (existing) {
        alreadySavedCount += 1;
        matchedDetails.push({ sender: externalSenderEmail, subject, status: 'already_saved' });
        continue;
      }

      const cleanBody = cleanReplyBody(rawSource);
      const { data: insertedEmail, error: insertError } = await supabase.from('submission_emails').insert({
        submission_id: submission.id,
        direction: 'inbound',
        sender_email: externalSenderEmail,
        recipient_email: imapUser.toLowerCase(),
        subject,
        body: cleanBody,
        message_id: uniqueMessageId,
        is_read: false,
        sent_at: sentAtIso,
      }).select('id').single();
      if (insertError) {
        lastError = insertError.message;
        matchedDetails.push({ sender: externalSenderEmail, subject, status: 'skipped' });
        return NextResponse.json({ ok: false, error: insertError.message, insertError: insertError.message, scannedCount, matchedCount, syncedCount, alreadySavedCount, matchedDetails }, { status: 200 });
      }
      syncedCount += 1;
      matchedDetails.push({ sender: externalSenderEmail, subject, status: 'saved' });
      newInboundReplies.push({ id: insertedEmail?.id ? String(insertedEmail.id) : undefined, submissionId: String(submission.id), senderEmail: externalSenderEmail, subject, messageId: uniqueMessageId });
    }

    return NextResponse.json({ ok: true, scannedCount, matchedCount, syncedCount, alreadySavedCount, matchedDetails, lastError, sampleSenders: [...sampleSenders].slice(0, 5), newInboundReplies });
  } catch (err: any) {
    console.error('Gmail IMAP sync failed:', err);
    const detail = getErrorDetail(err);
    return NextResponse.json({ ok: false, error: detail }, { status: 200 });
  } finally {
    if (client) {
      try { await client.logout(); } catch (logoutError) { console.error('IMAP logout error:', logoutError); }
    }
  }
}

export async function GET(request: Request) {
  if (!isAuthorizedRegistrarRequest(request, { allowCron: true })) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  const syncResponse = await syncEmails(request);
  const syncResult = await syncResponse.json();
  const submissionId = new URL(request.url).searchParams.get('submissionId');
  if (!submissionId || syncResult?.ok === false) return NextResponse.json(syncResult, { status: 200 });
  const threadResponse = await readThread(request);
  const threadResult = await threadResponse.json();
  if (threadResult?.ok === false) return NextResponse.json(threadResult, { status: 200 });
  return NextResponse.json({ ...syncResult, emails: threadResult.emails || [] }, { status: 200 });
}

export async function POST(request: Request) {
  if (!isAuthorizedRegistrarRequest(request, { allowCron: true })) return NextResponse.json({ error: 'Unauthorized — registrar login required.' }, { status: 401 });
  return syncEmails(request);
}
