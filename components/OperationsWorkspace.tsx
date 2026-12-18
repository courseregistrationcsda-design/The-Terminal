'use client';

import { useEffect, useState } from 'react';
import {
  complianceDocumentToText,
  CSDA_COMPLIANCE_DOCS,
  type ComplianceDocument,
  type ComplianceSection,
} from '@/lib/csdaComplianceDocs';

function ComplianceSectionView({
  document,
  section,
  checklistState,
  onToggleChecklistItem,
}: {
  document: ComplianceDocument;
  section: ComplianceSection;
  checklistState: Record<string, boolean>;
  onToggleChecklistItem: (key: string) => void;
}) {
  if (section.kind === 'paragraph') return <section className="compliance-doc-section">
    {section.title && <h3 className="mb-2 text-sm font-bold text-slate-900">{section.title}</h3>}
    {section.text.map((paragraph, index) => <p key={index} className="mb-3 text-sm leading-7 text-slate-700 last:mb-0">{paragraph}</p>)}
  </section>;

  if (section.kind === 'bullets') return <section className="compliance-doc-section">
    {section.title && <h3 className="mb-2 text-sm font-bold text-slate-900">{section.title}</h3>}
    <ul className="list-disc space-y-2 pl-5 text-sm leading-7 text-slate-700">{section.items.map((item, index) => <li key={index}>{item}</li>)}</ul>
  </section>;

  if (section.kind === 'callout') return <aside className="compliance-doc-section rounded-xl border border-blue-200 bg-blue-50 p-4">
    <h3 className="text-sm font-bold text-slate-900">{section.title}</h3>
    <p className="mt-2 text-sm leading-7 text-slate-700">{section.text}</p>
  </aside>;

  if (section.kind === 'table') return <section className="compliance-doc-section">
    {section.title && <h3 className="mb-3 text-sm font-bold text-slate-900">{section.title}</h3>}
    <div className="compliance-table-scroll -mx-1 max-w-full overflow-x-auto rounded-lg border border-slate-200">
      <table className="compliance-doc-table w-full min-w-[560px] table-fixed border-collapse text-left text-xs leading-5 text-slate-700">
        <thead className="bg-slate-100 text-slate-900"><tr>{section.table.headers.map((header, index) => <th key={index} scope="col" className="border-b border-slate-200 px-3 py-2.5 font-bold">{header}</th>)}</tr></thead>
        <tbody>{section.table.rows.map((row, rowIndex) => <tr key={rowIndex} className="align-top even:bg-slate-50">{row.map((cell, cellIndex) => <td key={cellIndex} className="break-words border-b border-slate-200 px-3 py-2.5 last:border-b-0">{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </section>;

  if (section.kind === 'checklist') return <section className="compliance-doc-section rounded-xl border border-amber-200 bg-amber-50 p-4">
    <h3 className="mb-3 text-sm font-bold text-slate-900">{section.title}</h3>
    <p className="mb-3 text-xs leading-5 text-slate-700">Drill state is held in this browser tab only and is not saved to the submission database.</p>
    <ul className="space-y-3">{section.items.map((item, index) => {
      const key = `${document.id}:${index}`;
      const checked = Boolean(checklistState[key]);
      return <li key={key}>
        <button type="button" role="checkbox" aria-checked={checked} onClick={() => onToggleChecklistItem(key)} className="flex w-full items-start gap-3 rounded-lg border border-amber-200 bg-white p-3 text-left text-sm leading-6 text-slate-800 hover:bg-amber-50 focus:outline-none focus:ring-2 focus:ring-blue-600">
          <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs font-bold ${checked ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-500 bg-white text-transparent'}`}>{checked ? '✓' : '✓'}</span>
          <span className={checked ? 'text-slate-600 line-through decoration-slate-500' : ''}>{item}</span>
        </button>
      </li>;
    })}</ul>
  </section>;

  return <section className="compliance-doc-section rounded-xl border border-slate-200 p-4">
    <h3 className="mb-3 text-sm font-bold text-slate-900">{section.title}</h3>
    <div className="space-y-3">{section.roles.map((item, index) => <p key={index} className="whitespace-pre-wrap text-sm leading-7 text-slate-700">{item}</p>)}</div>
  </section>;
}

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
  const [selectedDocument, setSelectedDocument] = useState<ComplianceDocument | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [checklistState, setChecklistState] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!selectedDocument) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedDocument(null);
    };
    const enablePrintMode = () => document.body.classList.add('compliance-print-mode');
    const disablePrintMode = () => document.body.classList.remove('compliance-print-mode');
    window.addEventListener('keydown', closeOnEscape);
    window.addEventListener('beforeprint', enablePrintMode);
    window.addEventListener('afterprint', disablePrintMode);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      window.removeEventListener('beforeprint', enablePrintMode);
      window.removeEventListener('afterprint', disablePrintMode);
      disablePrintMode();
    };
  }, [selectedDocument]);

  function openDocument(item: ComplianceDocument) {
    setCopyStatus('');
    setSelectedDocument(item);
  }

  async function copyDocument() {
    if (!selectedDocument) return;
    try {
      await navigator.clipboard.writeText(complianceDocumentToText(selectedDocument, checklistState));
      setCopyStatus('Full document copied to clipboard.');
    } catch {
      setCopyStatus('Copy was blocked by the browser. Use a secure connection or select and copy the document text.');
    }
  }

  function toggleChecklistItem(key: string) {
    setChecklistState(current => ({ ...current, [key]: !current[key] }));
  }

  return <div className="space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="font-semibold text-slate-900">Full Data &amp; Media Backup (.zip)</h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Request a 15-minute verification link to download all CSV data and .webp receipts, selfies, and email attachments.</p>
      <button type="button" disabled={isRequestingBackup} onClick={onRequestBackup} className="mt-4 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50 print:hidden">{isRequestingBackup ? 'Sending…' : 'Send Download Link to courseregistration.csda@gmail.com'}</button>
      {backupStatus && <p role="status" className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">{backupStatus}</p>}
    </section>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">Security &amp; Entry-Point Architecture</h2><div className="mt-4 divide-y divide-slate-100">{entryPoints.map(([name,endpoint,status])=><div key={name} className="grid gap-2 py-3 first:pt-0 sm:grid-cols-[1fr_1.2fr_auto] sm:items-center"><strong className="text-sm text-slate-800">{name}</strong><span className="text-xs text-slate-600">{endpoint}</span><span className="inline-flex w-fit rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800">{status}</span></div>)}</div></section>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-semibold text-slate-900">Philippine DPA (RA 10173) &amp; CSDA Governance Ledger</h2><p className="mt-1 text-xs text-slate-600">Cordillera School of Digital Arts · Baguio City, Philippines</p></div>
        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-900">3-document compliance pack</span>
      </div>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-700">View, copy, or print/save the complete working documents. Before external use, the designated DPO must verify operational facts, contact details, vendors, retention periods and approval status.</p>
      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        {CSDA_COMPLIANCE_DOCS.map(item => <article key={item.id} className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-bold tracking-widest text-blue-900">DOCUMENT {item.number}</span><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">{item.classification}</span></div>
          <h3 className="mt-3 text-sm font-bold leading-5 text-slate-900">{item.title}</h3>
          <p className="mt-2 text-xs font-medium leading-5 text-slate-700">{item.authority}</p>
          <p className="mt-2 flex-1 text-xs leading-5 text-slate-600">{item.summary}</p>
          <p className="mt-3 text-[11px] text-slate-600">{item.version} · Updated {item.updated}</p>
          <button type="button" onClick={() => openDocument(item)} className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-700 focus:ring-offset-2">Open document</button>
        </article>)}
      </div>
    </section>

    <section className="min-h-32 rounded-2xl border border-dashed border-slate-300 bg-white/70 p-5"><h2 className="font-semibold text-slate-900">CPT Operational Modules</h2><p className="mt-1 text-sm leading-6 text-slate-600">Modular workspace reserved for future CPT operational tools.</p></section>

    {selectedDocument && <div className="compliance-modal-backdrop fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-6" onMouseDown={event => { if (event.target === event.currentTarget) setSelectedDocument(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="compliance-document-title" className="compliance-modal-card my-auto flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="compliance-print-hide flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white p-4 sm:px-6">
          <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-widest text-blue-900">CSDA Governance Ledger · Document {selectedDocument.number}</p><h2 className="mt-1 text-base font-bold leading-6 text-slate-900">{selectedDocument.shortTitle}</h2></div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={copyDocument} className="min-h-10 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-700">Copy full text</button>
            <button type="button" onClick={() => window.print()} className="min-h-10 rounded-lg bg-blue-800 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-700 focus:ring-offset-2">Print / Save PDF</button>
            <button type="button" onClick={() => setSelectedDocument(null)} aria-label="Close document" className="min-h-10 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-700">Close <span aria-hidden="true">×</span></button>
          </div>
        </header>
        {copyStatus && <p role="status" className="compliance-print-hide border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-800 sm:px-6">{copyStatus}</p>}
        <div className="compliance-doc-scroll min-h-0 overflow-y-auto px-4 py-5 sm:px-8 sm:py-7">
          <article className="compliance-print-sheet mx-auto max-w-4xl text-slate-900">
            <header className="border-b-2 border-slate-900 pb-5">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-700">CORDILLERA SCHOOL OF DIGITAL ARTS · BAGUIO CITY, PHILIPPINES</p>
              <p className="mt-4 text-xs font-bold uppercase tracking-widest text-blue-900">DOCUMENT {selectedDocument.number} · {selectedDocument.classification}</p>
              <h1 id="compliance-document-title" className="mt-2 text-2xl font-bold leading-tight text-slate-950 sm:text-3xl">{selectedDocument.title}</h1>
              <p className="mt-3 text-sm font-semibold leading-6 text-slate-800">{selectedDocument.subtitle}</p>
              <p className="mt-2 text-sm leading-6 text-slate-700">{selectedDocument.authority}</p>
              <p className="mt-3 text-xs font-medium text-slate-700">{selectedDocument.version} · Updated {selectedDocument.updated}</p>
              <p className="mt-4 rounded-lg bg-slate-100 p-3 text-sm leading-6 text-slate-800">{selectedDocument.summary}</p>
            </header>
            <div className="compliance-document-body mt-6 space-y-6">
              {selectedDocument.sections.map((section, index) => <ComplianceSectionView key={`${selectedDocument.id}-${index}`} document={selectedDocument} section={section} checklistState={checklistState} onToggleChecklistItem={toggleChecklistItem} />)}
            </div>
            <footer className="mt-8 border-t border-slate-300 pt-4 text-[11px] leading-5 text-slate-700">
              Controlled working document · Verify approved version and contact details before use · Keep completed forms and incident records under CSDA access and retention controls.
            </footer>
          </article>
        </div>
      </section>
    </div>}

    <style jsx global>{`
      @media print {
        @page { size: A4 portrait; margin: 14mm; }
        body.compliance-print-mode, body.compliance-print-mode html { width: 100% !important; min-height: 0 !important; background: #fff !important; }
        body.compliance-print-mode * { visibility: hidden !important; }
        body.compliance-print-mode .compliance-modal-backdrop,
        body.compliance-print-mode .compliance-modal-backdrop * { visibility: visible !important; }
        body.compliance-print-mode .compliance-modal-backdrop { position: static !important; display: block !important; width: 100% !important; height: auto !important; min-height: 0 !important; padding: 0 !important; overflow: visible !important; background: #fff !important; }
        body.compliance-print-mode .compliance-modal-card { display: block !important; width: 100% !important; max-width: none !important; max-height: none !important; margin: 0 !important; overflow: visible !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
        body.compliance-print-mode .compliance-doc-scroll { display: block !important; max-height: none !important; overflow: visible !important; padding: 0 !important; }
        body.compliance-print-mode .compliance-print-sheet { width: 100% !important; max-width: none !important; margin: 0 !important; }
        body.compliance-print-mode .compliance-print-hide { display: none !important; }
        body.compliance-print-mode .compliance-doc-section { break-inside: avoid-page; }
        body.compliance-print-mode .compliance-table-scroll { overflow: visible !important; }
        body.compliance-print-mode .compliance-doc-table { width: 100% !important; min-width: 0 !important; table-layout: fixed !important; font-size: 8pt !important; }
        body.compliance-print-mode .compliance-doc-table th,
        body.compliance-print-mode .compliance-doc-table td { padding: 4pt !important; overflow-wrap: anywhere !important; }
        body.compliance-print-mode .compliance-modal-backdrop button[role="checkbox"] { display: flex !important; width: 100% !important; margin-bottom: 4pt !important; border-color: #94a3b8 !important; color: #1e293b !important; }
      }
    `}</style>
  </div>;
}
