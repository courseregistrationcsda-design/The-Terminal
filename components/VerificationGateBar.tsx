'use client';

import { useEffect, useMemo, useState } from 'react';
import { proofFromSessionStorage } from '@/lib/vaultProofClient';

type Submission = Record<string, any>;
type Props = { submission: Submission; confirmedPaymentCount: number; standardRate?: number; totalPaid?: number; selfieVerified?: boolean; onRequireSelfieVerification?: () => void; onSubmissionChange: (values: Partial<Submission>) => void };

function notesOf(submission: Submission): string { return String(submission.registrar_notes || ''); }
function rawOf(submission: Submission): Record<string, any> {
  const raw = submission.raw_payload;
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}
export function isCallVerified(submission: Submission): boolean {
  return /CALL VERIFIED:/i.test(notesOf(submission)) || ['called', 'confirmed'].includes(String(submission.status || '').toLowerCase());
}
export function hasSeatLocked(submission: Submission): boolean {
  return /SEAT LOCKED:/i.test(notesOf(submission)) || String(submission.status || '').toLowerCase() === 'confirmed';
}
export function isPromoPending(submission: Submission): boolean {
  const notes = notesOf(submission);
  if (/PROMO APPROVED:|PROMO REVERTED:/i.test(notes)) return false;
  const raw = rawOf(submission);
  const promoStatus = String(raw.promo_status || submission.promo_status || '').toLowerCase();
  const promoText = `${JSON.stringify(raw)} ${String(submission.promo_name || '')} ${String(submission.discount_label || '')}`;
  return promoStatus === 'pending_verification' || /legacy|barkada|sibling/i.test(promoText) && /20\s*%|10\s*%|20%|10%|legacy|barkada|sibling/i.test(promoText);
}

