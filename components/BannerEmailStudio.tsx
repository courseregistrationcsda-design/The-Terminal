'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
type Audience = { id: string; name: string; description?: string | null; contact_count: number; created_at: string; sample_contacts?: Contact[] };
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

export default function BannerEmailStudio({ activeTab, onTabChange, onCampaignLaunched }: { activeTab: 'email' | 'lists'; onTabChange: (tab: 'email' | 'lists') => void; onCampaignLaunched: (campaign: Campaign) => void }) {
  const [audiences, setAudiences] = useState<Audience[]>([]);
  const [audienceName, setAudienceName] = useState('');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState('');
  const [message, setMessage] = useState('');
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [title, setTitle] = useState(''); const [sender, setSender] = useState('courseregistration.csda@gmail.com'); const [senderName, setSenderName] = useState('Cordillera School of Digital Arts');
  const [subject, setSubject] = useState(''); const [headline, setHeadline] = useState(''); const [bodyText, setBodyText] = useState('');
  const [destination, setDestination] = useState(''); const [cta, setCta] = useState('Learn More'); const [previewImageUrl, setPreviewImageUrl] = useState(''); const [uploadedImageUrl, setUploadedImageUrl] = useState(''); const [compressionBadge, setCompressionBadge] = useState(''); const [isUploadingImage, setIsUploadingImage] = useState(false); const imageUrl = uploadedImageUrl || previewImageUrl;
  const [selectedAudienceIds, setSelectedAudienceIds] = useState<string[]>([]); const [missingFields, setMissingFields] = useState<string[]>([]); const [optionalWarning, setOptionalWarning] = useState(false); const [dedupedCount, setDedupedCount] = useState(0); const [previewRecipientIndex, setPreviewRecipientIndex] = useState(0); const [campaignBusy, setCampaignBusy] = useState(false);
  useEffect(() => () => { if (previewImageUrl.startsWith('blob:')) URL.revokeObjectURL(previewImageUrl); }, [previewImageUrl]);
  const load = useCallback(async () => {
    try { const [response, campaignResponse] = await Promise.all([fetch('/api/banner-audiences'), fetch('/api/banner-campaigns')]); const result = await response.json(); const campaignResult = await campaignResponse.json(); if (response.ok) setAudiences(result.audiences || []); if (campaignResponse.ok) { const nextCampaigns = campaignResult.campaigns || []; setCampaigns(nextCampaigns); return nextCampaigns.some((campaign: Campaign) => campaign.status === 'sending'); } } catch { /* keep current view */ }
    return false;
  }, []);
  const hasActiveCampaign = campaigns.some((campaign) => campaign.status === 'sending');
  useEffect(() => { let timer: number | undefined; let cancelled = false; const poll = async () => { await load(); if (!cancelled) timer = window.setTimeout(poll, hasActiveCampaign ? 3000 : 25000); }; void poll(); return () => { cancelled = true; if (timer) window.clearTimeout(timer); }; }, [load, hasActiveCampaign]);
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
    const audience = audiences.find((item) => item.id === id);
    if (!window.confirm(`Delete CSV list '${audience?.name || 'this list'}' and its ${audience?.contact_count || 0} contacts?`)) return;
    const response = await fetch(`/api/banner-audiences?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (response.ok) { setConfirmId(''); setSelectedAudienceIds((ids) => ids.filter((selectedId) => selectedId !== id)); await load(); } else setMessage('Could not delete audience list.');
  }
  const eligibleCount = dedupedCount;
  const targetCount = eligibleCount > 450 ? Math.min(450, Math.ceil(eligibleCount * 0.7)) : eligibleCount;
  const previewRecipients = useMemo(() => { const seen = new Set<string>(); return audiences.filter((audience) => selectedAudienceIds.includes(audience.id)).flatMap((audience) => audience.sample_contacts || []).filter((contact) => { const key = contact.email.trim().toLowerCase(); if (!key || seen.has(key)) return false; seen.add(key); return true; }); }, [audiences, selectedAudienceIds]);
  const activePreviewRecipient = previewRecipients.length ? previewRecipients[previewRecipientIndex % previewRecipients.length] : { name: 'Friend', email: '' };
  const requiredMissing = [!subject.trim() && 'Email Subject', !/^https?:\/\//i.test(destination.trim()) && 'valid Destination URL', (!selectedAudienceIds.length || eligibleCount < 1) && 'at least 1 CSV list with active recipients'].filter(Boolean) as string[];
  const isFormComplete = requiredMissing.length === 0 && !isUploadingImage && (!previewImageUrl || Boolean(uploadedImageUrl));
  async function launch(confirmOptional = false) {
    if (campaignBusy || isUploadingImage) return;
    setMissingFields(requiredMissing);
    if (requiredMissing.length) { setMessage(`Cannot launch yet: please add ${requiredMissing.join(', ')}.`); return; }
    if (!confirmOptional && (!headline.trim() || !bodyText.trim() || !imageUrl)) { setOptionalWarning(true); return; }
    setOptionalWarning(false);
    if (!window.confirm(`Publish “${title.trim() || subject.trim().slice(0, 60)}” to ${eligibleCount} eligible contacts? It will begin sending immediately.`)) return;
    setCampaignBusy(true); setMessage('');
    try {
      const response = await fetch('/api/banner-campaigns', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, sender_email: sender, sender_name: senderName, subject, headline, body_text: bodyText, destination_url: destination, cta_label: cta, image_url: imageUrl || null, audience_ids: selectedAudienceIds }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Campaign request failed.');
      setMessage('Campaign launched and queued.'); onCampaignLaunched(result.campaign as Campaign); await load(); onTabChange('lists');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Campaign request failed.'); }
    finally { setCampaignBusy(false); }
  }
  async function compressImageToWebp(file: File, maxWidth = 600, quality = 0.86): Promise<File> {
    const validMime = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
    const validExtension = /\.(png|jpe?g|webp)$/i.test(file.name);
    if (!validMime || !validExtension) throw new Error('Choose a PNG, JPG, JPEG, or WebP image.');
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxWidth / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) { bitmap.close(); throw new Error('This browser could not prepare the image.'); }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const webpBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
    if (!webpBlob || webpBlob.type !== 'image/webp') throw new Error('This browser cannot create verified WebP images. Please use a browser with WebP support.');
    const header = new Uint8Array(await webpBlob.slice(0, 12).arrayBuffer());
    if (header.length < 12 || String.fromCharCode(...header.slice(0, 4)) !== 'RIFF' || String.fromCharCode(...header.slice(8, 12)) !== 'WEBP') throw new Error('The browser returned an invalid WebP image.');
    const baseName = file.name.replace(/\.[^.]+$/, '').trim() || 'banner-ad';
    return new File([webpBlob], `${baseName}.webp`, { type: 'image/webp' });
  }
  async function uploadImage(file?: File) {
    if (!file) return;
    setMessage(''); setIsUploadingImage(true); setUploadedImageUrl(''); setCompressionBadge('');
    try {
      const webpFile = await compressImageToWebp(file);
      const localPreviewUrl = URL.createObjectURL(webpFile);
      setPreviewImageUrl((previous) => { if (previous.startsWith('blob:')) URL.revokeObjectURL(previous); return localPreviewUrl; });
      setCompressionBadge(`WebP Verified: ${(file.size / 1024).toFixed(1)} KB → ${(webpFile.size / 1024).toFixed(1)} KB (.webp)`);
      const form = new FormData(); form.append('file', webpFile);
      const response = await fetch('/api/banner-upload', { method: 'POST', body: form });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Image upload failed.');
      setUploadedImageUrl(result.url);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Image upload failed.'); }
    finally { setIsUploadingImage(false); }
  }
  return <section className="space-y-5">
    <div className={`hidden gap-5 md:grid-cols-1 xl:grid-cols-[minmax(340px,0.9fr)_minmax(380px,1.1fr)] ${activeTab==='email'?'md:grid':''}`}>
      <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5"><h3 className="text-base font-semibold">Lightweight Email Ad Designer</h3><div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium">Campaign title<input value={title} onChange={(e)=>setTitle(e.target.value)} placeholder="2027 Term Early Bird Promo" className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium">Sender Gmail<select value={sender} onChange={(e)=>setSender(e.target.value)} className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"><option>courseregistration.csda@gmail.com</option><option>horizonenrollments.csda@gmail.com</option></select></label>
        <label className="text-xs font-medium">Sender Display Name<input value={senderName} onChange={(e)=>setSenderName(e.target.value)} placeholder="e.g., Your CSDA 2027 is here" className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium sm:col-span-2">Email subject<input value={subject} onChange={(e)=>{setSubject(e.target.value);setMissingFields((fields)=>fields.filter((field)=>field!=='Email Subject'))}} className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm ${missingFields.includes('Email Subject')?'border-rose-500 ring-1 ring-rose-300':''}`}/></label>
        <label className="text-xs font-medium sm:col-span-2">Headline<input value={headline} onChange={(e)=>setHeadline(e.target.value)} className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium sm:col-span-2">Short body copy<textarea rows={4} value={bodyText} onChange={(e)=>setBodyText(e.target.value)} placeholder="Hi {name}, ..." className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium">Ad graphic (PNG/JPG/WebP)<input type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={(e)=>void uploadImage(e.target.files?.[0])} className="mt-1 block w-full text-xs"/></label>
        <div className="flex items-center gap-2">{imageUrl&&<img src={imageUrl} alt="Uploaded ad graphic preview" className="h-14 w-20 rounded border object-cover"/>}{compressionBadge&&<span className="text-xs text-emerald-700">{compressionBadge}</span>}</div>
        <label className="text-xs font-medium sm:col-span-2">Live destination URL<input type="url" value={destination} onChange={(e)=>{setDestination(e.target.value);setMissingFields((fields)=>fields.filter((field)=>field!=='valid Destination URL'))}} placeholder="https://…" className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm ${missingFields.includes('valid Destination URL')?'border-rose-500 ring-1 ring-rose-300':''}`}/></label>
        <label className="text-xs font-medium">CTA button text<input value={cta} onChange={(e)=>setCta(e.target.value)} className="mt-1 block w-full rounded-lg border px-3 py-2 text-sm"/></label>

      </div>
      <fieldset className={`mt-4 rounded-lg ${missingFields.includes('at least 1 CSV list with active recipients')?'border border-rose-400 p-2':''}`}><legend className="text-xs font-semibold">Target CSV Audiences</legend><div className="mt-2 max-h-36 space-y-2 overflow-auto">{audiences.map((audience)=><label key={audience.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedAudienceIds.includes(audience.id)} onChange={(e)=>setSelectedAudienceIds((ids)=>e.target.checked?[...ids,audience.id]:ids.filter((id)=>id!==audience.id))}/><span className="truncate">{audience.name}</span><span className="ml-auto text-xs text-slate-500">{audience.contact_count}</span></label>)}{!audiences.length&&<p className="text-xs text-slate-500">Save a CSV audience first.</p>}</div></fieldset><button type="button" onClick={()=>onTabChange('lists')} className="mt-2 text-xs text-blue-700 hover:underline">Manage / Upload CSVs →</button>
      <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm"><strong>Auto-Schedule · 70%/day</strong><p className="mt-1 text-xs text-slate-700">{eligibleCount} contacts ➔ sends {targetCount} on Day 1{eligibleCount>targetCount?`, remaining ${eligibleCount-targetCount} automatically on Day 2+`:' in 1 sweep today'} (max 450/day)</p></div>
      <div className="mt-4 flex flex-wrap gap-2"><button type="button" disabled={campaignBusy||isUploadingImage} onClick={()=>void launch()} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Publish &amp; Launch Campaign</button></div>{missingFields.length>0&&<p role="alert" className="mt-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">Cannot launch yet: please add {missingFields.join(', ')}.</p>}{optionalWarning&&<div role="dialog" aria-modal="true" className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/50 p-4"><div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"><h3 className="font-semibold">Optional campaign content is blank</h3><p className="mt-2 text-sm text-slate-600">Note: {[!headline.trim()&&'Headline',!bodyText.trim()&&'Body Copy',!imageUrl&&'Ad Image'].filter(Boolean).join(', ')} {(!headline.trim()||!bodyText.trim())?'will be omitted. Your campaign will send with its available content and button link.':''} Proceed with launch?</p><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={()=>setOptionalWarning(false)} className="rounded-lg border px-3 py-2 text-sm">Go Back &amp; Edit</button><button type="button" onClick={()=>void launch(true)} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white">Confirm &amp; Launch</button></div></div></div>}
      </div>
      <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5"><article className="mt-3 rounded-lg border bg-slate-50 p-4 text-sm"><header className="mb-2 flex items-center justify-between"><div><h4 className="font-semibold">Live Inbox Preview</h4><p className="text-xs font-semibold text-slate-700">{senderName.trim() || 'Cordillera School of Digital Arts'}</p><p className="text-[11px] text-slate-500">{sender}</p></div>{previewRecipients.length>0&&<div className="flex items-center gap-1 text-xs"><button type="button" aria-label="Previous preview recipient" onClick={()=>setPreviewRecipientIndex((index)=>(index-1+previewRecipients.length)%previewRecipients.length)} className="rounded px-1">‹</button><span>{(previewRecipientIndex%previewRecipients.length)+1} of {previewRecipients.length}</span><button type="button" aria-label="Next preview recipient" onClick={()=>setPreviewRecipientIndex((index)=>(index+1)%previewRecipients.length)} className="rounded px-1">›</button></div>}</header><p>Hi {activePreviewRecipient.name || 'Friend'},</p>{imageUrl&&<><a href={destination||'#'} aria-label={`Campaign image links to ${destination||'destination URL'}`}><img src={imageUrl} alt={headline||'Campaign ad preview'} className="my-3 w-full rounded-lg object-cover border border-slate-200"/></a>{destination&&<p className="text-[11px] text-blue-700">Image links to {destination}</p>}</>}{headline.trim()&&<h2 className="my-3 text-xl font-bold">{headline}</h2>}{bodyText.trim()&&<p className="whitespace-pre-wrap">{bodyText.replace(/\{name\}/gi,activePreviewRecipient.name||'Friend')}</p>}<a href={destination||'#'} className="mt-4 inline-block rounded bg-blue-900 px-4 py-2 font-semibold text-white">{cta||'Learn More'}</a><p className="mt-5 text-xs text-slate-500">CSDA announcements · Unsubscribe</p></article>
      </div>
      {message&&<p role="status" className="xl:col-span-2 text-sm text-slate-700">{message}</p>}
    </div>
    <div className={`${activeTab==='lists'?'hidden md:block':'hidden'} rounded-xl border border-slate-200 bg-white p-5`}><h3 className="text-base font-semibold text-slate-900">Step 1: CSV Audience Lists</h3><p className="mt-1 text-sm text-slate-600">Import isolated email audiences for The Banner campaigns.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><input aria-label="Audience name" value={audienceName} onChange={(event) => setAudienceName(event.target.value)} placeholder="Audience name (e.g., 2026 Workshop Leads)" className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"/><label className="flex min-w-0 cursor-pointer items-center rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600"><span className="truncate">{fileName || 'Choose or drop a CSV file'}</span><input type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => void readFile(event.target.files?.[0])} /></label><button type="button" disabled={!audienceName.trim() || !contacts.length || busy} onClick={() => void save()} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Save Audience List'}</button></div>
      {contacts.length > 0 && <><div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-600"><span>{contacts.length} valid rows</span><span>{skipped} duplicate/invalid rows skipped</span></div><div className="mt-3 overflow-x-auto rounded-lg border"><table className="w-full min-w-[420px] text-left text-sm"><thead className="bg-slate-50"><tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Email</th></tr></thead><tbody>{contacts.slice(0, 5).map((contact, index) => <tr key={`${contact.email}-${index}`} className="border-t"><td className="px-3 py-2">{contact.name}</td><td className="px-3 py-2">{contact.email}</td></tr>)}</tbody></table></div></>}
      {message && <p role="status" className="mt-3 text-sm text-slate-700">{message}</p>}
    </div>
    <div className={`${activeTab==='lists'?'md:block':'hidden'} hidden rounded-xl border border-slate-200 bg-white p-5`}><h3 className="font-semibold">Published &amp; Active Campaigns</h3><div className="mt-3 grid gap-3 lg:grid-cols-2">{campaigns.map((campaign)=>{const percent=campaign.total_recipients?Math.round(campaign.sent_count/campaign.total_recipients*100):0;const day=Math.max(1,Math.ceil(campaign.total_recipients/Math.max(1,campaign.daily_target)));return <article key={campaign.id} className="rounded-lg border p-3"><div className="flex items-center justify-between gap-2"><strong className="truncate text-sm">{campaign.title}</strong><span className={`rounded-full px-2 py-1 text-[10px] ${campaign.status==='completed'?'bg-emerald-100 text-emerald-800':'bg-amber-100 text-amber-900'}`}>{campaign.status==='completed'?'Completed':`Day ${Math.max(1,Math.ceil(campaign.sent_count/Math.max(1,campaign.daily_target)))} of ${day} · ${campaign.status}`}</span></div><div className="mt-2 h-2 overflow-hidden rounded bg-slate-100"><div className="h-full bg-blue-700" style={{width:`${percent}%`}}/></div><div className="mt-1 flex justify-between text-xs text-slate-500"><span>{campaign.sent_count}/{campaign.total_recipients} sent · {campaign.queued_count||0} queued</span><span>{percent}%</span></div><div className="mt-2 flex gap-2">{(campaign.status==='sending'||campaign.status==='paused')&&<button type="button" onClick={async()=>{const response=await fetch('/api/banner-campaigns',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id:campaign.id,status:campaign.status==='sending'?'paused':'sending'})});if(response.ok)await load()}} className="rounded border px-2 py-1 text-xs">{campaign.status==='sending'?'Pause':'Resume'}</button>}<button type="button" onClick={async()=>{if(!window.confirm(`Delete campaign '${campaign.title}' and its send logs?`))return;const response=await fetch(`/api/banner-campaigns?id=${encodeURIComponent(campaign.id)}`,{method:'DELETE'});if(response.ok){setCampaigns((items)=>items.filter((item)=>item.id!==campaign.id));setMessage(`Deleted campaign '${campaign.title}'.`);await load()}else setMessage('Could not delete campaign.')}} className="rounded border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700">Delete Campaign</button></div></article>})}{!campaigns.length&&<p className="text-xs text-slate-500">No campaigns yet.</p>}</div></div>
    <div className="md:hidden rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">Email Blast Studio is locked on mobile phones. Open The Terminal on a Tablet or Desktop to upload CSV lists or launch campaigns.</div>
    <div className={`${activeTab==='lists'?'grid':'hidden'} gap-3 md:grid-cols-2 xl:grid-cols-3`}>{audiences.map((audience) => <article key={audience.id} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h4 className="truncate font-semibold text-slate-900">{audience.name}</h4><p className="mt-1 text-xs text-slate-500">{audience.contact_count} contacts · {new Date(audience.created_at).toLocaleDateString()}</p></div>{confirmId === audience.id ? <span className="flex shrink-0 gap-1"><button type="button" onClick={() => void deleteAudience(audience.id)} className="rounded-md bg-rose-700 px-2 py-1 text-xs text-white">Confirm</button><button type="button" onClick={() => setConfirmId('')} className="rounded-md border px-2 py-1 text-xs">Cancel</button></span> : <button type="button" onClick={() => setConfirmId(audience.id)} className="hidden shrink-0 rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 md:inline-flex">Delete CSV</button>}</div></article>)}</div>
  </section>;
}
