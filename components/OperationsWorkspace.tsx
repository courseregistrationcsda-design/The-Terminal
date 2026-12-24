'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { loadCsdaComplianceDocument } from '@/lib/csdaComplianceDocs';
import InteractiveUserGuide from '@/components/operations/InteractiveUserGuide';
import type { ComplianceDocument, ComplianceSection } from '@/lib/csdaComplianceTypes';
import { ActionButton } from '@/components/ui/ActionButton';
import { Avatar, AvatarGroup } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { ConfirmMorph } from '@/components/ui/ConfirmMorph';
import { TagInput } from '@/components/ui/TagInput';
import { Toast } from '@/components/ui/Toast';
import { ContactSection, type ContactFormValues } from '@/components/ui/ContactSection';
import { KpiBoard } from '@/components/ui/KpiBoard';
import { DateRangePicker, type DateRangePreset, type DateRangeValue } from '@/components/ui/DateRangePicker';
import { AgentGallery } from '@/components/ui/AgentGallery';
import { SetupGuide } from '@/components/ui/SetupGuide';
import { Calendar, type CalendarEvent } from '@/components/ui/Calendar';

import { safeDateFormat } from '@/lib/safeDateFormat';

async function submitSupportRequest(values: ContactFormValues) {
  const response = await fetch('/api/catch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      app_id: 'terminal-support',
      app_source: 'Registrar Desk & Technical Support',
      source_email: 'courseregistration.csda@gmail.com',
      email: values.email,
      client_name: values.name,
      status: 'New',
      raw_payload: {
        submission_type: 'Terminal Support Request',
        name: values.name,
        email: values.email,
        topic: values.topic,
        message: values.message,
      },
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result?.ok !== true) throw new Error(result?.error || 'The support request could not be sent. Please try again.');
}

type WorkspaceRow = Record<string, unknown>;
type WorkspaceApp = { id: string; app_id: string; display_name: string; is_active?: boolean };

function manilaDateKey(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const part = (type: string) => parts.find(item => item.type === type)?.value || '01';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function shiftDateKey(value: string, days: number) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days, 12));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function readRowDate(row: WorkspaceRow) {
  const payload = row.raw_payload && typeof row.raw_payload === 'object' ? row.raw_payload as WorkspaceRow : {};
  const values = [row.scheduled_callback_at, row.callback_at, row.callback_date, row.follow_up_at, row.next_follow_up_at, payload.scheduled_callback_at, payload.callback_at, payload.callback_date, payload.follow_up_at];
  const found = values.find(value => typeof value === 'string' && value.trim());
  return typeof found === 'string' ? found : '';
}

function calendarEvents(rows: WorkspaceRow[], banners: WorkspaceRow[]): CalendarEvent[] {
  const callbacks = rows.flatMap((row, index) => {
    const start = readRowDate(row);
    if (!start || Number.isNaN(new Date(start).getTime())) return [];
    return [{ id: `callback-${String(row.id || index)}`, title: 'Registrar callback', start: /^\d{4}-\d{2}-\d{2}$/.test(start) ? `${start}T09:00:00+08:00` : start, description: 'Callback scheduled from a registrar submission.', attendees: [], color: '#0F5C6E' }];
  });
  const expirations = banners.flatMap((banner, index) => {
    if (banner.is_active === false) return [];
    const expiry = typeof banner.expires_at === 'string' ? banner.expires_at : '';
    if (!expiry || Number.isNaN(new Date(expiry).getTime()) || new Date(expiry).getTime() <= Date.now()) return [];
    return [{ id: `announcement-${String(banner.id || index)}`, title: `Announcement expires · ${String(banner.message || 'Scheduled banner').slice(0, 54)}`, start: expiry, description: 'Scheduled announcement expiration.', attendees: [], color: '#B55923' }];
  });
  return [...callbacks, ...expirations];
}

const COMPLIANCE_DOCUMENT_CATALOG = [
  { id: 'privacy-notice', number: '01', title: 'Privacy Notice & Consent', authority: 'RA 10173' },
  { id: 'pia-report', number: '02', title: 'Internal PIA Report', authority: 'IRR Rule VI' },
  { id: 'breach-manual', number: '03', title: '72-Hour Breach Manual', authority: 'NPC Circular 16-03' },
] as const;

const COMPLIANCE_DOCUMENT_FOOTER = 'Controlled working document · Verify approved version and contact details before use · Keep completed forms and incident records under CSDA access and retention controls.';