function timestamp(): string {
  const date = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function VerificationGateBar({ submission, confirmedPaymentCount, standardRate = 0, totalPaid = 0, selfieVerified = false, onRequireSelfieVerification, onSubmissionChange }: Props) {
  const [registrarName, setRegistrarName] = useState('');
  const [livePaymentCount, setLivePaymentCount] = useState(confirmedPaymentCount);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const notes = notesOf(submission);
  const callVerified = isCallVerified(submission);
  const seatLocked = hasSeatLocked(submission);
  const promoPending = isPromoPending(submission);
  const rawPayload = useMemo(() => rawOf(submission), [submission]);
  const requireMobileSelfie = () => {
    if (!selfieVerified || !proofFromSessionStorage()) {
      setError('Capture a live registrar selfie in the Payment & Audit Vault before confirming this enrollment.');
      onRequireSelfieVerification?.();
      return true;
    }
    return false;
  };

  const persist = async (values: Partial<Submission>) => {
    setBusy(true); setError('');
    try {
      const proof = proofFromSessionStorage();
      const response = await fetch('/api/data', {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ table: 'submissions', id: submission.id, ...values, ...(Object.prototype.hasOwnProperty.call(values, 'registrar_notes') ? { expected_registrar_notes: submission.registrar_notes ?? null } : {}), ...(proof || {}) }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Unable to save verification update.');
      const saved = Array.isArray(result) ? result[0] : null;
      onSubmissionChange(saved || values);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to save verification update.'); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    let stopped = false;
    const refreshCount = async () => {
      try {
        const response = await fetch(`/api/payments?submissionId=${encodeURIComponent(String(submission.id))}`);
        if (!response.ok) return;
        const result = await response.json();
        if (!stopped && Array.isArray(result.payments)) setLivePaymentCount(result.payments.length);
      } catch { /* Payment status can be refreshed on the next interval. */ }
    };
    void refreshCount();
    const timer = window.setInterval(() => void refreshCount(), 10000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [submission.id]);

  const appendNote = (line: string) => notes.trim() ? notes.trim() + String.fromCharCode(10) + line : line;
  const lockSeat = async (currentNotes = notes) => {
    if (!submission.id || /SEAT LOCKED:/i.test(currentNotes) || requireMobileSelfie()) return;
    const line = `[${timestamp()}] SEAT LOCKED: Confirmed by ${registrarName.trim() || 'Registrar'}`;
    await persist({ registrar_notes: currentNotes.trim() ? currentNotes.trim() + String.fromCharCode(10) + line : line, status: 'Confirmed' });
  };

  useEffect(() => {
    if (callVerified && livePaymentCount > 0 && !seatLocked && !busy) {
      void lockSeat(notes);
    }
    // Auto-lock once call verification and a confirmed payment are both present.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callVerified, livePaymentCount, seatLocked, selfieVerified]);

  async function markCallVerified() {
    if (requireMobileSelfie()) return;
    if (registrarName.trim().length < 2) { setError('Enter the confirming registrar name.'); return; }
    const line = `[${timestamp()}] CALL VERIFIED: Confirmed via phone call by ${registrarName.trim()}`;
    await persist({ registrar_notes: appendNote(line), ...(String(submission.status).toLowerCase() === 'new' ? { status: 'Called' } : {}) });
  }

  async function approvePromo() {
    if (requireMobileSelfie()) return;
    if (registrarName.trim().length < 2) { setError('Enter the approving registrar name.'); return; }
    const promo = String(rawPayload.promo_name || rawPayload.promoName || rawPayload.discount_label || submission.promo_name || 'Conditional promo');
    await persist({ registrar_notes: appendNote(`[${timestamp()}] PROMO APPROVED: ${promo} verified by ${registrarName.trim()}`) });
  }

  async function denyPromo() {
    if (requireMobileSelfie()) return;
    if (registrarName.trim().length < 2) { setError('Enter the verifying registrar name.'); return; }
    const gross = Number(rawPayload.grossSubtotal ?? rawPayload.gross_subtotal ?? rawPayload.gross_total ?? rawPayload.total ?? 0);
    const scheduleValue = rawPayload.paymentSchedule ?? rawPayload.payment_schedule ?? rawPayload.schedule;
    const schedulePaid = Array.isArray(scheduleValue) ? scheduleValue.filter((stage: any) => /paid/i.test(String(stage.status || ''))).reduce((sum: number, stage: any) => sum + (Number(stage.paidAmount ?? stage.amountDue ?? stage.amount ?? 0) || 0), 0) : 0;
    const paid = Math.max(totalPaid, Number(rawPayload.paymentTotal ?? rawPayload.payment_total ?? 0), schedulePaid);
    const baseTotal = standardRate > 0 ? standardRate : gross > 0 ? gross : Number(rawPayload.totalPayable ?? rawPayload.total_payable ?? 0) + Number(rawPayload.discountAmount ?? rawPayload.discount_amount ?? 0);
    let rawPayloadNext: Record<string, any> = { ...rawPayload, discountAmount: 0, discount_amount: 0, discountLabel: '', discount_label: '', promo_status: 'reverted', totalPayable: Math.max(0, baseTotal), total_payable: Math.max(0, baseTotal) };
    if (Array.isArray(scheduleValue) && scheduleValue.length) {
      const unpaid = scheduleValue.filter((stage: any) => !/paid/i.test(String(stage.status || '')));
      const remaining = Math.max(0, baseTotal - paid);
      const oldUnpaid = unpaid.reduce((sum: number, stage: any) => sum + (Number(stage.amountDue ?? stage.amount ?? 0) || 0), 0);
      let allocated = 0;
      const revised = scheduleValue.map((stage: any) => {
        if (/paid/i.test(String(stage.status || ''))) return stage;
        const oldAmount = Number(stage.amountDue ?? stage.amount ?? 0) || 0;
        const share = oldUnpaid > 0 ? oldAmount / oldUnpaid : 1 / Math.max(1, unpaid.length);
        const due = unpaid.indexOf(stage) === unpaid.length - 1 ? Math.round((remaining - allocated) * 100) / 100 : Math.round(remaining * share * 100) / 100;
        allocated += due;
        return { ...stage, gross: due, discount: 0, amountDue: due, amount: due, ifLateAmount: Math.round(due * 1.03 * 100) / 100 };
      });
      rawPayloadNext = { ...rawPayloadNext, paymentSchedule: revised, payment_schedule: revised, schedule: revised };
    }
    const promo = String(rawPayload.promo_name || rawPayload.promoName || rawPayload.discount_label || submission.promo_name || 'Conditional promo');
    await persist({ raw_payload: rawPayloadNext, registrar_notes: appendNote(`[${timestamp()}] PROMO REVERTED: ${promo} denied by ${registrarName.trim()}; reverted to standard rate.`) });
  }

  return <section aria-label="Call-before-pay verification" className="mb-3 space-y-2 rounded-2xl border border-slate-200 bg-white p-3 text-sm shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><strong className="text-slate-900">Call-Before-Pay:</strong> <span className={seatLocked ? 'text-emerald-700' : callVerified ? 'text-blue-700' : 'text-amber-700'}>{seatLocked ? 'Seat Locked' : callVerified ? 'Call Verified' : 'Unverified'}</span></div>
      {!seatLocked && <div className="flex w-full flex-col items-stretch gap-2 sm:flex-row sm:items-center md:w-auto"><input aria-label="Registrar name" value={registrarName} onChange={(event) => setRegistrarName(event.target.value)} placeholder="Registrar name" className="min-h-11 w-full rounded-[10px] border border-slate-300 px-2.5 py-2 text-sm md:w-40" />{!callVerified ? <button type="button" disabled={busy} onClick={() => void markCallVerified()} className="min-h-11 rounded-[10px] bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Mark Call Verified</button> : <button type="button" disabled={busy || confirmedPaymentCount < 1} onClick={() => void lockSeat()} className="min-h-11 rounded-[10px] bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Lock Seat</button>}</div>}
    </div>
    {promoPending && <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-amber-950"><p className="font-semibold">Pending Promo Verification — payment entry is on hold.</p><div className="mt-2 flex flex-wrap items-center gap-2"><input aria-label="Promo verifying registrar name" value={registrarName} onChange={(event) => setRegistrarName(event.target.value)} placeholder="Registrar name" className="min-h-11 w-full rounded-[10px] border border-amber-300 bg-white px-2.5 py-2 text-sm sm:w-40"/><button type="button" disabled={busy} onClick={() => void approvePromo()} className="min-h-11 rounded-[10px] bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Approve Promo</button><button type="button" disabled={busy} onClick={() => void denyPromo()} className="min-h-11 rounded-[10px] bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Deny &amp; Revert to Standard Rate</button></div></div>}
    {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
  </section>;
}
