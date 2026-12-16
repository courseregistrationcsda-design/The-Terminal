import { NextRequest, NextResponse } from 'next/server';
import { ImapFlow } from 'imapflow';
import { createHash } from 'node:crypto';
import { supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';
const OWN_ADDRESSES = new Set([
  'courseregistration.csda@gmail.com',
  'horizonenrollments.csda@gmail.com',
]);

function payloadRecord(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) as Record<string, unknown>; } catch { return {}; }
  }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}

function collectEmails(value: unknown, key = ''): string[] {
  if (typeof value === 'string') {
    return /email/i.test(key) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? [value.trim().toLowerCase()] : [];
  }
  if (Array.isArray(value)) return value.flatMap((item) => collectEmails(item, key));
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([childKey, child]) => collectEmails(child, childKey));
  }
  return [];
}

function referenceTokens(value: string): string[] {
  return [...value.matchAll(/(CSDA-\d{8}-\d+|REF-[A-Z0-9-]+)|\[Ref\s+([A-Z0-9-]+)\]|\(([A-Z0-9]{8})\)/gi)]
    .map((match) => (match[1] || match[2] || match[3] || match[0]).replace(/[()[\]]/g, '').toUpperCase());
}

function decodeQuotedPrintable(value: string): string {
  return value.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function plainTextFromSource(source: Buffer | Uint8Array | string): string {
  const raw = Buffer.isBuffer(source) ? source.toString('utf8') : Buffer.from(source).toString('utf8');
  const separator = raw.search(/\r?\n\r?\n/);
  if (separator < 0) return raw;
  const headers = raw.slice(0, separator);
  const body = raw.slice(separator).replace(/^\r?\n\r?\n/, '');
  const boundary = headers.match(/boundary="?([^";\r\n]+)"?/i)?.[1];
  const parts = boundary ? body.split(`--${boundary}`) : [body];
  const plainPart = parts.find((part) => /content-type:\s*text\/plain/i.test(part)) || parts[0] || '';
  const partSeparator = plainPart.search(/\r?\n\r?\n/);
  const partHeaders = boundary ? (partSeparator >= 0 ? plainPart.slice(0, partSeparator) : '') : headers;
  let text = partSeparator >= 0 ? plainPart.slice(partSeparator).replace(/^\r?\n\r?\n/, '') : plainPart;
  if (/content-transfer-encoding:\s*base64/i.test(partHeaders)) {
    try { text = Buffer.from(text.replace(/\s/g, ''), 'base64').toString('utf8'); } catch { /* use original text */ }
  } else if (/content-transfer-encoding:\s*quoted-printable/i.test(partHeaders)) {
    text = decodeQuotedPrintable(text);
  }
  return text;
}

function cleanReplyBody(source: Buffer | Uint8Array | string): string {
  const lines = plainTextFromSource(source).replace(/\r/g, '').split('\n');
  const fresh: string[] = [];
  for (const line of lines) {
    if (/^\s*>/.test(line) || /^\s*On\s.+wrote:\s*$/i.test(line) || /^\s*-{2,}\s*Original Message\s*-{2,}\s*$/i.test(line)) break;
    fresh.push(line);
  }
  return fresh.join('\n').trim();
}

function matchesSubmissionReference(submission: Record<string, any>, tokens: string[]): boolean {
  if (!tokens.length) return false;
  const referenceHaystack = `${String(submission.reference_id || '')} ${JSON.stringify(submission.raw_payload || {})}`.toUpperCase();
  return tokens.some((token) => referenceHaystack.includes(token.toUpperCase()));
}

function extractForwardedSender(source: Buffer | Uint8Array | string): string {
  const raw = Buffer.isBuffer(source) ? source.toString('utf8') : Buffer.from(source).toString('utf8');
  const headers = [...raw.matchAll(/^From:\s*(.*)$/gim)].map((match) => match[1] || '');
  for (const header of headers) {
    const address = header.match(/<([^<>\s]+@[^<>\s]+)>/)?.[1] || header.match(/([^\s<>]+@[^\s<>]+)/)?.[1] || '';
    const normalized = address.trim().toLowerCase();
    if (normalized && !OWN_ADDRESSES.has(normalized)) return normalized;
  }
  return '';
}

function findSubmission(submissions: Record<string, any>[], subject: string, fromEmail: string): Record<string, any> | undefined {
  const tokens = referenceTokens(subject);
  if (tokens.length) {
    const byReference = submissions.find((submission) => matchesSubmissionReference(submission, tokens));
    if (byReference) return byReference;
  }
  return submissions.find((submission) => {
    if (String(submission.status || '').toLowerCase() === 'archived') return false;
    const raw = payloadRecord(submission.raw_payload);
    const emails = [submission.client_email, submission.email, ...collectEmails(raw)]
      .filter((email): email is string => typeof email === 'string')
      .map((email) => email.toLowerCase());
    return emails.includes(fromEmail.toLowerCase());
  });
}

export async function GET(request: NextRequest) {
  const submissionId = request.nextUrl.searchParams.get('submissionId');
  if (!submissionId) return NextResponse.json({ ok: true, emails: [] });
  const { data, error } = await supabase.from('submission_emails')
    .select('id,submission_id,direction,sender_email,recipient_email,subject,body,message_id,sent_at')
    .eq('submission_id', submissionId)
    .order('sent_at', { ascending: true });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, emails: data || [] });
}

