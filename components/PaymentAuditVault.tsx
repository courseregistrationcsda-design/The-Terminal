'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ScheduleTranche } from '@/lib/scheduleCascade';

type PaymentRow = { id: string; payment_date: string; method: string; or_reference: string; amount: number | string; confirmed_by: string; receipt_url?: string | null; receipt_path?: string | null };
type ScheduleVersion = { id?: string; submission_id?: string; version_number: number; version_label: string; reason?: string; net_total: number | string; total_paid: number | string; balance_due: number | string; schedule_snapshot: ScheduleTranche[]; confirmed_by?: string; confirmed_at?: string };
type AuditRow = { id: string; registrar_name: string; action_type: string; accessed_at: string; selfie_url: string; selfie_path: string; user_agent?: string };
type Props = { submissionId: string; referenceId: string; studentName: string; parentName: string; parentEmail: string; appId: string; netTotal: number; originalSchedule: ScheduleTranche[]; onOpen?: () => void };

const bytesLimit = 5 * 1024 * 1024;
const VAULT_SESSION_KEY = 'csda_vault_verified_session_v1';
const VAULT_SESSION_TTL_MS = 15 * 60 * 1000;
type VaultSession = { registrarName: string; selfiePath: string; selfieUrl: string; expiresAt: number };
const money = (value: number) => `₱${(Number(value) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function PaymentAuditVault({ submissionId, referenceId, studentName, parentName, parentEmail, appId, netTotal, originalSchedule, onOpen }: Props) {
  const [open, setOpen] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [vaultSession, setVaultSession] = useState<VaultSession | null>(null);
  const [remainingMinutes, setRemainingMinutes] = useState(15);
  const sessionAuditIds = useRef(new Set<string>());
  const [registrarName, setRegistrarName] = useState('');
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [selfiePreview, setSelfiePreview] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [fallbackPicker, setFallbackPicker] = useState(false);
  const [cameraMessage, setCameraMessage] = useState('Starting camera…');
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [versions, setVersions] = useState<ScheduleVersion[]>([]);
  const [audits, setAudits] = useState<AuditRow[]>([]);
  const [activeTab, setActiveTab] = useState<'schedules' | 'receipts' | 'access'>('schedules');
  const [selectedVersion, setSelectedVersion] = useState<ScheduleVersion | null>(null);
  const [lightbox, setLightbox] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copyStates, setCopyStates] = useState<Record<number, 'sending' | 'sent' | 'error'>>({});
  const streamRef = useRef<MediaStream | null>(null);
  const vaultSectionRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraReady(false);
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    if (!vaultSession) return;
    const update = () => {
      const remaining = vaultSession.expiresAt - Date.now();
      if (remaining <= 0) { sessionStorage.removeItem(VAULT_SESSION_KEY); setVaultSession(null); setUnlocked(false); setRegistrarName(''); stopCamera(); return; }
      setRemainingMinutes(Math.ceil(remaining / 60000));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [vaultSession, stopCamera]);

  const versionsWithOriginal = useMemo(() => {
    const net = netTotal || originalSchedule.reduce((sum, stage) => sum + Number(stage.amountDue || 0), 0);
    const original: ScheduleVersion = {
      version_number: 1,
      version_label: 'v1 — Original Enrollment Schedule',
      reason: 'Initial student enrollment schedule',
      net_total: net,
      total_paid: 0,
      balance_due: net,
      schedule_snapshot: originalSchedule,
    };
    const existing = versions.filter((version) => Number(version.version_number) !== 1);
    const storedOriginal = versions.find((version) => Number(version.version_number) === 1);
    return [storedOriginal || original, ...existing].sort((a, b) => a.version_number - b.version_number);
  }, [versions, originalSchedule, netTotal]);

  useEffect(() => {
    if (!open || unlocked) { stopCamera(); return; }
    let cancelled = false;
    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setFallbackPicker(true);
        setCameraMessage('Live camera is unavailable. Choose a selfie image to continue.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } }, audio: false });
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return; }
        streamRef.current = stream;
        setFallbackPicker(false);
        setCameraMessage('Position your face in the preview, then capture a selfie.');
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraReady(true);
      } catch {
        if (!cancelled) {
          stopCamera();
          setFallbackPicker(true);
          setCameraMessage('Camera permission or webcam is unavailable. Choose a selfie image to continue.');
        }
      }
    }
    void startCamera();
    return () => { cancelled = true; stopCamera(); };
  }, [open, unlocked, stopCamera]);

  useEffect(() => {
    if (!selfieFile) { setSelfiePreview(''); return; }
    const url = URL.createObjectURL(selfieFile);
    setSelfiePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selfieFile]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { stopCamera(); setLightbox(''); setOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, stopCamera]);

  async function blobToWebp(blob: Blob, fileName = 'registrar-selfie.webp'): Promise<File> {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const context = canvas.getContext('2d');
    if (!context) { bitmap.close(); throw new Error('Unable to prepare selfie image.'); }
    context.drawImage(bitmap, 0, 0, 320, 240);
    bitmap.close();
    const webp = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Unable to convert selfie to WebP.')), 'image/webp', 0.65));
    if (webp.type !== 'image/webp') throw new Error('This browser could not create a WebP selfie.');
    if (webp.size > bytesLimit) throw new Error('Selfie image must be 5 MB or smaller.');
    return new File([webp], fileName, { type: 'image/webp', lastModified: Date.now() });
  }

  async function captureSelfie(): Promise<File | null> {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) { setError('Camera preview is not ready yet.'); return null; }
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const context = canvas.getContext('2d');
    if (!context) { setError('Unable to capture camera frame.'); return null; }
    context.drawImage(video, 0, 0, 320, 240);
    setError('');
    stopCamera();
    try {
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Unable to encode selfie.')), 'image/webp', 0.65));
      if (blob.type !== 'image/webp') throw new Error('This browser could not create a WebP selfie.');
      return new File([blob], 'registrar-selfie.webp', { type: 'image/webp', lastModified: Date.now() });
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to capture selfie.'); return null; }
  }

  async function selectFallbackFile(file?: File) {
    if (!file) return;
    try { setSelfieFile(await blobToWebp(file)); setError(''); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to process selfie.'); }
  }

  async function refreshVault() {
    const [paymentResponse, auditResponse] = await Promise.all([
      fetch(`/api/payments?submissionId=${encodeURIComponent(submissionId)}`),
      fetch(`/api/vault-audit?submissionId=${encodeURIComponent(submissionId)}`),
    ]);
    const [paymentResult, auditResult] = await Promise.all([paymentResponse.json().catch(() => ({})), auditResponse.json().catch(() => ({}))]);
    if (!paymentResponse.ok) throw new Error(paymentResult.error || 'Unable to load payments.');
    if (!auditResponse.ok) throw new Error(auditResult.error || 'Unable to load access history.');
    setPayments(Array.isArray(paymentResult.payments) ? paymentResult.payments : []);
    setVersions(Array.isArray(paymentResult.scheduleVersions) ? paymentResult.scheduleVersions : []);
    setAudits(Array.isArray(auditResult.audits) ? auditResult.audits : []);
  }

  async function logAction(actionType: 'VAULT_OPEN' | 'PRINT_VERSION', selfieOverride?: File | null) {
    const proofFile = selfieOverride || selfieFile;
    if (!proofFile) throw new Error('Capture a live selfie before using the vault.');
    const body = new FormData();
    body.set('submission_id', submissionId);
    body.set('reference_id', referenceId);
    body.set('registrar_name', registrarName.trim());
    body.set('action_type', actionType);
    body.set('selfie', proofFile, 'registrar-selfie.webp');
    const response = await fetch('/api/vault-audit', { method: 'POST', body, headers: { 'x-client-user-agent': navigator.userAgent } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Unable to record vault access.');
    return result.audit as AuditRow;
  }

  async function verifyAndUnlock(selfieOverride?: File | null) {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return;
    const proofFile = selfieOverride || selfieFile;
    if (registrarName.trim().length < 2 || !proofFile || busy) return;
    setBusy(true);
    setError('');
    stopCamera();
    try {
      const audit = await logAction('VAULT_OPEN', proofFile);
      setSelfieFile(proofFile);
      const session: VaultSession = { registrarName: registrarName.trim(), selfiePath: audit.selfie_path, selfieUrl: audit.selfie_url, expiresAt: Date.now() + VAULT_SESSION_TTL_MS };
      sessionStorage.setItem(VAULT_SESSION_KEY, JSON.stringify(session));
      setVaultSession(session);
      await refreshVault();
      setUnlocked(true);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to unlock vault.'); }
    finally { setBusy(false); }
  }

  async function quickShotAndUnlock() {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return;
    if (registrarName.trim().length < 2 || busy) return;
    if (cameraReady) {
      const captured = await captureSelfie();
      if (!captured) return;
      setSelfieFile(captured);
      await verifyAndUnlock(captured);
      return;
    }
    if (fallbackPicker && selfieFile) await verifyAndUnlock(selfieFile);
  }

  async function openVault() {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return;
    setError('');
    let session: VaultSession | null = null;
    try { const stored = sessionStorage.getItem(VAULT_SESSION_KEY); if (stored) session = JSON.parse(stored) as VaultSession; } catch { session = null; }
    if (session && Date.now() < session.expiresAt && session.registrarName && session.selfiePath && session.selfieUrl) {
      setVaultSession(session);
      setRegistrarName(session.registrarName);
      setUnlocked(true);
      if (!sessionAuditIds.current.has(String(submissionId))) {
        sessionAuditIds.current.add(String(submissionId));
        void fetch('/api/vault-audit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ submission_id: submissionId, reference_id: referenceId, registrar_name: session.registrarName, action_type: 'VAULT_OPEN_SESSION', selfie_path: session.selfiePath, selfie_url: session.selfieUrl }) }).catch(() => undefined);
      }
      setOpen(true);
      try { await refreshVault(); } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to load vault.'); }
    } else {
      sessionStorage.removeItem(VAULT_SESSION_KEY);
      setVaultSession(null);
      setUnlocked(false);
      setOpen(true);
    }
    onOpen?.();
    requestAnimationFrame(() => vaultSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  function lockVaultNow() {
    sessionStorage.removeItem(VAULT_SESSION_KEY);
    setVaultSession(null);
    setUnlocked(false);
    setRegistrarName('');
    setSelfieFile(null);
    setError('');
    stopCamera();
  }

  async function printVersion(version: ScheduleVersion) {
    if (!unlocked || busy) return;
    setBusy(true);
    setError('');
    setSelectedVersion(version);
    try {
      await logAction('PRINT_VERSION');
      await refreshVault();
      window.setTimeout(() => window.print(), 250);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to prepare statement for printing.'); }
    finally { setBusy(false); }
  }

  async function sendVersionCopy(version: ScheduleVersion) {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return;
    if (!parentEmail || copyStates[version.version_number] === 'sending') return;
    setCopyStates((current) => ({ ...current, [version.version_number]: 'sending' }));
    setError('');
    try {
      const threadResponse = await fetch(`/api/sync-emails?submissionId=${encodeURIComponent(submissionId)}`);
      const threadResult = await threadResponse.json().catch(() => ({}));
      const thread = Array.isArray(threadResult.emails) ? threadResult.emails.filter((email: any) => String(email.submission_id) === String(submissionId)) : [];
      const ordered = [...thread].sort((a: any, b: any) => new Date(a.sent_at || 0).getTime() - new Date(b.sent_at || 0).getTime());
      const latest = [...ordered].reverse().find((email: any) => typeof email.message_id === 'string' && email.message_id.trim());
      const originalSubject = ordered.find((email: any) => typeof email.subject === 'string' && email.subject.trim())?.subject?.trim();
      if (!latest?.message_id || !originalSubject) throw new Error('No existing email thread found. Copy not sent to avoid creating a new thread.');
      const schedule = (version.schedule_snapshot || []).map((stage) => `${stage.stage}: ${stage.dueDate || '—'} · ${stage.share} · ${money(Number(stage.paidAmount ?? stage.amountDue))} · ${stage.status || 'UNPAID'}${stage.orReference ? ` · OR ${stage.orReference}` : ''}`).join('\\n');
      const subject = /^Re:/i.test(originalSubject) ? originalSubject : `Re: ${originalSubject}`;
      const body = `Payment schedule copy for ${studentName || 'student'} (Ref ${referenceId})\\n${version.version_label}\\nNet total: ${money(Number(version.net_total))}\\nTotal paid: ${money(Number(version.total_paid))}\\nBalance due: ${money(Number(version.balance_due))}\\n\\n${schedule}`;
      const response = await fetch('/api/send-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to: parentEmail, subject, rootSubject: originalSubject, submissionId, threadLocked: true, in_reply_to: latest.message_id, references: ordered.map((email: any) => email.message_id).filter(Boolean), body }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Unable to send copy in the existing thread.');
      setCopyStates((current) => ({ ...current, [version.version_number]: 'sent' }));
      await refreshVault();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to send schedule copy.');
      setCopyStates((current) => ({ ...current, [version.version_number]: 'error' }));
    }
  }

  function closeVault() {
    stopCamera();
    setLightbox('');
    setOpen(false);
  }

  function retakeSelfie() {
    stopCamera();
    setSelfieFile(null);
    setCameraMessage('Retake a live selfie to continue.');
    setOpen(false);
    window.setTimeout(() => setOpen(true), 0);
  }

  return <>
    <button type="button" onClick={openVault} className="hidden md:inline-flex items-center rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 print:hidden">Payment &amp; Audit Vault</button>
    {open && <div className="vault-overlay fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 print:hidden" onMouseDown={(event) => { if (event.target === event.currentTarget) closeVault(); }}>
      <section className="vault-dialog max-h-[94vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="vault-title">
        <header className="vault-ui flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4"><div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-zinc-500">Protected finance record</p><h2 id="vault-title" className="text-lg font-bold text-zinc-900">Payment &amp; Audit Vault</h2></div><button type="button" onClick={closeVault} aria-label="Close payment vault" className="rounded-full bg-zinc-100 px-3 py-1 text-xl text-zinc-700">×</button></header>
        {!unlocked ? <div ref={vaultSectionRef} id="payment-audit-vault-section" className="vault-ui grid scroll-mt-4 gap-5 p-5 md:grid-cols-[minmax(0,1fr)_minmax(300px,.85fr)]">
          <div><div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold leading-6 text-amber-950">MANDATORY REGISTRAR VERIFICATION: Enter your full name and capture a live selfie to unlock this client's payment vault and printable statements. Access is permanently logged.</div>
            <fieldset className="mt-4"><legend className="text-sm font-semibold text-zinc-800">Registrar Full Name</legend><div className="mt-2 flex flex-wrap gap-2">{['Noelle Quitos', 'Jofel Valencia'].map((name) => <button type="button" key={name} onClick={() => setRegistrarName(name)} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${registrarName === name ? 'border-blue-700 bg-blue-50 text-blue-800' : 'border-zinc-300'}`}>{name}</button>)}</div><input aria-label="Registrar Full Name" value={registrarName} onChange={(event) => setRegistrarName(event.target.value)} placeholder="Enter full name" className="mt-3 w-full rounded-lg border border-zinc-300 px-3 py-2.5 text-sm" /></fieldset>
            <p className="mt-4 text-xs leading-5 text-zinc-600">{cameraMessage}</p>{selfieFile && <div className="mt-3 flex items-center gap-3 rounded-lg border bg-zinc-50 p-2"><img src={selfiePreview} alt="Captured registrar selfie" className="h-14 w-14 rounded-md object-cover"/><div className="min-w-0 flex-1 text-xs"><strong className="block">Selfie ready</strong><span>{selfieFile.name} · {(selfieFile.size / 1024).toFixed(0)} KB WebP</span></div><button type="button" onClick={retakeSelfie} className="rounded-md border bg-white px-2 py-1.5 text-xs">Retake</button></div>}
            {error && <div role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</div>}
            <button type="button" disabled={registrarName.trim().length < 2 || (!cameraReady && !selfieFile) || busy} onClick={() => void quickShotAndUnlock()} className="mt-5 w-full rounded-lg bg-zinc-900 px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">{busy ? 'Capturing & Unlocking…' : 'Quick-Shot & Unlock Vault'}</button>
          </div>
          <div className="w-fit rounded-xl border bg-zinc-50 p-3"><div className="flex h-[180px] w-[240px] items-center justify-center overflow-hidden rounded-lg bg-zinc-900 text-center text-sm text-white"><video ref={videoRef} muted playsInline className={`${cameraReady ? 'block' : 'hidden'} h-full w-full scale-x-[-1] object-cover`} />{!cameraReady && !selfieFile && <span className="px-4">{fallbackPicker ? 'Camera unavailable' : 'Camera preview'}</span>}{selfieFile && <img src={selfiePreview} alt="Selfie preview" className="h-full w-full object-cover" />}</div><div className="mt-3 flex flex-wrap gap-2">{fallbackPicker && <label className="cursor-pointer rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold">Choose Selfie<input type="file" accept="image/*" capture="user" className="sr-only" onChange={(event) => void selectFallbackFile(event.target.files?.[0])} /></label>}{selfieFile && <button type="button" onClick={retakeSelfie} className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold">Retake</button>}</div></div>
        </div> : <div className="vault-ui p-5"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap items-center gap-2"><p className="text-sm text-zinc-700">Unlocked for <strong>{registrarName}</strong> · Ref {referenceId}</p>{vaultSession&&<><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">Verified: {vaultSession.registrarName} · {remainingMinutes}m left</span><button type="button" onClick={lockVaultNow} className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50">Lock Vault Now</button></>}</div><div className="flex flex-wrap gap-2">{([['schedules', 'Schedule Versions & Printable PDFs'], ['receipts', 'Deposit Slips & OR Ledger'], ['access', 'Registrar Access Audit Trail']] as const).map(([tab, title]) => <button key={tab} type="button" onClick={() => setActiveTab(tab)} className={`rounded-full border px-3 py-2 text-xs font-semibold ${activeTab === tab ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300 bg-white text-zinc-700'}`}>{title}</button>)}</div></div>
          {activeTab === 'schedules' && <div className="space-y-3">{versionsWithOriginal.map((version) => <article key={`${version.version_number}-${version.id || 'original'}`} className="rounded-xl border border-zinc-200 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold">{version.version_label}</h3><p className="mt-1 text-xs text-zinc-500">{version.confirmed_at ? new Date(version.confirmed_at).toLocaleString() : 'Original enrollment'} · {version.reason || ''}</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => void printVersion(version)} className="rounded-lg bg-zinc-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Preview &amp; Print / Save PDF</button><button type="button" disabled={!parentEmail || copyStates[version.version_number] === 'sending'} onClick={() => void sendVersionCopy(version)} className="hidden rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold md:inline-flex disabled:opacity-50">{copyStates[version.version_number] === 'sending' ? 'Sending…' : 'Send Copy to Recipient'}</button></div>{copyStates[version.version_number] === 'sent' && <p className="mt-2 text-xs font-semibold text-emerald-700">Sent to {parentEmail} in Thread ✓</p>}</div><div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3"><p>Net Total <strong>{money(Number(version.net_total))}</strong></p><p>Total Paid <strong>{money(Number(version.total_paid))}</strong></p><p>Balance Due <strong>{money(Number(version.balance_due))}</strong></p></div></article>)}</div>}
          {activeTab === 'receipts' && <div className="overflow-x-auto rounded-xl border"><table className="w-full min-w-[760px] text-left text-xs"><thead className="bg-zinc-50 text-[10px] uppercase text-zinc-500"><tr><th className="p-3">Date</th><th className="p-3">Method</th><th className="p-3">OR / Reference #</th><th className="p-3 text-right">Amount</th><th className="p-3">Confirmed By</th><th className="p-3">Deposit Slip</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id} className="border-t"><td className="p-3">{payment.payment_date}</td><td className="p-3">{payment.method}</td><td className="p-3">{payment.or_reference}</td><td className="p-3 text-right">{money(Number(payment.amount))}</td><td className="p-3">{payment.confirmed_by}</td><td className="p-3">{payment.receipt_url ? <button type="button" onClick={() => setLightbox(payment.receipt_url || '')}><img src={payment.receipt_url} alt={`Deposit slip ${payment.or_reference}`} className="h-12 w-16 rounded border object-cover" /></button> : '—'}</td></tr>)}</tbody></table>{payments.length === 0 && <p className="p-5 text-center text-sm text-zinc-500">No confirmed payments.</p>}</div>}
          {activeTab === 'access' && <div className="overflow-x-auto rounded-xl border"><table className="w-full min-w-[650px] text-left text-xs"><thead className="bg-zinc-50 text-[10px] uppercase text-zinc-500"><tr><th className="p-3">Registrar Name</th><th className="p-3">Action</th><th className="p-3">Timestamp</th><th className="p-3">Verified Selfie</th></tr></thead><tbody>{audits.map((audit) => <tr key={audit.id} className="border-t"><td className="p-3 font-semibold">{audit.registrar_name}</td><td className="p-3">{audit.action_type}</td><td className="p-3">{new Date(audit.accessed_at).toLocaleString()}</td><td className="p-3"><button type="button" onClick={() => setLightbox(audit.selfie_url)}><img src={audit.selfie_url} alt={`Registrar selfie by ${audit.registrar_name}`} className="h-12 w-16 rounded border object-cover" /></button></td></tr>)}</tbody></table>{audits.length === 0 && <p className="p-5 text-center text-sm text-zinc-500">No access events yet.</p>}</div>}
          {error && <p role="alert" className="mt-3 rounded bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
        </div>}
      </section>
      {lightbox && <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/90 p-4 print:hidden" role="dialog" aria-modal="true" aria-label="Image preview" onMouseDown={(event) => { if (event.target === event.currentTarget) setLightbox(''); }}><button type="button" onClick={() => setLightbox('')} className="absolute right-4 top-4 rounded-full bg-white px-3 py-1 text-xl" aria-label="Close image preview">×</button><img src={lightbox} alt="Full-size payment or verification image" className="max-h-[94vh] max-w-[96vw] object-contain" /></div>}
      {selectedVersion && <div className="vault-printable hidden"><article className="mx-auto max-w-3xl bg-white p-8 text-zinc-900"><header className="flex items-start justify-between border-b-2 border-zinc-800 pb-4"><div><img src="/csda2027.webp" alt="Cordillera School of Digital Arts" className="h-12 w-auto object-contain"/><p className="mt-1 text-xs">Payment Statement · {appId}</p></div><div className="text-right"><span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-bold">{selectedVersion.version_label}</span><p className="mt-2 text-xs">Reference ID: {referenceId}</p></div></header><div className="grid grid-cols-2 gap-3 border-b py-4 text-sm"><p>Student: <strong>{studentName || '—'}</strong></p><p>Parent / Guardian: <strong>{parentName || '—'}</strong></p><p>Email: <strong>{parentEmail || '—'}</strong></p><p>Net Total: <strong>{money(Number(selectedVersion.net_total))}</strong></p></div><table className="mt-5 w-full border-collapse text-left text-xs"><thead><tr className="border-b-2"><th className="p-2">Stage</th><th className="p-2">Due Date</th><th className="p-2">Share</th><th className="p-2 text-right">Amount</th><th className="p-2">Status</th><th className="p-2">OR / Ref #</th></tr></thead><tbody>{(selectedVersion.schedule_snapshot || []).map((stage, index) => <tr key={`${stage.stageNumber}-${index}`} className="border-b"><td className="p-2">{stage.stage}</td><td className="p-2">{stage.paidDate || stage.dueDate || '—'}</td><td className="p-2">{stage.share}</td><td className="p-2 text-right">{money(Number(stage.paidAmount ?? stage.amountDue))}</td><td className="p-2">{stage.status || 'UNPAID'}</td><td className="p-2">{stage.orReference || '—'}</td></tr>)}</tbody><tfoot><tr className="font-bold"><td colSpan={3} className="p-2">Net Total</td><td className="p-2 text-right">{money(Number(selectedVersion.net_total))}</td><td colSpan={2}/></tr></tfoot></table><div className="mt-6 grid grid-cols-2 gap-5 border-t pt-4 text-xs"><div><strong>Official Bank Transfer</strong><p>Security Bank Corporation · Acct: 0000007820893</p></div><div><strong>Registrar Contact</strong><p>0955 2877 279 · 0933 787 8701</p></div></div><footer className="mt-8 border-t pt-3 text-center text-[10px] text-zinc-500">Official CSDA payment statement · Generated {new Date().toLocaleString()}</footer></article><button type="button" onClick={() => window.print()} className="vault-print-control mx-auto mt-4 block rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white print:hidden">Print / Save as PDF</button></div>}
      <style jsx global>{`@media print { body * { visibility: hidden !important; } .vault-printable, .vault-printable * { visibility: visible !important; } .vault-overlay { display: block !important; position: static !important; inset: auto !important; padding: 0 !important; background: white !important; } .vault-dialog { display: contents !important; width: auto !important; max-height: none !important; overflow: visible !important; box-shadow: none !important; } .vault-ui, .vault-print-control { display: none !important; } .vault-printable { display: block !important; position: fixed !important; inset: 0 !important; width: 100% !important; background: white !important; z-index: 99999 !important; } @page { margin: 12mm; size: auto; } }`}</style>
    </div>}
  </>;
}
