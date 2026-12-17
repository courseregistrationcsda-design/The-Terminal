'use client';

import { useCallback, useEffect, useState } from 'react';
type Audience = { id: string; name: string; description?: string | null; contact_count: number; created_at: string };
type Contact = { name: string; email: string };
type Campaign = { id: string; title: string; subject: string; sent_count: number; total_recipients: number; daily_target: number; daily_percent: number; status: string; queued_count?: number; last_batch_date?: string | null };
function parseCsv(input: string) {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (char === '"' && quoted && input[i + 1] === '"') { cell += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) { if (char === '\r' && input[i + 1] === '\n') i += 1; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const nonempty = rows.filter((line) => line.some((value) => value.trim()));
  if (!nonempty.length) return { contacts: [] as Contact[], skipped: 0 };
  const header = nonempty[0].map((value) => value.trim().toLowerCase());
  const emailIndex = header.indexOf('email'); const nameIndex = header.indexOf('name');
  if (emailIndex < 0) return { contacts: [] as Contact[], skipped: Math.max(0, nonempty.length - 1) };
  const emails = new Set<string>(); const contacts: Contact[] = []; let skipped = 0;
  for (const line of nonempty.slice(1)) {
    const email = String(line[emailIndex] || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || emails.has(email)) { skipped += 1; continue; }
    emails.add(email); contacts.push({ name: String(nameIndex >= 0 ? line[nameIndex] || '' : '').trim() || 'Friend', email });
  }
  return { contacts, skipped };
}

export default function BannerEmailStudio({ activeTab, onTabChange }: { activeTab: 'email' | 'lists'; onTabChange: (tab: 'email' | 'lists') => void }) {
  const [audiences, setAudiences] = useState<Audience[]>([]);
  const [audienceName, setAudienceName] = useState('');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState('');
  const [message, setMessage] = useState('');
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [title, setTitle] = useState(''); const [sender, setSender] = useState('courseregistration.csda@gmail.com');
  const [subject, setSubject] = useState(''); const [headline, setHeadline] = useState(''); const [bodyText, setBodyText] = useState('');
  const [destination, setDestination] = useState(''); const [cta, setCta] = useState('Learn More'); const [imageUrl, setImageUrl] = useState(''); const [imageSize, setImageSize] = useState(0);
  const [selectedAudienceIds, setSelectedAudienceIds] = useState<string[]>([]); const [dedupedCount, setDedupedCount] = useState(0); const [campaignBusy, setCampaignBusy] = useState(false);
  const load = useCallback(async () => {
    try { const [response, campaignResponse] = await Promise.all([fetch('/api/banner-audiences'), fetch('/api/banner-campaigns')]); const result = await response.json(); const campaignResult = await campaignResponse.json(); if (response.ok) setAudiences(result.audiences || []); if (campaignResponse.ok) setCampaigns(campaignResult.campaigns || []); } catch { /* keep current view */ }
  }, []);
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 20000); return () => window.clearInterval(timer); }, [load]);
  useEffect(() => { if (activeTab === 'email') void load(); }, [activeTab, load]);
  useEffect(() => { let cancelled = false; if (!selectedAudienceIds.length) { setDedupedCount(0); return; } fetch(`/api/banner-campaigns?audience_ids=${encodeURIComponent(selectedAudienceIds.join(','))}`).then((response) => response.json()).then((result) => { if (!cancelled) setDedupedCount(Number(result.eligibleCount || 0)); }).catch(() => { if (!cancelled) setDedupedCount(0); }); return () => { cancelled = true; }; }, [selectedAudienceIds]);
  async function readFile(file?: File) {
    if (!file) return;
    setFileName(file.name); setMessage('');
    const parsed = parseCsv(await file.text()); setContacts(parsed.contacts); setSkipped(parsed.skipped);
    const firstLine = (await file.slice(0, 2048).text()).split(/\r?\n/, 1)[0].toLowerCase();
    if (!firstLine.split(',').map((value) => value.trim().replace(/^"|"$/g, '')).includes('email')) setMessage('CSV needs an email column in its header.');
  }
  async function save() {
    if (!audienceName.trim() || !contacts.length || busy) return;
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/banner-audiences', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: audienceName, contacts }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save audience.');
      setMessage(`Saved ${result.importedCount} contacts${result.skippedDuplicates ? `; skipped ${result.skippedDuplicates} duplicates or invalid rows` : ''}.`);
      setAudienceName(''); setContacts([]); setSkipped(0); setFileName(''); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save audience.'); }
    finally { setBusy(false); }
  }
  async function deleteAudience(id: string) {
    const response = await fetch(`/api/banner-audiences?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (response.ok) { setConfirmId(''); await load(); } else setMessage('Could not delete audience list.');
  }
  const eligibleCount = dedupedCount;
  const targetCount = eligibleCount > 450 ? Math.min(450, Math.ceil(eligibleCount * 0.7)) : eligibleCount;
  const isFormComplete = Boolean(title.trim() && subject.trim() && headline.trim() && bodyText.trim() && /^https?:\/\//i.test(destination.trim()) && selectedAudienceIds.length > 0 && eligibleCount > 0);
  async function launch() {
    if (campaignBusy || !isFormComplete) return;
    if (!window.confirm(`Publish “${title}” to ${eligibleCount} eligible contacts? It will begin sending immediately.`)) return;
    setCampaignBusy(true); setMessage('');
    try {
      const response = await fetch('/api/banner-campaigns', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, sender_email: sender, subject, headline, body_text: bodyText, destination_url: destination, cta_label: cta, image_url: imageUrl || null, audience_ids: selectedAudienceIds }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Campaign request failed.');
      setMessage('Campaign launched and queued.'); await load(); onTabChange('lists');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Campaign request failed.'); }
    finally { setCampaignBusy(false); }
  }
  async function uploadImage(file?: File) {
    if (!file) return; setMessage('');
    const form = new FormData(); form.append('file', file);
    try { const response = await fetch('/api/banner-upload', { method: 'POST', body: form }); const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Image upload failed.'); setImageUrl(result.url); setImageSize(Number(result.sizeBytes || file.size)); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Image upload failed.'); }
  }
  return <section className="space-y-5">
    <div className={`hidden gap-5 md:grid-cols-1 xl:grid-cols-[minmax(340px,0.9fr)_minmax(380px,1.1fr)] ${activeTab==='email'?'md:grid':''}`}>
      <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5"><h3 className="text-base font-semibold">Lightweight Email Ad Designer</h3><div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium">Campaign title<input value={title} onChange={(e)=>setTitle(e.target.value)} placeholder="2027 Term Early Bird Promo" className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium">Sender Gmail<select value={sender} onChange={(e)=>setSender(e.target.value)} className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"><option>courseregistration.csda@gmail.com</option><option>horizonenrollments.csda@gmail.com</option></select></label>
        <label className="text-xs font-medium sm:col-span-2">Email subject<input value={subject} onChange={(e)=>setSubject(e.target.value)} className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium sm:col-span-2">Headline<input value={headline} onChange={(e)=>setHeadline(e.target.value)} className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium sm:col-span-2">Short body copy<textarea rows={4} value={bodyText} onChange={(e)=>setBodyText(e.target.value)} placeholder="Hi {name}, ..." className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium">Ad graphic (PNG/JPG/WebP)<input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={(e)=>void uploadImage(e.target.files?.[0])} className="mt-1 block w-full text-xs"/></label>
        <div className="flex items-center gap-2">{imageUrl&&<img src={imageUrl} alt="Uploaded ad graphic preview" className="h-14 w-20 rounded border object-cover"/>}{imageUrl&&<span className="text-xs text-slate-500">{Math.round(imageSize/1024)} KB · WebP optimized</span>}</div>
        <label className="text-xs font-medium sm:col-span-2">Live destination URL<input type="url" value={destination} onChange={(e)=>setDestination(e.target.value)} placeholder="https://…" className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium">CTA button text<input value={cta} onChange={(e)=>setCta(e.target.value)} className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>

      </div>
      <fieldset className="mt-4"><legend className="text-xs font-semibold">Target CSV Audiences</legend><div className="mt-2 max-h-36 space-y-2 overflow-auto">{audiences.map((audience)=><label key={audience.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedAudienceIds.includes(audience.id)} onChange={(e)=>setSelectedAudienceIds((ids)=>e.target.checked?[...ids,audience.id]:ids.filter((id)=>id!==audience.id))}/><span className="truncate">{audience.name}</span><span className="ml-auto text-xs text-slate-500">{audience.contact_count}</span></label>)}{!audiences.length&&<p className="text-xs text-slate-500">Save a CSV audience first.</p>}</div></fieldset><button type="button" onClick={()=>onTabChange('lists')} className="mt-2 text-xs text-blue-700 hover:underline">Manage / Upload CSVs →</button>
      <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm"><strong>Auto-Schedule · 70%/day</strong><p className="mt-1 text-xs text-slate-700">{eligibleCount} contacts ➔ sends {targetCount} on Day 1{eligibleCount>targetCount?`, remaining ${eligibleCount-targetCount} automatically on Day 2+`:' in 1 sweep today'} (max 450/day)</p></div>
      <div className="mt-4 flex flex-wrap gap-2"><button type="button" disabled={!isFormComplete||campaignBusy} onClick={()=>void launch()} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">Publish &amp; Launch Campaign</button></div>{!isFormComplete&&!campaignBusy&&<p className="mt-2 text-xs text-slate-500">Complete all fields and select at least 1 CSV list to enable publishing.</p>}
      </div>
      <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5"><h3 className="font-semibold">Live Inbox Preview</h3><article className="mt-3 rounded-lg border bg-slate-50 p-4 text-sm"><p>Hi Maria,</p>{imageUrl&&<><a href={destination||'#'} aria-label={`Campaign image links to ${destination||'destination URL'}`}><img src={imageUrl} alt={headline||'Campaign ad preview'} className="my-3 w-full rounded-lg object-cover border border-slate-200"/></a>{destination&&<p className="text-[11px] text-blue-700">Image links to {destination}</p>}</>}<h2 className="my-3 text-xl font-bold">{headline||'Your campaign headline'}</h2><p className="whitespace-pre-wrap">{bodyText.replace(/\{name\}/gi,'Maria')||'Your short body copy appears here.'}</p><a href={destination||'#'} className="mt-4 inline-block rounded bg-blue-900 px-4 py-2 font-semibold text-white">{cta||'Learn More'}</a><p className="mt-5 text-xs text-slate-500">CSDA announcements · Unsubscribe</p></article>
      </div>
      {message&&<p role="status" className="xl:col-span-2 text-sm text-slate-700">{message}</p>}
    </div>
    <div className={`${activeTab==='lists'?'hidden md:block':'hidden'} rounded-xl border border-slate-200 bg-white p-5`}><h3 className="text-base font-semibold text-slate-900">Step 1: CSV Audience Lists</h3><p className="mt-1 text-sm text-slate-600">Import isolated email audiences for The Banner campaigns.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><input aria-label="Audience name" value={audienceName} onChange={(event) => setAudienceName(event.target.value)} placeholder="Audience name (e.g., 2026 Workshop Leads)" className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"/><label className="flex min-w-0 cursor-pointer items-center rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600"><span className="truncate">{fileName || 'Choose or drop a CSV file'}</span><input type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => void readFile(event.target.files?.[0])} /></label><button type="button" disabled={!audienceName.trim() || !contacts.length || busy} onClick={() => void save()} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Save Audience List'}</button></div>
      {contacts.length > 0 && <><div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-600"><span>{contacts.length} valid rows</span><span>{skipped} duplicate/invalid rows skipped</span></div><div className="mt-3 overflow-x-auto rounded-lg border"><table className="w-full min-w-[420px] text-left text-sm"><thead className="bg-slate-50"><tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Email</th></tr></thead><tbody>{contacts.slice(0, 5).map((contact, index) => <tr key={`${contact.email}-${index}`} className="border-t"><td className="px-3 py-2">{contact.name}</td><td className="px-3 py-2">{contact.email}</td></tr>)}</tbody></table></div></>}
      {message && <p role="status" className="mt-3 text-sm text-slate-700">{message}</p>}
    </div>
    <div className={`${activeTab==='lists'?'md:block':'hidden'} hidden rounded-xl border border-slate-200 bg-white p-5`}><h3 className="font-semibold">Published &amp; Active Campaigns</h3><div className="mt-3 grid gap-3 lg:grid-cols-2">{campaigns.map((campaign)=>{const percent=campaign.total_recipients?Math.round(campaign.sent_count/campaign.total_recipients*100):0;const day=Math.max(1,Math.ceil(campaign.total_recipients/Math.max(1,campaign.daily_target)));return <article key={campaign.id} className="rounded-lg border p-3"><div className="flex items-center justify-between gap-2"><strong className="truncate text-sm">{campaign.title}</strong><span className={`rounded-full px-2 py-1 text-[10px] ${campaign.status==='completed'?'bg-emerald-100 text-emerald-800':'bg-amber-100 text-amber-900'}`}>{campaign.status==='completed'?'Completed':`Day ${Math.max(1,Math.ceil(campaign.sent_count/Math.max(1,campaign.daily_target)))} of ${day} · ${campaign.status}`}</span></div><div className="mt-2 h-2 overflow-hidden rounded bg-slate-100"><div className="h-full bg-blue-700" style={{width:`${percent}%`}}/></div><div className="mt-1 flex justify-between text-xs text-slate-500"><span>{campaign.sent_count}/{campaign.total_recipients} sent · {campaign.queued_count||0} queued</span><span>{percent}%</span></div>{(campaign.status==='sending'||campaign.status==='paused')&&<button type="button" onClick={async()=>{const response=await fetch('/api/banner-campaigns',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id:campaign.id,status:campaign.status==='sending'?'paused':'sending'})});if(response.ok)await load()}} className="mt-2 rounded border px-2 py-1 text-xs">{campaign.status==='sending'?'Pause':'Resume'}</button>}</article>})}{!campaigns.length&&<p className="text-xs text-slate-500">No campaigns yet.</p>}</div></div>
    <div className="md:hidden rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">Email Blast Studio is locked on mobile phones. Open The Terminal on a Tablet or Desktop to upload CSV lists or launch campaigns.</div>
    <div className={`${activeTab==='lists'?'grid':'hidden'} gap-3 md:grid-cols-2 xl:grid-cols-3`}>{audiences.map((audience) => <article key={audience.id} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h4 className="truncate font-semibold text-slate-900">{audience.name}</h4><p className="mt-1 text-xs text-slate-500">{audience.contact_count} contacts · {new Date(audience.created_at).toLocaleDateString()}</p></div>{confirmId === audience.id ? <span className="flex shrink-0 gap-1"><button type="button" onClick={() => void deleteAudience(audience.id)} className="rounded-md bg-rose-700 px-2 py-1 text-xs text-white">Confirm</button><button type="button" onClick={() => setConfirmId('')} className="rounded-md border px-2 py-1 text-xs">Cancel</button></span> : <button type="button" onClick={() => setConfirmId(audience.id)} className="hidden shrink-0 rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 md:inline-flex">Delete List</button>}</div></article>)}</div>
  </section>;
}