export async function POST(request: NextRequest) {
  const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
  const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (!smtpUser || !smtpPass) {
    return NextResponse.json({ ok: true, syncedCount: 0, newInboundReplies: [], skipped: 'No IMAP credentials configured' });
  }

  let payload: Record<string, unknown> = {};
  try {
    const parsed: unknown = await request.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>;
  } catch { /* empty body requests a recent inbox scan */ }
  const requestedSubmissionId = typeof payload.submissionId === 'string' ? payload.submissionId : '';
  const requestedClientEmail = typeof payload.clientEmail === 'string' ? payload.clientEmail.trim().toLowerCase() : '';

  const { data: submissions, error: submissionsError } = await supabase.from('submissions')
    .select('*').order('created_at', { ascending: false }).limit(500);
  if (submissionsError) return NextResponse.json({ ok: false, error: submissionsError.message }, { status: 500 });
  let candidates = (submissions || []).filter((submission: Record<string, any>) => String(submission.status || '').toLowerCase() !== 'archived') as Record<string, any>[];
  if (requestedSubmissionId) candidates = candidates.filter((submission) => String(submission.id) === requestedSubmissionId);
  if (requestedClientEmail) {
    candidates = candidates.filter((submission) => {
      const emails = [submission.client_email, submission.email, ...collectEmails(payloadRecord(submission.raw_payload))]
        .filter((email): email is string => typeof email === 'string').map((email) => email.toLowerCase());
      return emails.includes(requestedClientEmail);
    });
  }

  const client = new ImapFlow({
    host: process.env.IMAP_HOST || 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: smtpUser, pass: smtpPass },
    logger: false,
  });
  let syncedCount = 0;
  const newInboundReplies: Array<{ submissionId: string; senderEmail: string; subject: string }> = [];
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const since = new Date(Date.now() - 14 * 86400 * 1000);
      const [unseenUids, seenUids] = await Promise.all([
        client.search({ since, seen: false }, { uid: true }),
        client.search({ since, seen: true }, { uid: true }),
      ]);
      const latestUids = [...new Set([...(unseenUids || []), ...(seenUids || [])])].sort((a, b) => a - b).slice(-40);
      const messages = [] as Array<{ envelope: any; source: Buffer | Uint8Array; uid: number }>;
      if (latestUids.length) {
        for await (const message of client.fetch(latestUids, { envelope: true, source: true }, { uid: true })) {
          if (message.envelope && message.source) messages.push({ envelope: message.envelope, source: message.source, uid: message.uid });
        }
      }

      const priorityEmail = requestedClientEmail || (requestedSubmissionId
        ? (() => { const target = candidates[0]; return target ? [target.client_email, target.email, ...collectEmails(payloadRecord(target.raw_payload))].find((item) => typeof item === 'string')?.toLowerCase() || '' : ''; })()
        : '');
      messages.sort((a, b) => {
        const aFrom = String(a.envelope.from?.[0]?.address || '').toLowerCase();
        const bFrom = String(b.envelope.from?.[0]?.address || '').toLowerCase();
        return Number(bFrom === priorityEmail) - Number(aFrom === priorityEmail);
      });

      for (const message of messages) {
        const envelopeReplyTo = String(message.envelope.replyTo?.[0]?.address || '').trim().toLowerCase();
        let fromEmail = envelopeReplyTo || String(message.envelope.from?.[0]?.address || '').trim().toLowerCase();
        if (fromEmail === 'horizonenrollments.csda@gmail.com' || fromEmail === 'courseregistration.csda@gmail.com' || fromEmail === smtpUser.toLowerCase()) {
          const forwardedSender = extractForwardedSender(message.source);
          if (forwardedSender) fromEmail = forwardedSender;
        }
        if (!fromEmail || OWN_ADDRESSES.has(fromEmail) || fromEmail === smtpUser.toLowerCase()) continue;
        const subject = String(message.envelope.subject || '(no subject)');
        const submission = findSubmission(candidates, subject, fromEmail);
        if (!submission) continue;
        const body = cleanReplyBody(message.source);
        if (!body) continue;
        const messageId = String(message.envelope.messageId || createHash('sha256').update(message.source).digest('hex'));
        const sentAt = message.envelope.date instanceof Date && !Number.isNaN(message.envelope.date.getTime())
          ? message.envelope.date.toISOString()
          : new Date().toISOString();
        const recipientEmail = String(message.envelope.to?.[0]?.address || smtpUser).toLowerCase();
        const { data, error } = await supabase.from('submission_emails').upsert({
          submission_id: submission.id,
          direction: 'inbound',
          sender_email: fromEmail,
          recipient_email: recipientEmail,
          subject,
          body,
          message_id: messageId,
          sent_at: sentAt,
        }, { onConflict: 'message_id', ignoreDuplicates: true }).select('id');
        if (error) {
          console.error('Unable to store inbound registrar email:', error);
          continue;
        }
        if (data?.length) {
          syncedCount += data.length;
          newInboundReplies.push({ submissionId: String(submission.id), senderEmail: fromEmail, subject });
        }
      }
    } finally {
      lock.release();
    }
  } catch (error) {
    console.error('Gmail IMAP sync failed:', error);
    return NextResponse.json({ ok: false, error: 'Unable to sync the Gmail inbox.' }, { status: 502 });
  } finally {
    try { await client.logout(); } catch { /* connection may already be closed */ }
  }

  return NextResponse.json({ ok: true, syncedCount, newInboundReplies });
}
