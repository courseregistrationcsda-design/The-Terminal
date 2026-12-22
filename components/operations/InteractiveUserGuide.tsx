'use client';

import { useRef, useState, type KeyboardEvent } from 'react';

type GuideStep = { title: string; description: string; visual: 'login' | 'alerts' | 'status' | 'thread' | 'settings' | 'pipeline' | 'verify' | 'roster' | 'mail' | 'backup' };
type GuideTab = { id: string; label: string; steps: GuideStep[] };

const GUIDE_TABS: GuideTab[] = [
  {
    id: 'daily',
    label: 'Daily Registrar Desk',
    steps: [
      { title: 'Login & Role Access', description: 'Owners sign in with their permanent six-digit code. Registrars use a rotating weekly code that expires after seven days. Check the role shown in the top-right Profile menu before making changes.', visual: 'login' },
      { title: 'Spot New Alerts', description: 'Use the left sidebar app badges to distinguish enrollment entries from inquiries. New submissions and replies arrive live, with an alert chime to help the desk catch them promptly.', visual: 'alerts' },
      { title: '5-Second Follow-Up', description: 'Move a record through New → Called → Confirmed → Archived as work progresses. Add a short registrar note after contact so the next teammate can avoid a duplicate call.', visual: 'status' },
      { title: 'One-Thread Reply & CSV Export', description: 'Reply from the applicant’s existing email thread so the conversation stays continuous. Export CSV gives the desk an immediate, cross-device copy of its records.', visual: 'thread' },
    ],
  },
  {
    id: 'apps',
    label: 'Connect a New App / Ad',
    steps: [
      { title: 'Enroll in Settings', description: 'In Operations → Enrolled Apps, enter a clear Display Name, a unique lowercase app_id slug, and an approved CSDA email address for registrar replies.', visual: 'settings' },
      { title: 'Copy 1-Click Setup Prompt', description: 'Copy the setup prompt and paste it into the child app’s coding agent. The integration uses the approved setup flow; no x-terminal-key is required.', visual: 'pipeline' },
      { title: 'Live Test & Verify', description: 'Send a test entry from the child app and confirm the intake responds 201 ok. Archive a finished campaign when appropriate; its history remains available.', visual: 'verify' },
    ],
  },
  {
    id: 'owner',
    label: 'Owner & Security Controls',
    steps: [
      { title: 'Staff Roster & Weekly OTP', description: 'Owners can add or revoke Registrar access and issue rotating six-digit codes. Each Registrar code is valid for seven days; the Owner’s permanent code remains separate.', visual: 'roster' },
      { title: 'Safe Rollout Gmail Switch', description: 'Use Testing Mode to forward messages during a rollout. Switch to Clean Inbox Mode when ready for normal registrar delivery.', visual: 'mail' },
      { title: 'DPA Compliance & .zip Backups', description: 'Review the RA 10173 disclosure records below this guide. The backup control sends a verified link to download a full .zip archive of records.', visual: 'backup' },
    ],
  },
];

