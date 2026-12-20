'use client';

import { useEffect, useState } from 'react';

type StaffRecord = {
  id: string;
  full_name: string;
  email: string;
  role: string;
  is_active: boolean;
  otp_expires_at: string | null;
};

export default function OperationsWorkspace({
  isRequestingBackup,
  backupStatus,
  onRequestBackup,
  isOwner,
}: {
  isRequestingBackup: boolean;
  backupStatus: string;
  onRequestBackup: () => void;
  isOwner: boolean;
}) {
  const [staff, setStaff] = useState<StaffRecord[]>([]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [rosterBusy, setRosterBusy] = useState(false);
  const [rosterMessage, setRosterMessage] = useState('');
  const [rosterError, setRosterError] = useState('');

  async function loadRoster() {
    if (!isOwner) return;
    setRosterBusy(true);
    try {
      const response = await fetch('/api/staff', { cache: 'no-store' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Unable to load the personnel roster.');
      setStaff(Array.isArray(result.staff) ? result.staff : []);
      setRosterError('');
    } catch (error) {
      setRosterError(error instanceof Error ? error.message : 'Unable to load the personnel roster.');
    } finally { setRosterBusy(false); }
  }

  useEffect(() => { void loadRoster(); }, [isOwner]);

  async function addStaff(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (rosterBusy) return;
    setRosterBusy(true); setRosterError(''); setRosterMessage('');
    try {
      const response = await fetch('/api/staff', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fullName, email }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Unable to onboard staff member.');
      setFullName(''); setEmail('');
      setRosterMessage(result.emailSent ? `Weekly access code sent to ${result.staff?.email || email}.` : 'Staff member was added, but the code email could not be sent. Use Send New Weekly Code to retry.');
      await loadRoster();
    } catch (error) {
      setRosterError(error instanceof Error ? error.message : 'Unable to onboard staff member.');
    } finally { setRosterBusy(false); }
  }

  async function updateStaff(member: StaffRecord, action: 'rotate-otp' | 'toggle-active') {
    if (rosterBusy) return;
    setRosterBusy(true); setRosterError(''); setRosterMessage('');
    try {
      const response = await fetch('/api/staff', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: member.id, action, ...(action === 'toggle-active' ? { is_active: !member.is_active } : {}) }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Unable to update staff member.');
      setRosterMessage(action === 'rotate-otp' ? (result.emailSent ? `New weekly code sent to ${member.email}.` : 'The code was rotated, but the email could not be sent.') : `${member.full_name} is now ${result.staff?.is_active ? 'active' : 'suspended'}.`);
      await loadRoster();
    } catch (error) {
      setRosterError(error instanceof Error ? error.message : 'Unable to update staff member.');
    } finally { setRosterBusy(false); }
  }

  async function removeStaff(member: StaffRecord) {
    if (rosterBusy || !window.confirm(`Remove ${member.full_name} from the authorized personnel roster? Their weekly code will stop working.`)) return;
    setRosterBusy(true); setRosterError(''); setRosterMessage('');
    try {
      const response = await fetch('/api/staff', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: member.id }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Unable to remove staff member.');
      setRosterMessage(`${member.full_name} was removed.`);
      await loadRoster();
    } catch (error) {
      setRosterError(error instanceof Error ? error.message : 'Unable to remove staff member.');
    } finally { setRosterBusy(false); }
  }

  const entryPoints = [
    ['Student Intake', '/api/catch', 'Active · Validated intake endpoint'],
    ['Registrar Login', '15-min inactivity lock + 5-try lockout', 'Active · Session and brute-force safeguards'],
    ['Finance Vault', 'Mandatory .webp registrar selfie', 'Active · Verification required'],
    ['The Banner Studio', 'In-memory JPEG CID · Zero Storage', 'Active · Compressed inline campaign artwork'],
  ];
  return <div className="space-y-5">
    {isOwner && <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-sm font-semibold text-slate-900">Authorized Personnel · Weekly OTPs</h2><p className="mt-1 text-xs leading-5 text-slate-500">Onboard and manage Registrar access. Codes expire seven days after issuance.</p></div><button type="button" onClick={() => void loadRoster()} disabled={rosterBusy} className="min-h-11 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Refresh</button></div>
      <form onSubmit={addStaff} className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"><label className="block min-w-0 text-xs font-medium text-slate-700">Full Name<input required maxLength={160} value={fullName} onChange={event => setFullName(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100" placeholder="Staff member name" /></label><label className="block min-w-0 text-xs font-medium text-slate-700">Staff Email<input required type="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100" placeholder="staff@example.com" /></label><button type="submit" disabled={rosterBusy} className="min-h-11 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50">{rosterBusy ? 'Working…' : 'Add & Send Weekly Code'}</button></form>
      {rosterError && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{rosterError}</p>}{rosterMessage && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{rosterMessage}</p>}
      <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100">{staff.map(member => <article key={member.id} className="grid min-w-0 gap-3 py-3 md:grid-cols-[minmax(150px,1fr)_minmax(160px,1fr)_auto] md:items-center"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><strong className="max-w-full truncate text-sm text-slate-900">{member.full_name}</strong><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${member.role === 'Owner' ? 'bg-violet-100 text-violet-800' : 'bg-slate-100 text-slate-700'}`}>{member.role === 'Owner' ? 'Owner · Master Code' : member.role}</span></div><p className="mt-1 break-all text-xs text-slate-500">{member.email}</p></div><div className="flex flex-wrap items-center gap-2 text-xs"><span className={`rounded-full px-2 py-1 font-semibold ${member.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>{member.is_active ? 'Active' : 'Suspended'}</span><span className="text-slate-500">{member.role === 'Owner' ? 'Master Code' : member.otp_expires_at ? `Code expires ${new Date(member.otp_expires_at).toLocaleString()}` : 'No Code Yet'}</span></div>{member.role !== 'Owner' && <div className="flex flex-wrap gap-1.5 md:justify-end"><button type="button" disabled={rosterBusy || !member.is_active} onClick={() => void updateStaff(member, 'rotate-otp')} className="min-h-11 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40">Send New Weekly Code</button><button type="button" disabled={rosterBusy} onClick={() => void updateStaff(member, 'toggle-active')} className="min-h-11 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40">{member.is_active ? 'Suspend' : 'Restore'}</button><button type="button" disabled={rosterBusy} onClick={() => void removeStaff(member)} className="min-h-11 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-40">Remove</button></div>}</article>)}{staff.length === 0 && rosterBusy && <p className="py-4 text-sm text-slate-500">Loading authorized personnel…</p>}{staff.filter(member => member.role !== 'Owner').length === 0 && !rosterBusy && <p className="py-4 text-sm text-slate-500">No registrars onboarded yet. Add a staff member above to send their first 7-day access code.</p>}</div>
    </section>}
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="font-semibold text-slate-900">Full Data &amp; Media Backup (.zip)</h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Request a 15-minute verification link to download all CSV data and .webp receipts, selfies, and email attachments.</p>
      <button type="button" disabled={isRequestingBackup} onClick={onRequestBackup} className="mt-4 min-h-11 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50 print:hidden">{isRequestingBackup ? 'Sending…' : 'Send Download Link to courseregistration.csda@gmail.com'}</button>
      {backupStatus && <p role="status" className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">{backupStatus}</p>}
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">Security &amp; Entry-Point Architecture</h2><div className="mt-4 divide-y divide-slate-100">{entryPoints.map(([name,endpoint,status])=><div key={name} className="grid gap-2 py-3 first:pt-0 sm:grid-cols-[1fr_1.2fr_auto] sm:items-center"><strong className="text-sm text-slate-800">{name}</strong><span className="text-xs text-slate-600">{endpoint}</span><span className="inline-flex w-fit rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800">{status}</span></div>)}</div></section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">Philippine DPA (RA 10173) &amp; CSDA Governance Ledger</h2><p className="mt-1 text-xs text-slate-500">Cordillera School of Digital Arts · Baguio City, Philippines</p><div className="mt-4 grid gap-3 lg:grid-cols-2">
      <article className="rounded-xl border border-slate-200 p-4"><h3 className="text-sm font-semibold">Data Retention &amp; Privacy Ledger (RA 10173)</h3><div className="mt-3 grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold text-slate-700">What CSDA Keeps</p><p className="mt-1 text-xs leading-5 text-slate-600">Student name, contact, tuition schedule, and audit selfies.</p></div><div><p className="text-xs font-semibold text-slate-700">Never Stored</p><p className="mt-1 text-xs leading-5 text-slate-600">Raw card numbers, plaintext passwords, or browser localStorage auth tokens.</p></div></div></article>
      <article className="rounded-xl border border-slate-200 p-4"><h3 className="text-sm font-semibold">Enrollment &amp; Payment Verification SOP</h3><p className="mt-2 text-xs leading-5 text-slate-600">Check bank deposit slips against Security Bank; require live .webp registrar selfie capture; issue a BIR official receipt.</p></article>
      <article className="rounded-xl border border-slate-200 p-4"><h3 className="text-sm font-semibold">Email Campaign &amp; Opt-Out SOP</h3><p className="mt-2 text-xs leading-5 text-slate-600">Google Bulk Sender and RA 10173: use opt-in CSV audiences only, honor Reply “STOP” opt-outs, and pace sends at ≤70% of the daily quota.</p></article>
      <article className="rounded-xl border border-slate-200 p-4"><h3 className="text-sm font-semibold">72-Hour Data Breach &amp; Incident Protocol</h3><p className="mt-2 text-xs leading-5 text-slate-600">Immediately invalidate credentials and sessions; review Supabase audit logs; complete the NPC 72-hour notification checklist.</p></article>
    </div></section>
    <section className="min-h-32 rounded-2xl border border-dashed border-slate-300 bg-white/70 p-5"><h2 className="font-semibold text-slate-900">CPT Operational Modules</h2><p className="mt-1 text-sm leading-6 text-slate-500">Modular workspace reserved for future CPT operational tools.</p></section>
  </div>;
}
