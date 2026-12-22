'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const tabs = ['1. System Overview', '2. Social Media Catcher', '3. Daily Triage & Notes', '4. Email Replies', '5. Payments, Audit & Operations'];
type Theme = 'light' | 'dark';

function Workflow({ title, children }: { title: string; children: ReactNode }) {
  return <section className="guide-card rounded-2xl border p-4 sm:p-5"><h3 className="text-base font-bold">{title}</h3><div className="mt-4">{children}</div></section>;
}

export default function InteractiveUserGuide() {
  const [expanded, setExpanded] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const [theme, setTheme] = useState<Theme>('light');
  const [tab, setTab] = useState(0);
  const [urgency, setUrgency] = useState('4m Fresh');
  const [cardStep, setCardStep] = useState(0);
  const [triageStep, setTriageStep] = useState(false);
  const [auditStep, setAuditStep] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const palette: CSSProperties = theme === 'light' ? {
    ['--guide-canvas' as string]: '#F8FAFC', ['--guide-card' as string]: '#FFFFFF', ['--guide-panel' as string]: '#F1F5F9', ['--guide-border' as string]: '#E2E8F0', ['--guide-text' as string]: '#0F172A', ['--guide-muted' as string]: '#334155', ['--guide-accent' as string]: '#0F766E', ['--guide-accent-text' as string]: '#FFFFFF',
  } : {
    ['--guide-canvas' as string]: '#090D16', ['--guide-card' as string]: '#111827', ['--guide-panel' as string]: '#1E293B', ['--guide-border' as string]: '#334155', ['--guide-text' as string]: '#F8FAFC', ['--guide-muted' as string]: '#CBD5E1', ['--guide-accent' as string]: '#2DD4BF', ['--guide-accent-text' as string]: '#042F2E',
  };

  useEffect(() => {
    const open = () => { returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setOverlay(true); setExpanded(true); };
    const checkHash = () => { if (window.location.hash === '#open-guide') { open(); window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`); } };
    checkHash();
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !overlayRef.current) return;
      event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
      setOverlay(false); setExpanded(false);
    };
    window.addEventListener('csda:open-guide', open);
    window.addEventListener('hashchange', checkHash);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('csda:open-guide', open); window.removeEventListener('hashchange', checkHash); window.removeEventListener('keydown', key, true); };
  }, []);
  useEffect(() => {
    if (!overlay) return;
    const portalRoot = overlayRef.current;
    if (!portalRoot) return;
    const changed: Array<{ element: HTMLElement; wasInert: boolean }> = [];
    for (const element of Array.from(document.body.children)) {
      if (element instanceof HTMLElement && element !== portalRoot) { changed.push({ element, wasInert: element.inert }); element.inert = true; }
    }
    closeRef.current?.focus();
    return () => {
      for (const item of changed) item.element.inert = item.wasInert;
      returnFocusRef.current?.focus();
    };
  }, [overlay]);
  useEffect(() => {
    if (!autoPlay) return;
    const timer = window.setInterval(() => setCardStep(value => (value + 1) % 3), 1800);
    return () => window.clearInterval(timer);
  }, [autoPlay]);

  const content = <div className="guide-reader min-w-0" style={palette}>
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--guide-border)] pb-4">
      <div><h2 className="text-lg font-extrabold">Interactive Staff &amp; Owner Guide</h2><p className="mt-1 text-sm text-[var(--guide-muted)]">A practical, click-through handbook for the registrar desk.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} className="min-h-11 rounded-full border border-[var(--guide-border)] bg-[var(--guide-card)] px-4 text-sm font-bold">{theme === 'light' ? 'Light' : 'Dark'} / {theme === 'light' ? 'Dark' : 'Light'}</button>
        {overlay && <button ref={closeRef} type="button" onClick={() => { setOverlay(false); setExpanded(false); }} className="min-h-11 min-w-11 rounded-lg bg-[var(--guide-accent)] px-4 font-bold text-[var(--guide-accent-text)]">Close</button>}
      </div>
    </header>
    <nav aria-label="Guide modules" className="mt-4 flex gap-2 overflow-x-auto pb-2">{tabs.map((label, index) => <button key={label} type="button" aria-current={tab === index ? 'page' : undefined} onClick={() => setTab(index)} className={`min-h-11 shrink-0 rounded-xl border px-3 text-sm font-bold ${tab === index ? 'border-transparent bg-[var(--guide-accent)] text-[var(--guide-accent-text)]' : 'border-[var(--guide-border)] bg-[var(--guide-card)]'}`}>{label}</button>)}</nav>
    <div className="mt-4 grid min-w-0 gap-4">
      {tab === 0 && <><Workflow title="How The Terminal works"><p className="text-sm leading-6 text-[var(--guide-muted)]">Four doorways bring work in. The left sidebar is your action queue; Operations is where owners configure the desk.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-[var(--guide-border)] bg-[var(--guide-panel)] p-3"><strong>Inbound doorways</strong><ul className="mt-2 list-disc pl-5 text-sm leading-6"><li>CSDA Term 2027</li><li>Saturday Creators</li><li>Homeschool Ads</li><li>Social Media Catcher at /c/[slug]</li></ul></div><div className="rounded-xl border border-[var(--guide-border)] bg-[var(--guide-panel)] p-3"><strong>Operations</strong><ul className="mt-2 list-disc pl-5 text-sm leading-6"><li>Enrolled Apps: approved intake sources</li><li>The Banner: outbound email campaigns</li><li>Archives: finished records</li><li>Disclosures &amp; Security: documents and guide</li></ul></div></div><p className="mt-3 text-sm leading-6 text-[var(--guide-muted)]"><b>All Submissions</b> shows the combined queue. <b>Export CSV</b> downloads a spreadsheet copy. Registrars handle assigned follow-up; Owners manage access, apps, campaigns, and security settings.</p></Workflow><Workflow title="System map"><div className="grid gap-2 text-center text-sm font-semibold sm:grid-cols-[1fr_auto_1fr_auto_1fr]"><div className="rounded-xl bg-[var(--guide-panel)] p-4">4 inbound doorways</div><span aria-hidden="true" className="self-center">→</span><div className="rounded-xl bg-[var(--guide-panel)] p-4">Left sidebar action queue</div><span aria-hidden="true" className="self-center">→</span><div className="rounded-xl bg-[var(--guide-panel)] p-4">Operations controls</div></div></Workflow></>}
      {tab === 1 && <><Workflow title="60-second activation"><ol className="list-decimal space-y-2 pl-5 text-sm leading-6"><li>Check Enrolled Apps first. Reuse the existing <b>social-inquiries</b> app if it is already listed; otherwise choose an unused App ID to avoid a duplicate.</li><li>Open Operations → Enrolled Apps → <b>+ Enroll New App / Ad</b>.</li><li>Use Display Name <b>Social Inquiries</b>, App ID <b>social-inquiries</b>, approved source email <b>courseregistration.csda@gmail.com</b>.</li><li>Open <b>/builder</b>, choose the enrolled app and Facebook, Instagram, TikTok, or Messenger.</li><li>Use the default card or upload a 1200×630 JPG, PNG, or WebP (up to 5 MB). Copy the link and paste it into Facebook.</li><li>Wait about two seconds for the preview, then erase the typed URL from the caption before posting. The clickable card remains.</li></ol></Workflow><Workflow title="Animation 1 · Poster-to-Card simulator"><p className="rounded-xl bg-[var(--guide-panel)] p-4 text-sm font-semibold" aria-live="polite">{['1. Paste Link', '2. 1200×630 card appears — erase URL', '3. Parent taps card — mobile form opens'][cardStep]}</p><div className="mt-3 flex flex-wrap gap-2"><button className="guide-action" type="button" onClick={() => setCardStep((cardStep + 1) % 3)}>Next step</button><button className="guide-action" type="button" onClick={() => setAutoPlay(!autoPlay)}>{autoPlay ? 'Pause autoplay' : 'Auto-play'}</button></div></Workflow><Workflow title="Animation 2 · Urgency SLA timer sandbox"><div className="rounded-xl border border-[var(--guide-border)] bg-[var(--guide-panel)] p-4"><div className="flex flex-wrap items-center justify-between gap-2"><b>Social Inquiries · Sample row</b><span className={`rounded-full px-3 py-2 text-sm font-bold ${urgency === '35m Overdue' ? 'bg-rose-800 text-white' : urgency === '22m Warning' ? 'bg-amber-800 text-white' : 'bg-emerald-800 text-white'}`}>{urgency === 'Mark Called' ? 'Called' : urgency}</span></div><p className="mt-2 text-sm">Sample timestamp: Dec 22, 2026 · 9:00 AM (Asia/Manila)</p><div className="mt-3 flex flex-wrap gap-2">{['4m Fresh', '22m Warning', '35m Overdue', 'Mark Called'].map(value => <button key={value} type="button" onClick={() => setUrgency(value)} className="guide-action">{value}</button>)}</div></div></Workflow></>}
      {tab === 2 && <><Workflow title="Daily triage and safe notes"><p className="text-sm leading-6 text-[var(--guide-muted)]">Work each row through <b>New → Called → Confirmed → Archived</b>. Add concise notes after calls so teammates know what happened and what comes next. Notes are appended to the shared timeline; one registrar’s save should not replace another registrar’s note.</p></Workflow><Workflow title="Animation 3 · Drawer triage and collision-safe note merge"><div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl bg-[var(--guide-panel)] p-4"><b>Registrar A</b><p className="mt-2 text-sm">{triageStep ? 'Called family · requested course details' : 'Saving call note…'}</p></div><div className="rounded-xl bg-[var(--guide-panel)] p-4"><b>Registrar B</b><p className="mt-2 text-sm">{triageStep ? 'Sent schedule · follow up Friday' : 'Saving schedule note…'}</p></div></div><button type="button" className="guide-action mt-3" onClick={() => setTriageStep(!triageStep)}>{triageStep ? 'Reset simultaneous save' : 'Save both notes at once'}</button>{triageStep && <p role="status" className="mt-3 rounded-lg bg-[var(--guide-panel)] p-3 text-sm font-bold">Illustration only: two notes appear together in a sample timeline. No record was changed or saved.</p>}</Workflow></>}
      {tab === 3 && <><Workflow title="Single-thread replies and recovery"><p className="text-sm leading-6 text-[var(--guide-muted)]">Reply from <b>courseregistration.csda@gmail.com</b>. Replies stay attached to reference <b>Ref CSDA-2027-XXXXXXXX</b>, so the family and registrar can follow one conversation. After delivery, background recovery retries saving the message and its audit record if the first database write is interrupted.</p></Workflow><Workflow title="Animation 4 · Single-thread email and auto-recovery"><div className="flex flex-wrap items-center justify-center gap-3 text-center text-sm font-bold"><span className="rounded-xl bg-[var(--guide-panel)] p-4">Reply sent</span><span aria-hidden="true">→</span><span className="rounded-xl bg-[var(--guide-panel)] p-4">Gmail thread locked<br/>Ref CSDA-2027-XXXXXXXX</span><span aria-hidden="true">→</span><span className="rounded-xl bg-[var(--guide-accent)] p-4 text-[var(--guide-accent-text)]">Background sync ✓</span></div></Workflow></>}
      {tab === 4 && <><Workflow title="Payments, Audit Vault, and The Banner"><p className="text-sm leading-6 text-[var(--guide-muted)]">Record Official Receipt numbers and references in the Payment Ledger. Each change is written to the Audit Vault with who did it and when; treat saved entries as immutable. Bulk email marketing belongs only in Operations → The Banner, where lists and campaign delivery are managed.</p></Workflow><Workflow title="Animation 5 · Payment ledger to immutable audit vault"><div className="flex flex-wrap items-center gap-3"><button type="button" className="guide-action" onClick={() => setAuditStep(true)}>Record Payment (OR #1042)</button><span aria-hidden="true">→</span><span className="rounded-xl bg-[var(--guide-panel)] p-4" aria-live="polite">{auditStep ? 'Illustration only: OR #1042 sample entry with a fixed sample timestamp · no payment was recorded.' : 'Audit Vault · sample preview only'}</span></div></Workflow></>}
    </div>
  </div>;

  return <section aria-label="Interactive Staff & Owner Guide" className="w-full min-w-0">
    <div className="guide-shell rounded-2xl border p-3 sm:p-5" style={palette}>
      <header className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-base font-extrabold">Interactive Staff &amp; Owner Guide</h2><p className="text-sm text-[var(--guide-muted)]">Optional step-by-step desk guide</p></div><button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="guide-action">{expanded ? 'Collapse guide' : 'Open guide'}</button></header>
      {expanded && !overlay && <div className="mt-4">{content}</div>}
    </div>
    {overlay && typeof document !== 'undefined' && createPortal(<div ref={overlayRef} className="fixed inset-0 z-[10050] flex items-center justify-center bg-slate-950/75 p-0 sm:p-4" onMouseDown={event => { if (event.target === event.currentTarget) { setOverlay(false); setExpanded(false); } }}><section role="dialog" aria-modal="true" aria-label="Interactive Staff and Owner Guide" onKeyDown={event => { if (event.key !== 'Tab') return; const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')); const first = controls[0]; const last = controls[controls.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } }} className="guide-shell h-[100dvh] w-full overflow-y-auto rounded-none border p-4 sm:h-[min(92dvh,900px)] sm:max-w-5xl sm:rounded-2xl sm:p-6" style={palette}>{content}</section></div>, document.body)}
    <style jsx global>{`
      .guide-shell,.guide-reader { color:var(--guide-text); background:var(--guide-canvas); border-color:var(--guide-border); }
      .guide-card { color:var(--guide-text); background:var(--guide-card); border-color:var(--guide-border); }
      .guide-action { min-height:44px; min-width:44px; border-radius:.75rem; border:1px solid var(--guide-border); background:var(--guide-accent); color:var(--guide-accent-text); padding:.65rem 1rem; font-weight:700; }
      @media (prefers-reduced-motion: reduce) { .guide-reader *, .guide-shell * { scroll-behavior:auto !important; animation-duration:.01ms !important; animation-iteration-count:1 !important; transition-duration:.01ms !important; } }
    `}</style>
  </section>;
}