function GuideIllustration({ step, stepIndex, tabId }: { step: GuideStep; stepIndex: number; tabId: string }) {
  const sceneKey = `${tabId}-${stepIndex}`;
  return <div key={sceneKey} className="guide-visual-stage relative flex min-h-[250px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-4 sm:min-h-[300px]" data-scene={step.visual}>
    <div className="absolute left-4 top-4 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500"><span className="h-2 w-2 rounded-full bg-[var(--brand-primary)]"/>Step {stepIndex + 1} visual</div>
    {step.visual === 'login' && <div className="guide-card w-full max-w-xs rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-900">The Terminal</span><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">Secure sign in</span></div><div className="mt-4 space-y-2"><div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"><span className="text-xs text-slate-700">Owner</span><span className="text-[10px] font-medium text-[var(--brand-primary)]">Permanent · 6 digits</span></div><div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"><span className="text-xs text-slate-700">Registrar</span><span className="text-[10px] font-medium text-slate-600">Weekly · 7 days</span></div></div><div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-600"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">P</span>Profile · confirm your role</div></div>}
    {step.visual === 'alerts' && <div className="guide-card w-full max-w-xs rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="mb-3 text-xs font-semibold text-slate-800">Operations inbox</div><div className="space-y-2"><div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-3"><span className="text-xs text-slate-700">Enrollments</span><span className="guide-badge rounded-full bg-[var(--brand-primary)] px-2.5 py-1 text-[10px] font-bold text-white">3 new</span></div><div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-3"><span className="text-xs text-slate-700">Inquiries</span><span className="rounded-full bg-slate-200 px-2.5 py-1 text-[10px] font-bold text-slate-700">1 new</span></div></div><div className="mt-3 flex items-center gap-2 text-[11px] text-slate-500"><svg viewBox="0 0 24 24" className="h-4 w-4 text-[var(--brand-primary)]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4Z"/><path d="M17 9a5 5 0 0 1 0 6m2-9a9 9 0 0 1 0 12"/></svg>Live alert chime enabled</div></div>}
    {step.visual === 'status' && <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-xs font-semibold text-slate-800">Follow-up status</div><div className="mt-4 flex flex-wrap items-center gap-2">{['New', 'Called', 'Confirmed', 'Archived'].map((label, index) => <span key={label} className={`guide-status-pill rounded-full border px-3 py-2 text-[10px] font-semibold ${index === 0 ? 'border-[var(--brand-primary)] bg-slate-50 text-[var(--brand-primary)]' : 'border-slate-200 bg-white text-slate-600'}`}>{label}</span>)}</div><div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3"><div className="text-[10px] font-semibold text-slate-700">Registrar note</div><div className="mt-1 text-[11px] text-slate-500">Called guardian · follow up tomorrow</div></div></div>}
    {step.visual === 'thread' && <div className="grid w-full max-w-sm gap-3 sm:grid-cols-2"><div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><div className="text-[10px] font-semibold text-slate-700">One continuous thread</div><div className="mt-3 space-y-2"><div className="rounded-lg bg-slate-50 p-2 text-[10px] text-slate-600">Applicant · question</div><div className="ml-4 rounded-lg border border-slate-200 p-2 text-[10px] text-slate-600">Registrar · reply</div></div></div><div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-3 text-center shadow-sm"><svg viewBox="0 0 36 36" className="h-9 w-9 text-[var(--brand-primary)]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M8 5h14l6 6v20H8z"/><path d="M22 5v7h7M12 18h12M12 23h12M12 28h8"/></svg><span className="mt-2 text-xs font-semibold text-slate-800">Export CSV</span><span className="text-[10px] text-slate-500">Instant desk copy</span></div></div>}
    {step.visual === 'settings' && <div className="w-full max-w-xs rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="mb-3 text-xs font-semibold text-slate-800">Enrolled App</div>{[['Display Name', 'Example App'], ['app_id', 'example_app'], ['Approved CSDA email', 'team@csda.edu.ph']].map(([label, value]) => <div key={label} className="mb-2 rounded-lg border border-slate-200 px-3 py-2"><div className="text-[9px] font-medium text-slate-500">{label}</div><div className="mt-0.5 truncate text-[11px] font-semibold text-slate-700">{value}</div></div>)}</div>}
    {step.visual === 'pipeline' && <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-center text-xs font-semibold text-slate-800">Child app → The Terminal</div><div className="mt-5 grid grid-cols-3 items-center gap-2"><div className="guide-pipeline-node rounded-lg border border-slate-200 bg-slate-50 px-2 py-3 text-center text-[10px] font-medium text-slate-700">Form</div><div className="guide-pipeline-node rounded-lg border border-slate-200 bg-slate-50 px-2 py-3 text-center text-[10px] font-medium text-slate-700">/api/catch</div><div className="guide-pipeline-node rounded-lg border border-slate-200 bg-slate-50 px-2 py-3 text-center text-[10px] font-medium text-slate-700">Inbox</div></div><div className="mt-4 flex justify-center"><span className="rounded-full border border-slate-200 px-3 py-1 text-[10px] font-medium text-slate-600">Setup prompt · no x-terminal-key</span></div></div>}
    {step.visual === 'verify' && <div className="w-full max-w-xs rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between"><span className="text-xs font-semibold text-slate-800">Test submission</span><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">201 ok</span></div><div className="mt-4 rounded-lg border border-slate-200 p-3"><div className="text-[10px] text-slate-500">Campaign status</div><div className="mt-1 flex items-center justify-between"><span className="text-xs font-medium text-slate-700">Archived</span><span className="text-[10px] text-slate-500">History retained</span></div></div></div>}
    {step.visual === 'roster' && <div className="grid w-full max-w-sm grid-cols-2 gap-3"><div className="rounded-xl border border-slate-200 bg-white p-3 text-center shadow-sm"><div className="text-[10px] text-slate-500">Registrar access</div><div className="mt-2 text-lg font-semibold tracking-[0.2em] text-slate-800">••••••</div><div className="mt-2 text-[10px] font-medium text-slate-600">7-day code</div></div><div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><svg viewBox="0 0 80 80" className="h-16 w-16 text-[var(--brand-primary)]" aria-hidden="true"><circle cx="40" cy="40" r="31" fill="none" stroke="currentColor" strokeOpacity=".15" strokeWidth="7"/><circle className="guide-countdown-ring" cx="40" cy="40" r="31" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeDasharray="195" strokeDashoffset="32" transform="rotate(-90 40 40)"/><text x="40" y="44" textAnchor="middle" className="fill-slate-700" fontSize="13" fontWeight="600">7 days</text></svg><span className="mt-1 text-[10px] text-slate-500">Rotating OTP</span></div></div>}
    {step.visual === 'mail' && <div className="w-full max-w-xs rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-xs font-semibold text-slate-800">Registrar Gmail routing</div><div className="mt-4 space-y-2"><div className="flex items-center justify-between rounded-lg border border-slate-200 p-3"><span className="text-[11px] text-slate-700">Testing Mode</span><span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-semibold text-slate-600">Forward copy</span></div><div className="flex items-center justify-between rounded-lg border border-slate-200 p-3"><span className="text-[11px] text-slate-700">Clean Inbox Mode</span><span className="guide-mode-indicator h-3 w-3 rounded-full bg-[var(--brand-primary)]"/></div></div></div>}
    {step.visual === 'backup' && <div className="grid w-full max-w-sm grid-cols-2 gap-3"><div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-4 text-center shadow-sm"><svg viewBox="0 0 40 40" className="h-9 w-9 text-[var(--brand-primary)]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20 4v20m-7-7 7 7 7-7M6 26v8h28v-8"/></svg><span className="mt-2 text-xs font-semibold text-slate-800">Full .zip</span></div><div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-4 text-center shadow-sm"><span className="text-xs font-semibold text-slate-800">RA 10173</span><span className="mt-2 text-[10px] text-slate-500">Disclosure records below</span></div></div>}
  </div>;
}

export default function InteractiveUserGuide() {
  const [expanded, setExpanded] = useState(false);
  const [activeTabIndex, setActiveTabIndex] = useState(0);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeTab = GUIDE_TABS[activeTabIndex];
  const activeStep = activeTab.steps[activeStepIndex];

  function setTab(index: number) {
    setActiveTabIndex(index);
    setActiveStepIndex(0);
  }

  function toggleGuide() {
    if (expanded) {
      setExpanded(false);
      setActiveTabIndex(0);
      setActiveStepIndex(0);
      return;
    }
    setActiveTabIndex(0);
    setActiveStepIndex(0);
    setExpanded(true);
  }

  function handleTopicKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = (activeTabIndex + direction + GUIDE_TABS.length) % GUIDE_TABS.length;
    setTab(nextIndex);
    tabButtonRefs.current[nextIndex]?.focus();
  }

  function handleGuideKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.target instanceof HTMLElement && event.target.closest('[role="tablist"]')) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setActiveStepIndex(current => Math.max(0, current - 1));
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      setActiveStepIndex(current => Math.min(activeTab.steps.length - 1, current + 1));
    }
  }

  return <section className="hidden md:block" aria-label="Interactive Staff & Owner Guide">
    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><h2 className="text-sm font-semibold text-slate-900 sm:text-base">Interactive Staff &amp; Owner Guide</h2><p className="mt-1 text-xs leading-5 text-slate-600">Step-by-step visual walkthroughs for Daily Desk, App Onboarding, and Owner Security</p></div>
        <button type="button" onClick={toggleGuide} aria-expanded={expanded} className="min-h-11 shrink-0 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]">{expanded ? 'Collapse Guide' : 'Open Guide'}</button>
      </header>
      {expanded && <div className="mt-4" onKeyDown={handleGuideKeyDown}>
        <div role="tablist" aria-label="Guide topics" onKeyDown={handleTopicKeyDown} className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">{GUIDE_TABS.map((tab, index) => <button key={tab.id} ref={element => { tabButtonRefs.current[index] = element; }} id={`guide-tab-${tab.id}`} type="button" role="tab" tabIndex={activeTabIndex === index ? 0 : -1} aria-selected={activeTabIndex === index} aria-controls="guide-panel" onClick={() => setTab(index)} className={`min-h-11 flex-1 rounded-lg border px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] ${activeTabIndex === index ? 'border-[var(--brand-primary)] bg-slate-50 text-[var(--brand-primary)]' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>{tab.label}</button>)}</div>
        <div id="guide-panel" role="tabpanel" aria-labelledby={`guide-tab-${activeTab.id}`} className="mt-4 grid min-w-0 grid-cols-[45fr_55fr] items-stretch gap-5">
          <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-4" aria-label={`${activeTab.label} steps`}>
            <div className="flex items-center justify-between gap-2"><span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Step {activeStepIndex + 1} of {activeTab.steps.length}</span><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-700">{activeTab.steps.length} steps</span></div>
            <h3 className="mt-4 text-base font-semibold leading-6 text-slate-900">{activeStep.title}</h3>
            <p className="mt-2 flex-1 text-sm leading-6 text-slate-600">{activeStep.description}</p>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3"><button type="button" disabled={activeStepIndex === 0} onClick={() => setActiveStepIndex(current => Math.max(0, current - 1))} className="min-h-11 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40">Prev Step</button><div className="flex items-center gap-1.5" aria-label="Step progress">{activeTab.steps.map((stepItem, index) => <span key={stepItem.title} aria-current={activeStepIndex === index ? 'step' : undefined} className={`h-2 w-2 rounded-full ${activeStepIndex === index ? 'bg-[var(--brand-primary)]' : 'bg-slate-300'}`}/>)}</div><button type="button" disabled={activeStepIndex === activeTab.steps.length - 1} onClick={() => setActiveStepIndex(current => Math.min(activeTab.steps.length - 1, current + 1))} className="min-h-11 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40">Next Step</button></div>
          </section>
          <section className="min-w-0" aria-label="Visual walkthrough"><GuideIllustration step={activeStep} stepIndex={activeStepIndex} tabId={activeTab.id}/></section>
        </div>
        <div className="sr-only" aria-live="polite">{activeTab.label}, step {activeStepIndex + 1}: {activeStep.title}</div>
      </div>}
    </div>
    <style jsx>{`
      @media (prefers-reduced-motion: no-preference) {
        .guide-badge { animation: guide-pulse 1.8s ease-in-out infinite; }
        .guide-status-pill:first-child { animation: guide-status-slide 3.2s ease-in-out infinite; }
        .guide-pipeline-node { animation: guide-node-pulse 2.4s ease-in-out infinite; }
        .guide-pipeline-node:nth-child(2) { animation-delay: .3s; }
        .guide-pipeline-node:nth-child(3) { animation-delay: .6s; }
        .guide-countdown-ring { animation: guide-ring-draw 4s ease-in-out infinite alternate; }
        .guide-mode-indicator { animation: guide-mode-pulse 1.8s ease-in-out infinite; }
      }
      @keyframes guide-pulse { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--brand-primary) 0%, transparent); } 50% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--brand-primary) 14%, transparent); } }
      @keyframes guide-status-slide { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(8px); } }
      @keyframes guide-node-pulse { 0%, 100% { border-color: color-mix(in srgb, var(--brand-primary) 16%, transparent); } 50% { border-color: var(--brand-primary); } }
      @keyframes guide-ring-draw { from { stroke-dashoffset: 190; } to { stroke-dashoffset: 32; } }
      @keyframes guide-mode-pulse { 0%, 100% { opacity: .45; } 50% { opacity: 1; } }
    `}</style>
  </section>;
}
