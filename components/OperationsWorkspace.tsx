'use client';

export default function OperationsWorkspace({
  isRequestingBackup,
  backupStatus,
  onRequestBackup,
}: {
  isRequestingBackup: boolean;
  backupStatus: string;
  onRequestBackup: () => void;
}) {
  const entryPoints = [
    ['Student Intake', '/api/catch', 'Active · Validated intake endpoint'],
    ['Registrar Login', '15-min inactivity lock + 5-try lockout', 'Active · Session and brute-force safeguards'],
    ['Finance Vault', 'Mandatory .webp registrar selfie', 'Active · Verification required'],
    ['The Banner Studio', 'In-memory JPEG CID · Zero Storage', 'Active · Compressed inline campaign artwork'],
  ];
  return <div className="space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="font-semibold text-slate-900">Full Data &amp; Media Backup (.zip)</h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Request a 15-minute verification link to download all CSV data and .webp receipts, selfies, and email attachments.</p>
      <button type="button" disabled={isRequestingBackup} onClick={onRequestBackup} className="mt-4 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50 print:hidden">{isRequestingBackup ? 'Sending…' : 'Send Download Link to courseregistration.csda@gmail.com'}</button>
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