function complianceDocumentToText(document: ComplianceDocument, checklistState: Record<string, boolean>): string {
  const lines = [
    `DOCUMENT ${document.number} — ${document.title}`,
    document.subtitle,
    document.authority,
    `Version: ${document.version} | Updated: ${document.updated} | ${document.classification}`,
    '',
    document.summary,
    ''
  ];
  for (const section of document.sections) {
    if (section.title) lines.push(section.title);
    if (section.kind === 'paragraph') lines.push(...section.text);
    if (section.kind === 'bullets') lines.push(...section.items.map(item => `• ${item}`));
    if (section.kind === 'callout') lines.push(section.text);
    if (section.kind === 'checklist') lines.push(...section.items.map((item, index) => `${checklistState[`${document.id}:${index}`] ? '[x]' : '[ ]'} ${item}`));
    if (section.kind === 'signoff') lines.push(...section.roles);
    if (section.kind === 'table') {
      lines.push(section.table.headers.join(' | '));
      lines.push(...section.table.rows.map(row => row.join(' | ')));
    }
    lines.push('');
  }
  lines.push(COMPLIANCE_DOCUMENT_FOOTER);
  return lines.join('\\n').trim();
}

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

  if (section.kind === 'callout') return <aside className="compliance-doc-section rounded-md border border-blue-200 bg-blue-50 p-4">
    <h3 className="text-sm font-bold text-slate-900">{section.title}</h3>
    <p className="mt-2 text-sm leading-7 text-slate-700">{section.text}</p>
  </aside>;

  if (section.kind === 'table') return <section className="compliance-doc-section">
    {section.title && <h3 className="mb-3 text-sm font-bold text-slate-900">{section.title}</h3>}
    <div className="compliance-table-scroll -mx-1 max-w-full overflow-x-auto rounded-2xl border border-slate-200">
      <table className="compliance-doc-table w-full min-w-[560px] table-fixed border-collapse text-left text-xs leading-5 text-slate-700">
        <thead className="bg-slate-100 text-slate-900"><tr>{section.table.headers.map((header, index) => <th key={index} scope="col" className="border-b border-slate-200 px-3 py-2.5 font-bold">{header}</th>)}</tr></thead>
        <tbody>{section.table.rows.map((row, rowIndex) => <tr key={rowIndex} className="align-top even:bg-slate-50">{row.map((cell, cellIndex) => <td key={cellIndex} className="break-words border-b border-slate-200 px-3 py-2.5 last:border-b-0">{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </section>;

  if (section.kind === 'checklist') return <section className="compliance-doc-section rounded-md border border-amber-200 bg-amber-50 p-4">
    <h3 className="mb-3 text-sm font-bold text-slate-900">{section.title}</h3>
    <p className="mb-3 text-xs leading-5 text-slate-700">Drill state is held in this browser tab only and is not saved to the submission database.</p>
    <ul className="space-y-3">{section.items.map((item, index) => {
      const key = `${document.id}:${index}`;
      const checked = Boolean(checklistState[key]);
      return <li key={key}>
        <button type="button" role="checkbox" aria-checked={checked} onClick={() => onToggleChecklistItem(key)} className="flex w-full items-start gap-3 rounded-[10px] border border-amber-200 bg-white p-3 text-left text-sm leading-6 text-slate-800 hover:bg-amber-50 focus:outline-none focus:ring-2 focus:ring-blue-600">
          <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs font-bold ${checked ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-500 bg-white text-transparent'}`}>{checked ? '✓' : '✓'}</span>
          <span className={checked ? 'text-slate-600 line-through decoration-slate-500' : ''}>{item}</span>
        </button>
      </li>;
    })}</ul>
  </section>;

  return <section className="compliance-doc-section rounded-2xl border border-slate-200 p-4">
    <h3 className="mb-3 text-sm font-bold text-slate-900">{section.title}</h3>
    <div className="space-y-3">{section.roles.map((item, index) => <p key={index} className="whitespace-pre-wrap text-sm leading-7 text-slate-700">{item}</p>)}</div>
  </section>;
}

type StaffRosterRow = { id:string; full_name:string; email:string; role:string; is_active:boolean; otp_expires_at:string|null; last_login_at?:string|null };

function AuthorizedPersonnelManager({notify}:{notify:(message:string,tone:'success'|'danger')=>void}){
  const [rows,setRows]=useState<StaffRosterRow[]>([]);const [fullName,setFullName]=useState('');const [email,setEmail]=useState('');const [inviteEmails,setInviteEmails]=useState<string[]>([]);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const rotationRequestIdsRef=useRef(new Map<string,string>());
  async function refresh(){setBusy(true);try{const response=await fetch('/api/staff',{cache:'no-store'});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Unable to load the roster.');setRows(Array.isArray(result.staff)?result.staff:[]);setError('')}catch(caught){setError(caught instanceof Error?caught.message:'Unable to load the roster.')}finally{setBusy(false)}}
  useEffect(()=>{void refresh()},[]);
  async function add(event:React.FormEvent<HTMLFormElement>){event.preventDefault();if(busy)return;setBusy(true);setError('');try{const response=await fetch('/api/staff',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({fullName,email})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Unable to add staff.');setFullName('');setEmail('');notify(result.emailSent?`Weekly access code sent to ${result.staff.email}.`:'Staff added, but the code email could not be sent. You can retry below.',result.emailSent?'success':'danger');await refresh()}catch(caught){const message=caught instanceof Error?caught.message:'Unable to add staff.';setError(message);notify(message,'danger')}finally{setBusy(false)}}
  async function patch(row:StaffRosterRow,action:'rotate-otp'|'toggle-active'){if(busy)return;setBusy(true);setError('');const requestId=action==='rotate-otp'?(rotationRequestIdsRef.current.get(row.id)||crypto.randomUUID()):undefined;if(requestId)rotationRequestIdsRef.current.set(row.id,requestId);try{const response=await fetch('/api/staff',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id:row.id,action,...(action==='toggle-active'?{is_active:!row.is_active}:{}),...(requestId?{requestId}:{})})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Unable to update staff.');notify(action==='rotate-otp'?(result.emailSent?`New weekly code sent to ${row.email}.`:'Code was rotated but the email could not be sent.'):`${row.full_name} is now ${result.staff.is_active?'active':'suspended'}.`,result.emailSent===false?'danger':'success');await refresh();if(requestId)rotationRequestIdsRef.current.delete(row.id)}catch(caught){const message=caught instanceof Error?caught.message:'Unable to update staff.';setError(message);notify(message,'danger')}finally{setBusy(false)}}
  async function remove(row:StaffRosterRow){if(busy)return;setBusy(true);setError('');try{const response=await fetch('/api/staff',{method:'DELETE',headers:{'content-type':'application/json'},body:JSON.stringify({id:row.id})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Unable to remove staff.');notify(`${row.full_name} was removed.`,'success');await refresh()}catch(caught){const message=caught instanceof Error?caught.message:'Unable to remove staff.';setError(message);notify(message,'danger');throw caught}finally{setBusy(false)}}
  async function inviteBatch(){if(busy||inviteEmails.length===0)return;setBusy(true);setError('');let invited=0;const failures:string[]=[];const failedEmails:string[]=[];try{for(const address of inviteEmails){const localPart=address.split('@')[0].replace(/[._+-]+/g,' ').trim();const name=localPart.replace(/\b\w/g,letter=>letter.toUpperCase())||'Registrar';try{const response=await fetch('/api/staff',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({fullName:name,email:address})});const result=await response.json().catch(()=>({}));if(!response.ok||result.emailSent===false)throw new Error(result.error||(result.emailSent===false?'Invite email was not sent':'Invite failed'));invited+=1}catch(caught){failures.push(`${address}: ${caught instanceof Error?caught.message:'Invite failed'}`);failedEmails.push(address)}}setInviteEmails(failedEmails);await refresh();const message=failures.length?`${invited} invited; ${failures.length} failed. ${failures.join(' · ')}`:`${invited} registrar${invited===1?'':'s'} invited.`;notify(message,failures.length?'danger':'success');if(failures.length)setError(message)}finally{setBusy(false)}}
  const registrars=rows.filter(row=>row.role!=='Owner');
  const personnelAvatars=rows.map(row=>({name:row.full_name,seed:row.id,status:row.is_active&&Boolean(row.last_login_at&&Date.now()-new Date(row.last_login_at).getTime()<12*60*60*1000)?'online' as const:'offline' as const}));
  return <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4"><header className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold text-slate-900">Authorized Personnel · Weekly OTPs</h3><p className="mt-1 text-xs leading-5 text-slate-500">Onboard registrars, send their initial code, rotate weekly codes, or suspend access.</p></div>{personnelAvatars.length>0&&<AvatarGroup avatars={personnelAvatars} total={rows.length} max={4} size={24} aria-label="Authorized staff"/>}</header>
    <form onSubmit={add} className="mt-3 grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"><label className="min-w-0 text-xs font-medium text-slate-700">Full Name<input required maxLength={160} value={fullName} onChange={event=>setFullName(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-[10px] border border-slate-300 px-3 text-sm outline-none focus:border-[var(--terminal-primary)] focus:ring-2 focus:ring-blue-100" placeholder="Full name"/></label><label className="min-w-0 text-xs font-medium text-slate-700">Staff Email<input required type="email" maxLength={254} value={email} onChange={event=>setEmail(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-[10px] border border-slate-300 px-3 text-sm outline-none focus:border-[var(--terminal-primary)] focus:ring-2 focus:ring-blue-100" placeholder="staff@example.com"/></label><button type="submit" disabled={busy} className="min-h-11 rounded-[10px] bg-[var(--terminal-primary)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50">{busy?'Working…':'Add & Send Weekly Code'}</button></form>
    <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"><TagInput value={inviteEmails} onChange={setInviteEmails} label="Batch invites · registrar emails" ariaLabel="Batch registrar email invites" placeholder="Type an email and press Enter" disabled={busy}/><button type="button" disabled={busy||inviteEmails.length===0} onClick={()=>void inviteBatch()} className="min-h-11 rounded-[10px] border border-slate-300 px-3 text-xs font-semibold text-slate-700 disabled:opacity-50">{busy?'Inviting…':`Invite ${inviteEmails.length||''} registrars`}</button></div>{inviteEmails.length>0&&<div className="mt-2 flex flex-wrap gap-2">{inviteEmails.map(address=><span key={address} className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1"><Avatar name={address} size="sm"/><span className="text-[10px] text-slate-600">{address}</span></span>)}</div>}
    {error&&<p role="alert" className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p>}
    <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">{rows.map(row=><article key={row.id} className="grid min-w-0 gap-2 py-3 md:grid-cols-[minmax(140px,1fr)_minmax(150px,1fr)_auto] md:items-center"><div className="flex min-w-0 items-center gap-2"><Avatar name={row.full_name} size="sm" status={row.is_active&&Boolean(row.last_login_at&&Date.now()-new Date(row.last_login_at).getTime()<12*60*60*1000)?'online':'offline'}/><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><strong className="max-w-full truncate text-sm text-slate-900">{row.full_name}</strong><Badge tone={row.role==='Owner'?'purple':'info'}>{row.role==='Owner'?'Owner · Master Code':'Registrar'}</Badge></div><p className="mt-1 break-all text-xs text-slate-500">{row.email}</p></div></div><div className="flex flex-wrap items-center gap-2 text-xs"><Badge tone={row.is_active?'success':'warning'} live={row.is_active&&Boolean(row.last_login_at&&Date.now()-new Date(row.last_login_at).getTime()<12*60*60*1000)}>{row.is_active?'Active':'Suspended'}</Badge><span className="text-slate-500">{row.role==='Owner'?'Master Code':row.otp_expires_at?`Code expires ${safeDateFormat(row.otp_expires_at)}`:'No Code Yet'}</span></div>{row.role!=='Owner'&&<div className="flex flex-wrap gap-1.5 md:justify-end"><button type="button" disabled={busy||!row.is_active} onClick={()=>void patch(row,'rotate-otp')} className="min-h-11 rounded-[10px] border border-slate-200 px-2.5 text-xs font-medium text-slate-700 disabled:opacity-40">Send New Weekly Code</button><button type="button" disabled={busy} onClick={()=>void patch(row,'toggle-active')} className="min-h-11 rounded-[10px] border border-slate-200 px-2.5 text-xs font-medium text-slate-700 disabled:opacity-40">{row.is_active?'Suspend':'Restore'}</button><ConfirmMorph label="Revoke registrar" confirmLabel="Revoke now" confirmMode="press" tone="danger" disabled={busy} onConfirm={async()=>{await remove(row)}}/></div>}</article>)}{busy&&rows.length===0&&<p className="py-3 text-xs text-slate-500">Loading authorized personnel…</p>}{registrars.length===0&&!busy&&<p className="py-3 text-sm text-slate-500">No registrars onboarded yet. Add a staff member above to send their first 7-day access code.</p>}</div>
  </section>;
}

export default function OperationsWorkspace({
  isRequestingBackup,
  backupStatus,
  onRequestBackup,
  isOwner,
}: {
  isRequestingBackup: boolean;
  backupStatus: string;
  onRequestBackup: () => void | Promise<void>;
  isOwner: boolean;
}) {
  const entryPoints = [
    ['Student Intake', '/api/catch'],
    ['Registrar Login', '15m lock + 5-try limit'],
    ['Finance Vault', 'Live .webp selfie'],
    ['Banner Studio', 'In-memory JPEG CID'],
  ];
  const [selectedDocumentId, setSelectedDocumentId] = useState<ComplianceDocument['id'] | null>(null);
  const [selectedDocument, setSelectedDocument] = useState<ComplianceDocument | null>(null);
  const [documentLoadError, setDocumentLoadError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [workspaceToast,setWorkspaceToast]=useState<{message:string;tone:'success'|'danger'}|null>(null);
  const notifyWorkspace=(message:string,tone:'success'|'danger'='success')=>setWorkspaceToast({message,tone});
  const [suitePanel,setSuitePanel]=useState<'analytics'|'apps'|'security'|'schedule'>('security');
  const [operationsRows,setOperationsRows]=useState<WorkspaceRow[]>([]);
  const [operationsApps,setOperationsApps]=useState<WorkspaceApp[]>([]);
  const [operationsBanners,setOperationsBanners]=useState<WorkspaceRow[]>([]);
  const [datasetLoading,setDatasetLoading]=useState<Record<string,boolean>>({submissions:true,apps:true,banners:true});
  const [datasetErrors,setDatasetErrors]=useState<Record<string,string>>({});
  const [datasetWarnings,setDatasetWarnings]=useState<Record<string,string>>({});
  const datasetControllersRef=useRef<Record<string,AbortController|undefined>>({});
  const datasetVersionsRef=useRef<Record<string,number>>({});
  const [analyticsWindow,setAnalyticsWindow]=useState<'7d'|'30d'|'90d'|'all'>('30d');
  const [customRange,setCustomRange]=useState<DateRangeValue|null>(null);
  const [activeMetric,setActiveMetric]=useState<string>();
  const [setupCompletedIds,setSetupCompletedIds]=useState<string[]>([]);
  const [setupGuideDismissed,setSetupGuideDismissed]=useState(false);
  const todayKey=manilaDateKey();
  const windowRanges:Record<'7d'|'30d'|'90d'|'all',DateRangeValue>={
    '7d':{start:shiftDateKey(todayKey,-6),end:todayKey},
    '30d':{start:shiftDateKey(todayKey,-29),end:todayKey},
    '90d':{start:shiftDateKey(todayKey,-89),end:todayKey},
    all:{start:null,end:null},
  };
  const selectedRange=customRange||windowRanges[analyticsWindow];
  const datePresets:DateRangePreset[]=[
    {id:'last-7-days',label:'7 days',value:windowRanges['7d']},
    {id:'last-30-days',label:'30 days',value:windowRanges['30d']},
    {id:'last-90-days',label:'90 days',value:windowRanges['90d']},
  ];
  const rangeRows=useMemo(()=>operationsRows.filter(row=>{
    const raw=typeof row.created_at==='string'?row.created_at:'';
    if(!raw)return false;
    const parsedDate=new Date(raw);
    if(Number.isNaN(parsedDate.getTime()))return false;
    const date=manilaDateKey(parsedDate);
    return (!selectedRange.start||date>=selectedRange.start)&&(!selectedRange.end||date<=selectedRange.end);
  }),[operationsRows,selectedRange.start,selectedRange.end]);
  const activeApps=operationsApps.filter(app=>app.is_active!==false);
  const confirmedRows=rangeRows.filter(row=>String(row.status||'').toLowerCase()==='confirmed');
  const pendingCallbackRows=rangeRows.filter(row=>['new','called'].includes(String(row.status||'').toLowerCase()));
  const validAnalyticsDates=rangeRows.flatMap(row=>{const raw=typeof row.created_at==='string'?row.created_at:'';const parsed=new Date(raw);return raw&&!Number.isNaN(parsed.getTime())?[manilaDateKey(parsed)]:[]});
  const rangeStart=selectedRange.start||validAnalyticsDates.sort()[0]||todayKey;
  const rangeEnd=selectedRange.end||validAnalyticsDates.sort().at(-1)||todayKey;
  const ordinal=(key:string)=>{const [year,month,day]=key.split('-').map(Number);return Math.floor(Date.UTC(year,month-1,day)/86_400_000)};
  const startOrdinal=ordinal(rangeStart);const span=Math.max(1,ordinal(rangeEnd)-startOrdinal+1);
  const bucketSeries=(source:WorkspaceRow[])=>{const buckets=Array.from({length:7},()=>0);for(const row of source){if(typeof row.created_at!=='string')continue;const parsed=new Date(row.created_at);if(Number.isNaN(parsed.getTime()))continue;const key=manilaDateKey(parsed);const index=Math.min(6,Math.max(0,Math.floor((ordinal(key)-startOrdinal)/span*7)));buckets[index]+=1}return buckets};
  const trend=bucketSeries(rangeRows);const confirmedTrend=bucketSeries(confirmedRows);const conversionTrend=trend.map((count,index)=>count?confirmedTrend[index]/count*100:0);
  const coreMetrics=[
    {id:'submissions',label:'Total Submissions',value:rangeRows.length,subtitle:'Received in selected period',sparkline:trend},
    {id:'conversion',label:'Confirmed Conversion',value:`${rangeRows.length?Math.round(confirmedRows.length/rangeRows.length*100):0}%`,subtitle:`${confirmedRows.length} confirmed · ${rangeRows.length} submissions`,deltaTone:'positive' as const,sparkline:conversionTrend},
    {id:'callbacks',label:'Pending Callbacks',value:pendingCallbackRows.length,subtitle:'New or called records awaiting follow-up',deltaTone:'warning' as const},
    {id:'apps',label:'Active Enrolled Apps',value:activeApps.length,subtitle:'Registered intake sources'},
  ];
  const guideGroups=[
    {id:'webhook',title:'Webhook onboarding',description:'Connect a verified intake source to the registrar receiver.',tasks:[{id:'webhook-app-id',title:'Confirm the app ID and registered source email'},{id:'webhook-url',title:'Point the intake form to the Terminal catch endpoint',description:'Use the approved /api/catch receiver from your app setup prompt.'},{id:'webhook-test',title:'Send a test submission and confirm it appears in Recent Submissions'}]},
    {id:'registrar',title:'Registrar readiness',description:'Prepare authorized staff and test the intake-to-follow-up workflow.',tasks:[{id:'registrar-access',title:'Invite the authorized registrar and verify access'},{id:'registrar-callback',title:'Review callback details and agree on a follow-up owner'},{id:'registrar-support',title:'Confirm the support escalation channel'}]},
  ];
  const intakeAgents=useMemo(()=>{
    const descriptors:Record<string,{name:string;category:string;description:string}>={
      csdaterm2027:{name:'CSDA Term 2027',category:'Student Intake',description:'Primary student enrollment and registrar intake pipeline.'},
      homeschoolads:{name:'Homeschool Ads',category:'Campaign Intake',description:'Lead intake for homeschool campaign landing pages.'},
      saturdaycreators:{name:'Saturday Creators',category:'Program Intake',description:'Weekend program registration and inquiry channel.'},
    };
    const normalize=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
    const seen=new Set<string>();
    const registered=operationsApps.map(app=>{
      const id=normalize(app.app_id);seen.add(id);const known=descriptors[id];
      return {id:app.id||app.app_id,name:known?.name||app.display_name||app.app_id,category:known?.category||'Registered Intake',description:known?.description||`Registered intake pipeline for ${app.display_name||app.app_id}.`,status:app.is_active===false?'paused' as const:'live' as const,metricLabel:'Submissions in range',metricValue:rangeRows.filter(row=>String(row.app_id)===app.app_id).length};
    });
    const missing=Object.entries(descriptors).filter(([id])=>!seen.has(id)).map(([id,item])=>({id,name:item.name,category:item.category,description:item.description,status:'paused' as const,metricLabel:'Submissions in range',metricValue:rangeRows.filter(row=>normalize(String(row.app_id||''))===id).length}));
    return [...registered,...missing,{id:'auto-emailer',name:'Auto-Emailer',category:'Registrar Workflow',description:'Email delivery and follow-up support for registrar operations.',status:activeApps.length?'online' as const:'paused' as const,metricLabel:'Active enrolled apps',metricValue:activeApps.length}];
  },[operationsApps,rangeRows,activeApps.length]);
  const scheduleItems=useMemo(()=>calendarEvents(operationsRows,operationsBanners),[operationsRows,operationsBanners]);
  async function refreshDataset(dataset:'submissions'|'apps'|'banners'){
    datasetControllersRef.current[dataset]?.abort();
    const controller=new AbortController();
    datasetControllersRef.current[dataset]=controller;
    const version=(datasetVersionsRef.current[dataset]||0)+1;
    datasetVersionsRef.current[dataset]=version;
    setDatasetLoading(current=>({...current,[dataset]:true}));
    setDatasetErrors(current=>({...current,[dataset]:''}));
    setDatasetWarnings(current=>({...current,[dataset]:''}));
    const endpoint=dataset==='apps'?'/api/registered-apps':'/api/data?table='+dataset;
    try{
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
      const response=await fetch(endpoint,{cache:'no-store',signal});
      if(!response.ok)throw new Error(`Request failed (${response.status}).`);
      const result=await response.json();
      let rows:WorkspaceRow[];
      if(dataset==='apps'){
        if(!result||!Array.isArray(result.apps))throw new Error('The app registry returned an unexpected response.');
        rows=result.apps as WorkspaceRow[];
      }else{
        if(!Array.isArray(result))throw new Error('The data service returned an unexpected response.');
        rows=result as WorkspaceRow[];
      }
      if(datasetVersionsRef.current[dataset]!==version)return;
      const warnings=rows.length>=1000?`The service returned ${rows.length.toLocaleString()} records; this endpoint does not expose pagination, so results may be incomplete.`:'';
      setDatasetWarnings(current=>({...current,[dataset]:warnings}));
      if(dataset==='submissions')setOperationsRows(rows);
      else if(dataset==='apps')setOperationsApps(rows as unknown as WorkspaceApp[]);
      else setOperationsBanners(rows);
    }catch(error){
      if(controller.signal.aborted||datasetVersionsRef.current[dataset]!==version)return;
      setDatasetErrors(current=>({...current,[dataset]:error instanceof DOMException&&error.name==='TimeoutError'?'Request timed out. Please retry.':error instanceof Error?error.message:'Unable to load data.'}));
    }finally{
      if(datasetVersionsRef.current[dataset]===version)setDatasetLoading(current=>({...current,[dataset]:false}));
    }
  }
  function refreshWorkspaceData(){void refreshDataset('submissions');void refreshDataset('apps');void refreshDataset('banners')}
  useEffect(()=>{
    refreshWorkspaceData();
    return()=>Object.values(datasetControllersRef.current).forEach(controller=>controller?.abort());
  },[]);
  function datasetNotice(keys:Array<'submissions'|'apps'|'banners'>){
    const entries=keys.flatMap(key=>[
      datasetLoading[key]?<div key={`${key}-loading`} role="status" className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500"><span>Loading {key==='apps'?'enrolled apps':key==='banners'?'announcements':'submissions'}…</span><button type="button" className="min-h-11 rounded-[10px] border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700" onClick={()=>void refreshDataset(key)}>Retry {key}</button></div>:null,
      datasetErrors[key]?<div key={`${key}-error`} role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"><span>{datasetErrors[key]}</span><button type="button" className="min-h-11 rounded-[10px] border border-rose-300 bg-white px-3 py-2 font-semibold" onClick={()=>void refreshDataset(key)}>Retry {key}</button></div>:null,
      datasetWarnings[key]?<p key={`${key}-warning`} role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{datasetWarnings[key]}</p>:null,
    ]);
    return entries.length?<div className="grid gap-2">{entries}</div>:null;
  }
  function readSetupState():{completedIds:string[];dismissed:boolean}{
    try{
      const saved=window.localStorage.getItem('terminal_setup_guide_done_v1');
      if(saved){const parsed=JSON.parse(saved) as unknown;if(Array.isArray(parsed))return {completedIds:parsed.filter((id):id is string=>typeof id==='string'),dismissed:false};if(parsed&&typeof parsed==='object'){const record=parsed as {completedIds?:unknown;dismissed?:unknown};return {completedIds:Array.isArray(record.completedIds)?record.completedIds.filter((id):id is string=>typeof id==='string'):[],dismissed:record.dismissed===true}}}
    }catch{}
    return {completedIds:[],dismissed:false};
  }
  function persistSetupState(state:{completedIds:string[];dismissed:boolean}){
    setSetupCompletedIds(state.completedIds);setSetupGuideDismissed(state.dismissed);
    try{window.localStorage.setItem('terminal_setup_guide_done_v1',JSON.stringify(state))}catch{}
  }
  useEffect(()=>{
    const state=readSetupState();setSetupCompletedIds(state.completedIds);setSetupGuideDismissed(state.dismissed);
    const onStorage=(event:StorageEvent)=>{if(event.key==='terminal_setup_guide_done_v1'){const next=readSetupState();setSetupCompletedIds(next.completedIds);setSetupGuideDismissed(next.dismissed)}};
    window.addEventListener('storage',onStorage);return()=>window.removeEventListener('storage',onStorage);
  },[]);
  function saveGuideTask(id:string,done:boolean){
    const state=readSetupState();const completed=new Set(state.completedIds);done?completed.add(id):completed.delete(id);persistSetupState({...state,completedIds:[...completed]});
  }
  function saveGuideDismissed(dismissed:boolean){const state=readSetupState();persistSetupState({...state,dismissed})}
  function downloadAnalyticsCsv(){
    const headers=['id','created_at','app_id','status'];
    const escape=(value:unknown)=>{const text=String(value??'');const safe=/^\s*[=+@-]/.test(text)?`'${text}`:text;return `"${safe.replaceAll('"','""')}"`};
    const csv=[headers.join(','),...rangeRows.map(row=>headers.map(key=>escape(row[key])).join(','))].join('\n');
    const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='terminal-analytics.csv';link.click();URL.revokeObjectURL(url);
  }
  const [checklistState, setChecklistState] = useState<Record<string, boolean>>({});
  const [checklistHydrated, setChecklistHydrated] = useState(false);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const activeDocumentIdRef = useRef<ComplianceDocument['id'] | null>(null);
  const documentRequestRef = useRef(0);
  const copyRequestRef = useRef(0);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem('terminal-compliance-lockdown-checklist');
      if (saved) setChecklistState(JSON.parse(saved) as Record<string, boolean>);
    } catch { /* Session storage is optional; the checklist remains usable in memory. */ }
    setChecklistHydrated(true);
  }, []);

  useEffect(() => {
    if (!checklistHydrated) return;
    try { window.sessionStorage.setItem('terminal-compliance-lockdown-checklist', JSON.stringify(checklistState)); }
    catch { /* Keep current-tab state even when storage is unavailable. */ }
  }, [checklistHydrated, checklistState]);

  useEffect(() => {
    if (!selectedDocumentId) return;
    const background = workspaceRef.current;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (background) {
      background.inert = true;
      background.setAttribute('aria-hidden', 'true');
    }
    const focusDialog = () => dialogRef.current?.focus();
    const focusableElements = () => Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') || []);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDocument();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = focusableElements();
      if (!focusable.length) { event.preventDefault(); focusDialog(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === dialogRef.current || document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === dialogRef.current || document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    const enablePrintMode = () => document.body.classList.add('compliance-print-mode');
    const disablePrintMode = () => document.body.classList.remove('compliance-print-mode');
    window.requestAnimationFrame(focusDialog);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('beforeprint', enablePrintMode);
    window.addEventListener('afterprint', disablePrintMode);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('beforeprint', enablePrintMode);
      window.removeEventListener('afterprint', disablePrintMode);
      disablePrintMode();
      if (background) {
        background.inert = false;
        background.removeAttribute('aria-hidden');
      }
      window.requestAnimationFrame(() => {
        if (lastTriggerRef.current?.isConnected) lastTriggerRef.current.focus();
        else if (previouslyFocused?.isConnected) previouslyFocused.focus();
      });
    };
  }, [selectedDocumentId]);

  async function openDocument(id: ComplianceDocument['id'], trigger: HTMLElement) {
    lastTriggerRef.current = trigger;
    activeDocumentIdRef.current = id;
    const requestId = ++documentRequestRef.current;
    copyRequestRef.current += 1;
    setCopyStatus('');
    setDocumentLoadError('');
    setSelectedDocument(null);
    setSelectedDocumentId(id);
    try {
      const loaded = await loadCsdaComplianceDocument(id);
      if (documentRequestRef.current !== requestId || activeDocumentIdRef.current !== id) return;
      if (!loaded) throw new Error('That compliance document could not be found.');
      setSelectedDocument(loaded);
    } catch {
      if (documentRequestRef.current === requestId && activeDocumentIdRef.current === id) setDocumentLoadError('The document could not be loaded. Confirm your registrar session is active, then close and reopen it.');
    }
  }

  function closeDocument() {
    documentRequestRef.current += 1;
    copyRequestRef.current += 1;
    activeDocumentIdRef.current = null;
    setSelectedDocumentId(null);
    setSelectedDocument(null);
    setCopyStatus('');
    setDocumentLoadError('');
  }

  async function copyDocument() {
    if (!selectedDocument) return;
    const documentId = selectedDocument.id;
    const requestId = ++copyRequestRef.current;
    try {
      await navigator.clipboard.writeText(complianceDocumentToText(selectedDocument, checklistState));
      if (copyRequestRef.current === requestId && activeDocumentIdRef.current === documentId) { setCopyStatus('Full document copied to clipboard.'); notifyWorkspace('Full document copied to clipboard.'); }
    } catch {
      if (copyRequestRef.current === requestId && activeDocumentIdRef.current === documentId) { setCopyStatus('Copy was blocked by the browser. Use a secure connection or select and copy the document text.'); notifyWorkspace('Copy was blocked by the browser.','danger'); }
    }
  }

  function toggleChecklistItem(key: string) {
    setChecklistState(current => ({ ...current, [key]: !current[key] }));
  }

  const documentModal = selectedDocumentId ? <div className="compliance-modal-backdrop fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-6" onMouseDown={event => { if (event.target === event.currentTarget) closeDocument(); }}>
    <section ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="compliance-document-title" className="compliance-modal-card my-auto flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl focus:outline-none">
      <header className="compliance-print-hide flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white p-4 sm:px-6">
        <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-widest text-blue-900">CSDA Governance Ledger · Document {selectedDocument?.number || '—'}</p><h2 id="compliance-document-title" className="mt-1 text-base font-bold leading-6 text-slate-900">{selectedDocument?.shortTitle || 'Loading compliance document…'}</h2></div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedDocument && <><button type="button" onClick={copyDocument} className="min-h-10 rounded-[10px] border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-700">Copy full text</button><button type="button" onClick={() => window.print()} className="min-h-10 rounded-[10px] bg-blue-800 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-700 focus:ring-offset-2">Print / Save PDF</button></>}
          <button type="button" onClick={closeDocument} aria-label="Close document" className="min-h-10 rounded-[10px] border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-700">Close <span aria-hidden="true">×</span></button>
        </div>
      </header>
      {copyStatus && <p role="status" className="compliance-print-hide border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-800 sm:px-6">{copyStatus}</p>}
      {documentLoadError ? <p role="alert" className="m-6 rounded-md border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">{documentLoadError}</p> : selectedDocument ? <div className="compliance-doc-scroll min-h-0 overflow-y-auto px-4 py-5 sm:px-8 sm:py-7">
        <article className="compliance-print-sheet mx-auto max-w-4xl text-slate-900">
          <header className="border-b-2 border-slate-900 pb-5">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-700">CORDILLERA SCHOOL OF DIGITAL ARTS · BAGUIO CITY, PHILIPPINES</p>
            <p className="mt-4 text-xs font-bold uppercase tracking-widest text-blue-900">DOCUMENT {selectedDocument.number} · {selectedDocument.classification}</p>
            <h1 className="mt-2 text-2xl font-bold leading-tight text-slate-950 sm:text-3xl">{selectedDocument.title}</h1>
            <p className="mt-3 text-sm font-semibold leading-6 text-slate-800">{selectedDocument.subtitle}</p>
            <p className="mt-2 text-sm leading-6 text-slate-700">{selectedDocument.authority}</p>
            <p className="mt-3 text-xs font-medium text-slate-700">{selectedDocument.version} · Updated {selectedDocument.updated}</p>
            <p className="mt-4 rounded-md bg-slate-100 p-3 text-sm leading-6 text-slate-800">{selectedDocument.summary}</p>
          </header>
          <div className="compliance-document-body mt-6 space-y-6">
            {selectedDocument.sections.map((section, index) => <ComplianceSectionView key={`${selectedDocument.id}-${index}`} document={selectedDocument} section={section} checklistState={checklistState} onToggleChecklistItem={toggleChecklistItem} />)}
          </div>
          <footer className="mt-8 border-t border-slate-300 pt-4 text-[11px] leading-5 text-slate-700">{COMPLIANCE_DOCUMENT_FOOTER}</footer>
        </article>
      </div> : <p role="status" className="p-8 text-sm text-slate-700">Loading the selected compliance document…</p>}
    </section>
  </div> : null;

  return <><div className="mb-4 min-w-0"><InteractiveUserGuide/></div>
    <nav role="tablist" aria-label="Operations workspace panels" onKeyDown={event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const tabs=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]'));const index=tabs.indexOf(document.activeElement as HTMLButtonElement);const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;const target=tabs[next];if(target){target.focus();const panel=target.dataset.panelId as 'analytics'|'apps'|'security'|'schedule';setSuitePanel(panel);if(panel==='analytics'||panel==='apps'||panel==='schedule')refreshWorkspaceData()}}} className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">{([{id:'analytics',label:'Analytics'},{id:'apps',label:'Enrolled Apps'},{id:'security',label:'Disclosures & Security'},{id:'schedule',label:'Schedule'}] as const).map(item=><button key={item.id} id={`workspace-tab-${item.id}`} type="button" role="tab" aria-selected={suitePanel===item.id} aria-controls="workspace-panel" data-panel-id={item.id} tabIndex={suitePanel===item.id?0:-1} onClick={()=>{setSuitePanel(item.id);if(item.id==='analytics'||item.id==='apps'||item.id==='schedule')refreshWorkspaceData()}} className={`min-h-11 rounded-[10px] border px-3 py-2 text-xs font-semibold ${suitePanel===item.id?'border-[#0F5C6E] bg-[#0F5C6E] text-white':'border-slate-300 bg-white text-slate-700 hover:border-[#0F5C6E]'}`}>{item.label}</button>)}</nav>
    {suitePanel==='analytics'&&<section id="workspace-panel" role="tabpanel" aria-labelledby="workspace-tab-analytics" className="space-y-4"><header className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-900">Registrar analytics</h2><p className="mt-1 text-sm text-slate-600">KPIs and export use the same filtered submission window.</p></div><button type="button" onClick={downloadAnalyticsCsv} className="min-h-11 rounded-[10px] border border-[#0F5C6E] bg-[#0F5C6E] px-4 py-2 text-sm font-semibold text-white">Export filtered CSV</button></header>{datasetNotice(['submissions','apps'])}<div className="flex flex-wrap items-center justify-between gap-3"><div role="group" aria-label="Analytics date range" className="flex flex-wrap gap-2">{(['7d','30d','90d','all'] as const).map(item=><button key={item} type="button" aria-pressed={!customRange&&analyticsWindow===item} onClick={()=>{setCustomRange(null);setAnalyticsWindow(item)}} className={`min-h-11 rounded-[10px] border px-3 py-2 text-xs font-semibold ${!customRange&&analyticsWindow===item?'border-[#0F5C6E] bg-[#0F5C6E] text-white':'border-slate-300 bg-white text-slate-700'}`}>{item==='all'?'All':item.toUpperCase()}</button>)}</div><DateRangePicker value={selectedRange} presets={datePresets} align="right" onChange={next=>{if(!next.start||!next.end){setCustomRange(null);setAnalyticsWindow('all')}else setCustomRange(next)}}/></div><KpiBoard items={coreMetrics} activeId={activeMetric} onSelect={setActiveMetric}/><section className="rounded-2xl border border-slate-200 bg-white p-4"><h3 className="text-sm font-semibold text-slate-900">Submission status in selected range</h3><div className="mt-3 grid gap-3 sm:grid-cols-2">{['New','Called','Confirmed','Archived'].map(status=>{const count=rangeRows.filter(row=>String(row.status||'New').toLowerCase()===status.toLowerCase()).length;const width=rangeRows.length?count/rangeRows.length*100:0;return <div key={status} className="min-w-0"><div className="mb-1 flex justify-between gap-2 text-xs"><span className="text-slate-600">{status}</span><strong className="tabular-nums text-slate-900">{count}</strong></div><div role="img" aria-label={`${status}: ${count} submissions`} className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#0F5C6E]" style={{width:`${width}%`}}/></div></div>})}</div></section><p className="text-xs text-slate-500" aria-live="polite">{rangeRows.length} submissions in the selected range · {confirmedRows.length} confirmed · {activeApps.length} active apps.</p></section>}
    {suitePanel==='apps'&&<section id="workspace-panel" role="tabpanel" aria-labelledby="workspace-tab-apps" className="space-y-4"><header><h2 className="text-lg font-semibold text-slate-900">Enrolled apps &amp; intake agents</h2><p className="mt-1 text-sm text-slate-600">Current intake pathways and the checklist for webhook and registrar readiness.</p></header><AgentGallery items={intakeAgents}/>{!setupGuideDismissed?<SetupGuide title="Webhook & registrar onboarding" description="Complete the setup steps for a dependable intake and follow-up workflow." groups={guideGroups} completedIds={setupCompletedIds} onToggleTask={saveGuideTask} onDismiss={()=>saveGuideDismissed(true)}/>:<button type="button" className="min-h-11 rounded-[10px] border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700" onClick={()=>saveGuideDismissed(false)}>Show setup guide</button>}</section>}
    {suitePanel==='schedule'&&<section id="workspace-panel" role="tabpanel" aria-labelledby="workspace-tab-schedule" className="space-y-3"><header><h2 className="text-lg font-semibold text-slate-900">Registrar schedule</h2><p className="mt-1 text-sm text-slate-600">Callbacks are shown when a submission contains a callback date; active announcement expirations are included.</p></header>{datasetNotice(['submissions','banners'])}<details className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-slate-800"><span>Open callbacks &amp; announcement expirations</span><span className="rounded-md bg-slate-100 px-2 py-1 text-xs tabular-nums">{scheduleItems.length} events</span></summary><div className="border-t border-slate-200"><Calendar events={scheduleItems} view="week" days={7} startHour={8} endHour={18} onEventClick={event=>notifyWorkspace(`${event.title} · ${event.start}`)}/></div></details></section>}
    {suitePanel==='security'&&<div id="workspace-panel" role="tabpanel" aria-labelledby="workspace-tab-security" ref={workspaceRef} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
      <header className="border-b border-slate-100 pb-3">
        <h2 className="text-sm font-semibold text-slate-900">Philippine DPA (RA 10173) Disclosures</h2>
        <p className="mt-1 text-xs text-slate-600">Official compliance records for Cordillera School of Digital Arts, Inc.</p>
      </header>
      <div className="divide-y divide-slate-100">
        {COMPLIANCE_DOCUMENT_CATALOG.map(item => <div key={item.id} className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2 py-2.5">
          <span className="text-[10px] font-semibold tabular-nums text-slate-400">{item.number}</span>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="truncate text-xs font-medium text-slate-800">{item.title}</span>
            <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[9px] font-medium text-slate-600">{item.authority}</span>
          </div>
          <button type="button" onClick={event => void openDocument(item.id, event.currentTarget)} className="rounded-[10px] bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-700 focus:ring-offset-2">Open</button>
        </div>)}
      </div>
      <p className="mt-2 text-[10px] leading-4 text-slate-500">Authorized access · Full-document copy and print / Save as PDF</p>
    </section>

    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">Backup &amp; Security Architecture</h2>
      {isOwner && <AuthorizedPersonnelManager notify={notifyWorkspace}/>}
      <ActionButton label={isRequestingBackup?'Sending backup link…':'Request verified backup link'} pendingLabel="Sending link…" successLabel="Backup requested" disabled={isRequestingBackup} onAction={async()=>{await onRequestBackup();notifyWorkspace('Verified backup link sent.');}} onActionError={error=>notifyWorkspace(error instanceof Error?error.message:'Backup request failed.','danger')} className="operations-action mt-3" style={{backgroundColor:'var(--terminal-primary, var(--brand-primary))',borderColor:'var(--terminal-primary, var(--brand-primary))'}}/>
      <div className="mt-3 flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="min-w-0"><h3 className="text-xs font-semibold text-slate-800">Full Data &amp; Media Backup (.zip)</h3><p className="mt-1 text-[10px] leading-4 text-slate-600">Send 15-min verified archive to registered admin email</p></div>

      </div>
      {backupStatus && <p role="status" className="border-b border-slate-100 py-2 text-[10px] text-slate-700">{backupStatus}</p>}
      <div className="divide-y divide-slate-100">
        {entryPoints.map(([name,endpoint]) => <div key={name} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2"><strong className="text-xs font-medium text-slate-800">{name}</strong><span className="truncate text-[10px] text-slate-500">{endpoint}</span></div>
          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">Active</span>
        </div>)}
      </div>
      <p className="mt-2 border-t border-slate-100 pt-2 text-[10px] text-slate-500">CPT Operational Modules: Reserved for upcoming CPT tools</p>
    </section>

    <div className="min-w-0 lg:col-span-2"><ContactSection title="Registrar Desk & Technical Support" description="Send a technical issue to the Terminal feed. Include the affected app and what you were doing when the issue occurred." topics={["App Onboarding", "Email Delivery", "Registrar Access", "Bug Report"]} onSubmit={async values=>{try{await submitSupportRequest(values);notifyWorkspace('Support request sent.');void refreshDataset('submissions')}catch(error){notifyWorkspace(error instanceof Error?error.message:'Support request failed.','danger');throw error}}}/></div>

    {documentModal && createPortal(documentModal, document.body)}
    <div className="fixed bottom-5 right-5 z-[200] print:hidden"><Toast open={Boolean(workspaceToast)} title={workspaceToast?.message||''} tone={workspaceToast?.tone||'success'} onOpenChange={open=>{if(!open)setWorkspaceToast(null)}}/></div>

    <style jsx global>{`
      .operations-action .action-button { background: var(--terminal-primary, var(--brand-primary)); border-color: var(--terminal-primary, var(--brand-primary)); }
      .operations-action .action-button:hover:not(:disabled) { background: var(--terminal-primary, var(--brand-primary)); border-color: var(--terminal-primary, var(--brand-primary)); opacity: .9; }
      @media print {
        @page { size: A4 portrait; margin: 14mm; }
        body.compliance-print-mode, body.compliance-print-mode html { width: 100% !important; min-height: 0 !important; background: #fff !important; }
        body.compliance-print-mode * { visibility: hidden !important; }
        body.compliance-print-mode .compliance-modal-backdrop,
        body.compliance-print-mode .compliance-modal-backdrop * { visibility: visible !important; }
        body.compliance-print-mode .compliance-modal-backdrop { position: static !important; display: block !important; width: 100% !important; height: auto !important; min-height: 0 !important; padding: 0 !important; overflow: visible !important; background: #fff !important; }
        body.compliance-print-mode .compliance-modal-card { display: block !important; width: 100% !important; max-width: none !important; max-height: none !important; margin: 0 !important; overflow: visible !important; border: 0 !important; border-radius: 16px !important; box-shadow: none !important; }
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
  </div>}
  </>;
}
