'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { proofFromSessionStorage } from '@/lib/vaultProofClient';
import { recalculateRemainingSchedule, type ScheduleTranche } from '@/lib/scheduleCascade';

import { safeDateFormat } from '@/lib/safeDateFormat';
type PaymentRow = {
  id: string;
  payment_date: string;
  method: string;
  or_reference: string;
  amount: number | string;
  confirmed_by: string;
  receipt_url?: string | null;
  notes?: string;
  confirmed_at?: string;
};

type ScheduleVersion = {
  submission_id: string;
  version_number: number;
  version_label: string;
  schedule_snapshot: ScheduleTranche[];
  [key: string]: unknown;
};

type PaymentsLedgerProps = {
  submissionId: string;
  referenceId: string;
  appId: string;
  studentName: string;
  netTotal: number;
  recipientEmail: string;
  originalSchedule: ScheduleTranche[];
  callVerified: boolean;
  promoHoldActive: boolean;
  selfieVerified: boolean;
  onRequireSelfieVerification?: () => void;
  onPaymentRecorded?: () => void | Promise<void>;
  onScheduleUpdated?: (latestSchedule: ScheduleVersion | null) => void;
};

const money = (value: number) => `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function PaymentsLedger({ submissionId, referenceId, appId, studentName, netTotal, recipientEmail, originalSchedule, callVerified, promoHoldActive, selfieVerified, onRequireSelfieVerification, onPaymentRecorded, onScheduleUpdated }: PaymentsLedgerProps) {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [latestSchedule, setLatestSchedule] = useState<ScheduleVersion | null>(null);
  const [previewSchedule, setPreviewSchedule] = useState<ScheduleTranche[]>([]);
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState('Cash');
  const [orReference, setOrReference] = useState('');
  const [amount, setAmount] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [registrarName, setRegistrarName] = useState('');
  useEffect(() => { const proof = proofFromSessionStorage(); if (proof && selfieVerified) setRegistrarName(proof.registrar_name); }, [selfieVerified]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [scheduleCopyState, setScheduleCopyState] = useState<'ready' | 'sending' | 'sent' | 'error' | ''>('');
  const [scheduleCopyError, setScheduleCopyError] = useState('');
  const scheduleCopyIdempotencyKey = useRef('');
  const scheduleUpdatedRef = useRef(onScheduleUpdated);
  scheduleUpdatedRef.current = onScheduleUpdated;

  const totalReceived = useMemo(() => payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0), [payments]);
  const balance = Math.max(0, netTotal - totalReceived);
  const previewPaidTotal = totalReceived + (Number(amount) || 0);
  const previewBalanceDue = Math.max(0, Math.round((netTotal - previewPaidTotal) * 100) / 100);
  const previewUnpaidSum = previewSchedule.filter((stage) => stage.status === 'UNPAID').reduce((sum, stage) => sum + (Number(stage.amountDue) || 0), 0);
  const previewMatchesBalance = Math.abs(Math.round(previewUnpaidSum * 100) / 100 - previewBalanceDue) < 0.005;

  const refreshPayments = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/payments?submissionId=${encodeURIComponent(submissionId)}`);
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Unable to load payment records.');
      const nextPayments = Array.isArray(result.payments) ? result.payments as PaymentRow[] : [];
      setPayments(nextPayments);
      const version = result.latestSchedule && typeof result.latestSchedule === 'object' ? result.latestSchedule as ScheduleVersion : null;
      setLatestSchedule(version);
      scheduleUpdatedRef.current?.(version);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to load payment records.');
    } finally {
      setLoading(false);
    }
  }, [submissionId]);

  useEffect(() => { void refreshPayments(); }, [refreshPayments]);

  useEffect(() => {
    if (!receiptFile) { setPreviewUrl(''); return; }
    const url = URL.createObjectURL(receiptFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [receiptFile]);

  useEffect(() => {
    if (!confirmOpen && !lightboxUrl) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setConfirmOpen(false);
        setLightboxUrl('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmOpen, lightboxUrl]);

  async function convertToWebp(file: File): Promise<File> {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) { bitmap.close(); throw new Error('Unable to prepare the deposit slip image.'); }
    context.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height);
    bitmap.close();
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Unable to convert the deposit slip to WebP.')), 'image/webp', 0.86);
    });
    if (blob.type !== 'image/webp') throw new Error('This browser could not convert the deposit slip to WebP.');
    return new File([blob], 'deposit-slip.webp', { type: 'image/webp', lastModified: Date.now() });
  }

  async function handleReceiptChange(file?: File) {
    setError('');
    if (!file) { setReceiptFile(null); return; }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Choose a PNG, JPG, or WebP deposit slip image.');
      return;
    }
    try { setReceiptFile(await convertToWebp(file)); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to convert deposit slip.'); }
  }

  function handleOpenConfirmModal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selfieVerified) { setError('Live Registrar Selfie verification is required before recording a payment.'); onRequireSelfieVerification?.(); return; }
    if (promoHoldActive) { setError('Payment entry is on hold until the conditional promo is verified or reverted.'); return; }
    if (!callVerified) { setError('Verify the enrollment by phone before recording a payment.'); return; }
    setError('');
    if (!paymentDate || !method.trim() || !orReference.trim() || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      setError('Enter a valid date, method, OR / Reference #, and amount greater than zero.');
      return;
    }
    const confirmed = [...payments].sort((left, right) => (left.confirmed_at || '').localeCompare(right.confirmed_at || ''));
    const sourceSchedule = latestSchedule?.schedule_snapshot?.length ? latestSchedule.schedule_snapshot : originalSchedule;
    const baseSchedule = sourceSchedule.length ? sourceSchedule : [{ stageNumber: 1, stage: 'Payment 1', dueDate: 'Due date to be confirmed', share: '100%', amountDue: netTotal, status: 'UNPAID' as const }];
    const pendingPayment: PaymentRow = { id: 'pending', payment_date: paymentDate, confirmed_at: new Date().toISOString(), method, or_reference: orReference.trim(), amount: Number(amount), confirmed_by: registrarName.trim() || 'Pending confirmation' };
    setPreviewSchedule(recalculateRemainingSchedule(baseSchedule, [...confirmed, pendingPayment], netTotal));
    setConfirmOpen(true);
  }

  async function confirmPermanentRecord() {
    if (!selfieVerified) { setConfirmOpen(false); setError('Live Registrar Selfie verification is required before recording a payment.'); onRequireSelfieVerification?.(); return; }
    if (promoHoldActive || !callVerified) { setConfirmOpen(false); setError(promoHoldActive ? 'Payment entry is on hold until the conditional promo is resolved.' : 'Verify the enrollment by phone before recording a payment.'); return; }
    if (registrarName.trim().length < 2 || saving) return;
    setSaving(true);
    setError('');
    const body = new FormData();
    body.set('submission_id', submissionId);
    body.set('reference_id', referenceId);
    body.set('app_id', appId || 'unknown');
    body.set('payment_date', paymentDate);
    body.set('method', method.trim());
    body.set('or_reference', orReference.trim());
    body.set('amount', String(Number(amount)));
    body.set('confirmed_by', registrarName.trim());
    const vaultProof = proofFromSessionStorage();
    if (vaultProof) {
      body.set('registrar_name', vaultProof.registrar_name);
      body.set('selfie_path', vaultProof.selfie_path);
      body.set('selfie_url', vaultProof.selfie_url);
    }
    body.set('net_total', String(netTotal));
    body.set('originalSchedule', JSON.stringify(originalSchedule));
    body.set('revisedSchedule', JSON.stringify(previewSchedule));
    if (receiptFile) body.set('receipt', receiptFile, 'deposit-slip.webp');
    try {
      const response = await fetch('/api/payments', { method: 'POST', body });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || (response.status === 409 ? 'Duplicate OR / Bank Reference #.' : 'Unable to record payment.'));
      const updatedVersion = result.latestSchedule && typeof result.latestSchedule === 'object' ? result.latestSchedule as ScheduleVersion : null;
      setLatestSchedule(updatedVersion);
      setScheduleCopyState(updatedVersion && recipientEmail ? 'ready' : '');
      setScheduleCopyError('');
      scheduleUpdatedRef.current?.(updatedVersion);
      await refreshPayments();
      setConfirmOpen(false);
      setPaymentDate(new Date().toISOString().slice(0, 10));
      setMethod('Cash');
      setOrReference('');
      setAmount('');
      setReceiptFile(null);
      setRegistrarName('');
      await onPaymentRecorded?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to record payment.');
    } finally {
      setSaving(false);
    }
  }

  async function sendUpdatedScheduleCopy() {
    const version = latestSchedule;
    if (!version || !recipientEmail || scheduleCopyState === 'sending') return;
    setScheduleCopyState('sending');
    setScheduleCopyError('');
    if (!scheduleCopyIdempotencyKey.current) scheduleCopyIdempotencyKey.current = crypto.randomUUID();
    try {
      const threadResponse = await fetch(`/api/sync-emails?submissionId=${encodeURIComponent(submissionId)}&clientEmail=${encodeURIComponent(recipientEmail)}`);
      const threadResult = await threadResponse.json().catch(() => ({}));
      const thread = Array.isArray(threadResult.emails) ? threadResult.emails.filter((email: any) => String(email.submission_id) === String(submissionId)) : [];
      const ordered = [...thread].sort((a: any, b: any) => new Date(a.sent_at || 0).getTime() - new Date(b.sent_at || 0).getTime());
      const latest = [...ordered].reverse().find((email: any) => typeof email.message_id === 'string' && email.message_id.trim());
      const originalSubject = ordered.find((email: any) => typeof email.subject === 'string' && email.subject.trim())?.subject?.trim();
      if (!latest?.message_id || !originalSubject) throw new Error('No existing email thread found. The schedule copy was not sent to avoid creating a new thread.');
      const subject = /^Re:/i.test(originalSubject) ? originalSubject : `Re: ${originalSubject}`;
      const scheduleLines = (version.schedule_snapshot || []).map((stage: any) => `${stage.stage}: ${stage.dueDate || '—'} · ${stage.share || ''} · ₱${Number(stage.paidAmount ?? stage.amountDue ?? 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })} · ${stage.status || 'UNPAID'}${stage.orReference ? ` · OR ${stage.orReference}` : ''}`).join('\\n');
      const messageBody = `Updated payment schedule for ${studentName || 'the student'} (Ref ${referenceId})\\n${version.version_label}\\nNet total: ${money(Number(version.net_total))}\\nTotal paid: ${money(Number(version.total_paid))}\\nBalance due: ${money(Number(version.balance_due))}\\n\\n${scheduleLines}`;
      const response = await fetch('/api/send-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idempotencyKey: scheduleCopyIdempotencyKey.current, to: recipientEmail, subject, rootSubject: originalSubject, submissionId, threadLocked: true, in_reply_to: latest.message_id, references: ordered.map((email: any) => email.message_id).filter(Boolean), body: messageBody }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || response.status === 202 || result.retrySameKey) {
        if (response.status === 409) scheduleCopyIdempotencyKey.current = '';
        throw new Error(result.warning || result.error || 'Email delivery is not confirmed yet; retry with the same key.');
      }
      setScheduleCopyState('sent');
      scheduleCopyIdempotencyKey.current = '';
      if (typeof result.warning === 'string') setScheduleCopyError(result.warning);
    } catch (caught) {
      setScheduleCopyError(caught instanceof Error ? caught.message : 'Unable to send schedule copy.');
      setScheduleCopyState('error');
    }
  }

  return <section className="mt-4 overflow-hidden rounded-2xl border border-zinc-200" aria-labelledby="payments-ledger-title">
    <div className="border-b bg-zinc-50 px-4 py-3"><h4 id="payments-ledger-title" className="text-xs font-bold uppercase tracking-[.12em] text-zinc-800">PAYMENTS RECEIVED</h4></div>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-xs">
        <thead className="bg-white text-[9px] font-bold tracking-wider text-zinc-500"><tr><th className="p-2.5">DATE</th><th className="p-2.5">METHOD</th><th className="p-2.5">OR / REFERENCE #</th><th className="p-2.5 text-right">AMOUNT</th><th className="p-2.5">CONFIRMATION</th><th className="p-2.5">RECEIPT</th></tr></thead>
        <tbody>{payments.map((payment) => <tr key={payment.id} className="border-t">
          <td className="whitespace-nowrap p-2.5">{safeDateFormat(`${payment.payment_date}T00:00:00`)}</td>
          <td className="p-2.5">{payment.method}</td>
          <td className="break-all p-2.5">{payment.or_reference}</td>
          <td className="whitespace-nowrap p-2.5 text-right tabular-nums">{money(Number(payment.amount) || 0)}</td>
          <td className="p-2.5"><span className="inline-flex rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-800">Confirmed by {payment.confirmed_by}</span></td>
          <td className="p-2.5">{payment.receipt_url ? <button type="button" onClick={() => setLightboxUrl(payment.receipt_url || '')} className="rounded-[10px] border border-zinc-300 px-2.5 py-1.5 text-[10px] font-semibold hover:bg-zinc-50">View Slip</button> : '—'}</td>
        </tr>)}</tbody>
      </table>
      {!loading && payments.length === 0 && <p className="px-4 py-5 text-center text-xs text-zinc-500">No permanent payments recorded yet.</p>}
      {loading && <p className="px-4 py-5 text-center text-xs text-zinc-500">Loading payment records…</p>}
    </div>

    {error && !confirmOpen && <div role="alert" className="mx-3 mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</div>}
    <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-white px-4 py-3 text-xs"><span>Total received <strong className="tabular-nums">{money(totalReceived)}</strong></span><span className="rounded-md bg-amber-50 px-3 py-2 font-bold text-zinc-900">Balance still due · {money(balance)}</span></div>
    {scheduleCopyState && <div role="status" className="border-t bg-emerald-50 px-4 py-3 text-xs text-emerald-900"><div className="flex flex-wrap items-center justify-between gap-2"><span>{scheduleCopyState === 'sent' ? `Sent to ${recipientEmail} in Thread ✓${scheduleCopyError ? ` · ${scheduleCopyError}` : ''}` : scheduleCopyState === 'sending' ? `Sending updated schedule to ${recipientEmail}…` : scheduleCopyState === 'error' ? scheduleCopyError : `New schedule version saved. Send an updated copy to ${recipientEmail} in the existing thread.`}</span>{scheduleCopyState !== 'sent' && scheduleCopyState !== 'sending' && <button type="button" onClick={() => void sendUpdatedScheduleCopy()} className="inline-flex min-h-11 items-center rounded-[10px] border border-emerald-800 bg-white px-3 py-2 font-semibold">Send Updated Schedule Copy to Recipient (In-Thread)</button>}</div></div>}

    {(!callVerified || promoHoldActive) && <div className="mx-3 mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-950">{promoHoldActive ? 'Pending Promo Verification — payment entry is on hold.' : 'Call-Before-Pay: verify the enrollment by phone before recording payment.'}</div>}
    <div className="payment-entry-form border-t bg-zinc-50 p-3 print:hidden">
      <form onSubmit={handleOpenConfirmModal} className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        <label className="text-[10px] font-medium text-zinc-600">Date<input required type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} className="mt-1 w-full rounded-[10px] border border-zinc-300 bg-white px-2 py-2 text-xs" /></label>
        <label className="text-[10px] font-medium text-zinc-600">Method<select required value={method} onChange={(event) => setMethod(event.target.value)} className="mt-1 w-full rounded-[10px] border border-zinc-300 bg-white px-2 py-2 text-xs"><option>Cash</option><option>Bank Transfer</option><option>Security Bank Transfer</option><option>GCash</option></select></label>
        <label className="text-[10px] font-medium text-zinc-600">OR / Reference #<input required value={orReference} onChange={(event) => setOrReference(event.target.value)} className="mt-1 w-full rounded-[10px] border border-zinc-300 bg-white px-2 py-2 text-xs" /></label>
        <label className="text-[10px] font-medium text-zinc-600">Amount ₱<input required min="0.01" step="0.01" type="number" value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-1 w-full rounded-[10px] border border-zinc-300 bg-white px-2 py-2 text-xs" /></label>
        <div className="flex min-w-0 flex-col justify-end gap-1 text-[10px] font-medium text-zinc-600"><label htmlFor={`receipt-${submissionId}`} className="cursor-pointer">Attach Deposit Slip</label><input id={`receipt-${submissionId}`} type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void handleReceiptChange(event.target.files?.[0])} className="w-full min-w-0 text-[10px] file:mr-2 file:rounded-[10px] file:border-0 file:bg-white file:px-2 file:py-2 file:text-[10px] file:font-semibold" />{receiptFile && <div className="flex min-w-0 items-center gap-2 rounded-md border bg-white p-1.5"><span className="truncate" title={receiptFile.name}>{receiptFile.name} · {(receiptFile.size / 1024).toFixed(0)} KB WebP</span><button type="button" onClick={() => setReceiptFile(null)} aria-label="Clear deposit slip" className="ml-auto shrink-0 rounded-[10px] px-1.5 text-sm text-zinc-600 hover:bg-zinc-100">×</button></div>}</div>
        <button type="submit" disabled={!callVerified || promoHoldActive || !selfieVerified} className="tactile-btn tactile-btn--light self-end rounded-[10px] border border-zinc-300 bg-white px-3 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50">+ Record Payment · Add</button>
      </form>
      {error && <div role="alert" className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</div>}
    </div>
    {!selfieVerified&&<div className="mx-3 my-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900 md:hidden"><p>Capture a live registrar selfie in the Payment &amp; Audit Vault before recording a payment.</p><button type="button" onClick={onRequireSelfieVerification} className="mt-2 min-h-11 rounded-[10px] border border-amber-800 px-3 py-2 font-semibold">Open selfie verification</button></div>}

    {confirmOpen && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-3 sm:p-4 print:hidden" onMouseDown={(event) => { if (event.target === event.currentTarget) setConfirmOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="payment-confirm-title" className="max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 sm:p-5 shadow-2xl">
        <h2 id="payment-confirm-title" className="text-lg font-bold text-zinc-900">Confirm Permanent Payment &amp; Registrar Attribution</h2>
        <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2"><div><dt className="text-xs text-zinc-500">Student / Ref ID</dt><dd className="font-semibold">{studentName || 'Student'} · {referenceId}</dd></div><div><dt className="text-xs text-zinc-500">Date</dt><dd className="font-semibold">{paymentDate}</dd></div><div><dt className="text-xs text-zinc-500">Method</dt><dd className="font-semibold">{method}</dd></div><div><dt className="text-xs text-zinc-500">OR / Reference #</dt><dd className="break-all font-semibold">{orReference}</dd></div><div><dt className="text-xs text-zinc-500">Amount</dt><dd className="font-bold">{money(Number(amount) || 0)}</dd></div><div><dt className="text-xs text-zinc-500">Deposit Slip Attached</dt><dd className="font-semibold">{receiptFile ? 'Yes' : 'No'}</dd></div></dl>
        <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs font-semibold leading-5 text-amber-950">PERMANENT RECORD RULE: Once confirmed, this payment entry, deposit slip, and your registrar name will be permanently locked in the database and CANNOT be edited or deleted.</p>
        <section className="mt-4 rounded-2xl border border-zinc-200 p-3" aria-label="Updated payment schedule preview"><h3 className="text-sm font-bold">Updated Payment Schedule Preview <span className="font-medium text-zinc-600">(Net Total Locked at {money(netTotal)})</span></h3><div className="mt-2 overflow-x-auto"><table className="w-full min-w-[470px] text-left text-xs"><thead className="bg-zinc-50 text-[10px] uppercase text-zinc-500"><tr><th className="p-2">Stage</th><th className="p-2">Due Date</th><th className="p-2 text-right">Amount ₱</th><th className="p-2">State</th></tr></thead><tbody>{previewSchedule.map((stage, index) => <tr key={`${stage.stageNumber}-${index}`} className="border-t"><td className="p-2 font-medium">{stage.stage}</td><td className="p-2">{stage.status === 'UNPAID' ? <input aria-label={`${stage.stage} due date`} value={stage.dueDate} onChange={(event) => setPreviewSchedule(current => current.map((item, rowIndex) => rowIndex === index ? { ...item, dueDate: event.target.value } : item))} className="w-32 rounded-[10px] border border-zinc-300 px-2 py-1" /> : stage.paidDate || stage.dueDate}</td><td className="p-2 text-right tabular-nums">{stage.status === 'UNPAID' ? <input aria-label={`${stage.stage} amount`} type="number" min="0" step="0.01" value={stage.amountDue} onChange={(event) => setPreviewSchedule(current => current.map((item, rowIndex) => rowIndex === index ? { ...item, amountDue: Number(event.target.value) || 0 } : item))} className="w-28 rounded-[10px] border border-zinc-300 px-2 py-1 text-right" /> : <strong>{money(Number(stage.paidAmount ?? stage.amountDue) || 0)}</strong>}</td><td className="p-2"><span className={`rounded-md px-2 py-1 text-[10px] font-bold ${stage.status === 'PAID' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{stage.status === 'PAID' ? `PAID${stage.orReference ? ` · ${stage.orReference}` : ''}` : 'UNPAID'}</span></td></tr>)}</tbody></table></div><div role="status" className={`mt-2 rounded-md px-2.5 py-2 text-xs font-semibold ${previewMatchesBalance ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{previewMatchesBalance ? `✓ Remaining Unpaid Sum ${money(previewUnpaidSum)} === Balance Due ${money(previewBalanceDue)}` : `Adjust unpaid amounts so their total equals Balance Due ${money(previewBalanceDue)} (currently ${money(previewUnpaidSum)}).`}</div></section>
        <fieldset className="mt-4"><legend className="text-sm font-semibold">Confirming Registrar Name</legend><div className="mt-2 flex flex-wrap gap-2">{['Noelle Quitos', 'Jofel Valencia'].map((name) => <button key={name} type="button" onClick={() => setRegistrarName(name)} className={`rounded-[10px] border px-3 py-1.5 text-xs font-medium ${registrarName === name ? 'border-blue-700 bg-blue-50 text-blue-800' : 'border-zinc-300 bg-white text-zinc-700'}`}>{name}</button>)}</div><label className="mt-3 block text-xs text-zinc-600">Enter or confirm registrar name<input autoFocus value={registrarName} onChange={(event) => setRegistrarName(event.target.value)} minLength={2} className="mt-1 w-full rounded-[10px] border border-zinc-300 px-3 py-2 text-sm text-zinc-900" /></label></fieldset>
        {error && <div role="alert" className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</div>}
        <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" disabled={saving} onClick={() => setConfirmOpen(false)} className="rounded-[10px] border border-zinc-300 px-4 py-2.5 text-xs font-semibold text-zinc-700">Cancel / Deny</button><button type="button" disabled={saving || registrarName.trim().length < 2 || !previewMatchesBalance} onClick={() => void confirmPermanentRecord()} className="rounded-[10px] bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">{saving ? 'Recording…' : 'Confirm Permanent Record'}</button></div>
      </section>
    </div>}

    {lightboxUrl && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/90 p-4 print:hidden" role="dialog" aria-modal="true" aria-label="Deposit slip preview" onMouseDown={(event) => { if (event.target === event.currentTarget) setLightboxUrl(''); }}><button type="button" onClick={() => setLightboxUrl('')} aria-label="Close deposit slip preview" className="absolute right-4 top-4 rounded-[10px] bg-white px-3 py-1.5 text-xl text-zinc-900">×</button><img src={lightboxUrl} alt="Saved deposit slip" className="max-h-[90vh] max-w-[95vw] object-contain" /></div>}
  </section>;
}
