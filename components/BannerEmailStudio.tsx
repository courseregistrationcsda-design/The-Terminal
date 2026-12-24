'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { safeDateFormat } from '@/lib/safeDateFormat';
type Audience = { id: string; name: string; description?: string | null; contact_count: number; valid_row_count?: number; created_at: string; sample_contacts?: Contact[]; skipped_count?: number; detected_columns?: string[] };
type Contact = { name: string; email: string };
type Hotspot = { id: string; label: string; url: string; xPct: number; yPct: number; wPct: number; hPct: number };
type ImageTile = { row: number; col: number; width: number; src: string; linkUrl: string; alt?: string };
type Campaign = { id: string; title: string; subject: string; sent_count: number; total_recipients: number; daily_target: number; daily_percent: number; status: string; queued_count?: number; last_batch_date?: string | null; sender_email?: string; sender_name?: string; headline?: string; body_text?: string; cta_label?: string; destination_url?: string; image_url?: string | null; audience_ids?: string[]; image_link_mode?: 'none'|'whole'|'hotspots'; whole_image_url?: string; fallback_image_url?: string; hotspots?: Hotspot[]; image_grid?: ImageTile[]; error_reason?: string | null; uncertain_count?: number };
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
  if (!nonempty.length) return { contacts: [] as Contact[], skipped: 0, columns: [] as string[] };
  const header = nonempty[0].map((value) => value.trim().toLowerCase());
  const emailIndex = header.indexOf('email'); const nameIndex = header.indexOf('name');
  if (emailIndex < 0) return { contacts: [] as Contact[], skipped: Math.max(0, nonempty.length - 1), columns: header };
  const emails = new Set<string>(); const contacts: Contact[] = []; let skipped = 0;
  for (const line of nonempty.slice(1)) {
    const email = String(line[emailIndex] || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || emails.has(email)) { skipped += 1; continue; }
    emails.add(email); contacts.push({ name: String(nameIndex >= 0 ? line[nameIndex] || '' : '').trim() || 'Friend', email });
  }
  return { contacts, skipped, columns: header };
}

export default function BannerEmailStudio({ activeTab, onTabChange, onCampaignLaunched }: { activeTab: 'email' | 'lists'; onTabChange: (tab: 'email' | 'lists') => void; onCampaignLaunched: (campaign: Campaign) => void }) {
  const [audiences, setAudiences] = useState<Audience[]>([]);
  const [audienceName, setAudienceName] = useState('');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [skipped, setSkipped] = useState(0); const [detectedColumns, setDetectedColumns] = useState<string[]>([]); const [csvInspect, setCsvInspect] = useState<Audience | null>(null); const [csvSearch, setCsvSearch] = useState(''); const [csvRows, setCsvRows] = useState<Array<{name:string;email:string;status:string}>>([]); const [preflightOpen, setPreflightOpen] = useState(false); const [preflightError, setPreflightError] = useState('');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState(''); const [confirmCampaignId, setConfirmCampaignId] = useState('');
  const [message, setMessage] = useState('');
  const [campaigns, setCampaigns] = useState<Campaign[]>([]); const [editingCampaignId,setEditingCampaignId]=useState<string|null>(null);
  const [title, setTitle] = useState(''); const [sender, setSender] = useState('courseregistration.csda@gmail.com'); const [senderName, setSenderName] = useState('Cordillera School of Digital Arts');
  const [subject, setSubject] = useState(''); const [headline, setHeadline] = useState(''); const [bodyText, setBodyText] = useState('');
  const [destination, setDestination] = useState(''); const [cta, setCta] = useState(''); const [imageDataUrl, setImageDataUrl] = useState(''); const [imageSizeKb, setImageSizeKb] = useState(0); const [isCompressingImage, setIsCompressingImage] = useState(false); const activeImageUrl = imageDataUrl; const imageUrl = activeImageUrl;
  const [imageLinkMode,setImageLinkMode]=useState<'none'|'whole'|'hotspots'>('none'); const [previewWidth,setPreviewWidth]=useState<600|375>(600); const [wholeImageUrl,setWholeImageUrl]=useState(''); const [fallbackImageUrl,setFallbackImageUrl]=useState(''); const [hotspots,setHotspots]=useState<Hotspot[]>([]); const [selectedHotspotId,setSelectedHotspotId]=useState(''); const [hideHotspotOverlay,setHideHotspotOverlay]=useState(false); const [imageGrid,setImageGrid]=useState<ImageTile[]>([]); const artworkRef=useRef<HTMLDivElement|null>(null); const hotspotDragRef=useRef<{id:string;mode:'move'|'resize';startX:number;startY:number;initial:Hotspot;box:DOMRect}|null>(null);
  const [selectedAudienceIds, setSelectedAudienceIds] = useState<string[]>([]); const [missingFields, setMissingFields] = useState<string[]>([]); const [dedupedCount, setDedupedCount] = useState(0); const [previewRecipientIndex, setPreviewRecipientIndex] = useState(0); const [isLaunching, setIsLaunching] = useState(false); const launchRequestKeyRef=useRef(''); const selectionVersionRef=useRef(0); const campaignListVersionRef=useRef(0); const recentlyLaunchedCampaignIdsRef=useRef(new Set<string>());
  const load = useCallback(async () => {
    const requestVersion = ++campaignListVersionRef.current;
    try { const [response, campaignResponse] = await Promise.all([fetch('/api/banner-audiences'), fetch('/api/banner-campaigns')]); const result = await response.json(); const campaignResult = await campaignResponse.json(); if (response.ok && requestVersion === campaignListVersionRef.current) setAudiences(result.audiences || []); if (campaignResponse.ok) { const nextCampaigns = campaignResult.campaigns || []; if (requestVersion === campaignListVersionRef.current) setCampaigns((current) => { const incomingIds = new Set<string>((nextCampaigns as Campaign[]).map((campaign) => campaign.id)); for (const id of incomingIds) recentlyLaunchedCampaignIdsRef.current.delete(id); const acceptedButMissing = current.filter((campaign) => recentlyLaunchedCampaignIdsRef.current.has(campaign.id) && !incomingIds.has(campaign.id)); return [...nextCampaigns, ...acceptedButMissing]; }); return nextCampaigns.some((campaign: Campaign) => campaign.status === 'sending'); } } catch { /* keep current view */ }
    return false;
  }, []);
  const hasActiveCampaign = campaigns.some((campaign) => campaign.status === 'sending' || campaign.status === 'preparing');
  useEffect(() => { let timer: number | undefined; let cancelled = false; const poll = async () => { await load(); if (!cancelled) timer = window.setTimeout(poll, hasActiveCampaign ? 3000 : 25000); }; void poll(); return () => { cancelled = true; if (timer) window.clearTimeout(timer); }; }, [load, hasActiveCampaign]);
  useEffect(() => { if (activeTab === 'email') void load(); }, [activeTab, load]);
  useEffect(() => { const version=++selectionVersionRef.current; setDedupedCount(0); if (!selectedAudienceIds.length) return; fetch(`/api/banner-campaigns?audience_ids=${encodeURIComponent(selectedAudienceIds.join(','))}`).then((response) => response.json()).then((result) => { if (selectionVersionRef.current===version) setDedupedCount(Number(result.eligibleCount || 0)); }).catch(() => { if (selectionVersionRef.current===version) setDedupedCount(0); }); }, [selectedAudienceIds]);
  async function readFile(file?: File) {
    if (!file) return;
    setFileName(file.name); setMessage('');
    const parsed = parseCsv(await file.text()); setContacts(parsed.contacts); setSkipped(parsed.skipped); setDetectedColumns(parsed.columns);
    const firstLine = (await file.slice(0, 2048).text()).split(/\r?\n/, 1)[0].toLowerCase();
    if (!firstLine.split(',').map((value) => value.trim().replace(/^"|"$/g, '')).includes('email')) setMessage('CSV needs an email column in its header.');
  }
  async function save() {
    if (!audienceName.trim() || !fileName || busy) return;
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/banner-audiences', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: audienceName, contacts, skippedInvalidCount: skipped, skipped_count: skipped, detected_columns: detectedColumns }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save audience.');
      setMessage(`Imported ${result.importedCount} contacts${result.skippedDuplicates ? ` (${result.skippedDuplicates} ${result.skippedDuplicates === 1 ? 'duplicate' : 'duplicates'} skipped` : ''}${result.skippedInvalid ? `${result.skippedDuplicates ? ', ' : ' ('}${result.skippedInvalid} invalid ${result.skippedInvalid === 1 ? 'row' : 'rows'} skipped` : ''}${result.totalSkipped ? ')' : ''}.`);
      setAudienceName(''); setContacts([]); setSkipped(0); setDetectedColumns([]); setFileName(''); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save audience.'); }
    finally { setBusy(false); }
  }
  async function deleteAudience(id: string) {
    const audience = audiences.find((item) => item.id === id);
    if (!audience) return;
    const response = await fetch(`/api/banner-audiences?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (response.ok) { setConfirmId(''); setSelectedAudienceIds((ids) => ids.filter((selectedId) => selectedId !== id)); await load(); } else setMessage('Could not delete audience list.');
  }
  const selectedValidRecipientCount = audiences.filter((audience) => selectedAudienceIds.includes(audience.id)).reduce((sum, audience) => sum + (typeof audience.contact_count === 'number' && Number.isFinite(audience.contact_count) ? Math.max(0, audience.contact_count) : audience.sample_contacts?.length || 0), 0);
  const eligibleCount = dedupedCount || selectedValidRecipientCount;
  const targetCount = eligibleCount > 450 ? Math.min(450, Math.ceil(eligibleCount * 0.7)) : eligibleCount;
  const previewRecipients = useMemo(() => { const seen = new Set<string>(); return audiences.filter((audience) => selectedAudienceIds.includes(audience.id)).flatMap((audience) => audience.sample_contacts || []).filter((contact) => { const key = contact.email.trim().toLowerCase(); if (!key || seen.has(key)) return false; seen.add(key); return true; }); }, [audiences, selectedAudienceIds]);
  const activePreviewRecipient = previewRecipients.length ? previewRecipients[previewRecipientIndex % previewRecipients.length] : { name: 'Friend', email: '' };
  const validSenders = ['courseregistration.csda@gmail.com','horizonenrollments.csda@gmail.com'];
  const normalizeHotspotUrl = (value: string) => { const url = value.trim(); if (!url || /^https?:\/\//i.test(url) || /^[a-z][a-z0-9+.-]*:/i.test(url)) return url; const bareDomain = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#].*)?$/i; return bareDomain.test(url) ? `https://${url}` : url; };
  const isValidDestinationUrl = (value: string) => { try { const parsed = new URL(value); return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname); } catch { return false; } };
  const isValidHotspotUrl = (value: string) => { if (!/^https:\/\/.+/i.test(value)) return false; try { const parsed = new URL(value); return parsed.protocol === 'https:' && Boolean(parsed.hostname.includes('.')); } catch { return false; } };
  const hasArtwork = Boolean(imageDataUrl);
  const normalizedHotspots = hotspots.map((spot) => ({ ...spot, url: normalizeHotspotUrl(spot.url) }));
  const hasValidHotspotTarget = normalizedHotspots.some((spot) => isValidHotspotUrl(spot.url));
  const launchDraftSignature = JSON.stringify({ title, sender, senderName, subject, headline, bodyText, cta, destination, selectedAudienceIds, imageLinkMode, wholeImageUrl, fallbackImageUrl, hotspots: normalizedHotspots, imageDataUrl, editingCampaignId });
  const launchDraftSignatureRef = useRef(launchDraftSignature);
  launchDraftSignatureRef.current = launchDraftSignature;
  const destinationValid = !destination.trim() || isValidDestinationUrl(destination.trim());
  const requiredMissing = [!subject.trim() && 'Email Subject', (selectedAudienceIds.length < 1 || selectedValidRecipientCount < 1) && 'at least 1 CSV list with active recipients'].filter(Boolean) as string[];
  function applyPreset(preset: 'poster' | 'workshop' | 'personal') {
    if (preset === 'poster') {
      setTitle('Poster campaign'); setSubject('A creative update from CSDA'); setHeadline('Something worth seeing');
      setBodyText('Hi {name},\\n\\nTake a look at our latest creative opportunity. Explore the highlighted details and learn more.');
      setCta('Explore the poster'); setDestination(''); setImageLinkMode('hotspots');
      setHotspots([{ id: crypto.randomUUID(), label: 'Learn more', url: 'https://example.com', xPct: 62, yPct: 68, wPct: 26, hPct: 18 }]);
    } else if (preset === 'workshop') {
      setTitle('Workshop invitation'); setSubject('You are invited: a CSDA workshop'); setHeadline('Join us for a hands-on workshop');
      setBodyText('Hi {name},\\n\\nWe would love to see you at our upcoming workshop. Save your spot and join the creative community.');
      setCta('Save my spot'); setDestination(''); setImageLinkMode('none'); setHotspots([]);
    } else {
      setTitle('Personal note with flyer'); setSubject('A quick note from CSDA'); setHeadline('A note for you');
      setBodyText('Hi {name},\\n\\nWe thought you might enjoy this update. Take a look at the flyer and reply if you have any questions.');
      setCta(''); setDestination(''); setImageLinkMode('none'); setHotspots([]);
    }
    setMessage('Starter copy applied. Any uploaded artwork was kept.');
  }
  async function launch() {
    if (isLaunching || isCompressingImage) return;
    setMissingFields(requiredMissing);
    setPreflightError('');
    if (requiredMissing.length) { setMessage(`Cannot launch yet: ${requiredMissing.join(', ')}.`); return; }
    void executeCampaignLaunch();
  }
  async function executeCampaignLaunch() {
    if (isLaunching || isCompressingImage) return;
    const launchSnapshot = launchDraftSignatureRef.current;
    setIsLaunching(true); setPreflightError(''); setMessage('');
    let compiledGrid: ImageTile[] = [];
    try {
      const campaignImageUrl = imageDataUrl;
      if (launchDraftSignatureRef.current !== launchSnapshot) throw new Error('Campaign draft changed while preparing the launch. Click Confirm & Launch Now again to submit the current draft.');
      compiledGrid = imageLinkMode==='hotspots' && campaignImageUrl && hasValidHotspotTarget ? await compileHotspotGrid(campaignImageUrl) : [];
      if (launchDraftSignatureRef.current !== launchSnapshot) throw new Error('Campaign draft changed while preparing the launch. Click Confirm & Launch Now again to submit the current draft.');
      if (!launchRequestKeyRef.current) launchRequestKeyRef.current = crypto.randomUUID();
      const cleanedDestination = destination.trim() && isValidDestinationUrl(destination.trim()) ? destination.trim() : '';
      const cleanedWholeImageUrl = (wholeImageUrl.trim() || cleanedDestination) && isValidDestinationUrl(wholeImageUrl.trim() || cleanedDestination) ? (wholeImageUrl.trim() || cleanedDestination) : '';
      const cleanedHotspots = hasValidHotspotTarget && compiledGrid.length ? normalizedHotspots : [];
      const cleanedImageMode = imageLinkMode === 'hotspots' ? (cleanedHotspots.length ? 'hotspots' : 'none') : imageLinkMode === 'whole' ? (cleanedWholeImageUrl ? 'whole' : 'none') : 'none';
      const campaignPayload = { title, sender_email: validSenders.includes(sender) ? sender : validSenders[0], sender_name: senderName.trim(), subject: subject.trim(), headline: headline.trim(), body_text: bodyText.trim(), destination_url: cleanedDestination, cta_label: cleanedDestination ? cta.trim() : '', image_url: campaignImageUrl || null, imageUrl: campaignImageUrl || null, clear_image: Boolean(editingCampaignId && !campaignImageUrl), audience_ids: selectedAudienceIds, image_link_mode: cleanedImageMode, whole_image_url: cleanedWholeImageUrl, fallback_image_url: /^https?:\/\//i.test(fallbackImageUrl.trim()) ? fallbackImageUrl.trim() : '', hotspots: cleanedHotspots, image_grid: cleanedImageMode === 'hotspots' ? compiledGrid : [] };
      const response = editingCampaignId
        ? await fetch('/api/banner-campaigns', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: editingCampaignId, ...campaignPayload, launch_now: true }) })
        : await fetch('/api/banner-campaigns', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...campaignPayload, campaign_request_key: launchRequestKeyRef.current }) });
      const result = await response.json();
      if (!response.ok) { throw new Error(result.error || 'Campaign request failed.'); }
      const launchedCampaign = result.campaign as Campaign | undefined;
      if (!launchedCampaign?.id) throw new Error('Campaign was accepted, but the server did not return its campaign record. Refresh the campaign list before retrying.');
      setImageGrid(compiledGrid); launchRequestKeyRef.current = '';
      setMessage('Campaign saved. Delivery is starting in the background; you can continue working.');
      setEditingCampaignId(null); onCampaignLaunched(launchedCampaign);
      campaignListVersionRef.current += 1; recentlyLaunchedCampaignIdsRef.current.add(launchedCampaign.id); setCampaigns((items) => [launchedCampaign, ...items.filter((item) => item.id !== launchedCampaign.id)]);
      setPreflightOpen(false); setPreflightError(''); onTabChange('lists');
      void load();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Campaign launch failed. Please try again.';
      setPreflightError(errorMessage); setMessage(errorMessage);
    } finally { setIsLaunching(false); }
  }

  async function inspectAudience(audience: Audience) {
    setCsvInspect(audience); setCsvSearch(''); setCsvRows([]);
    try { const response = await fetch(`/api/banner-audiences?id=${encodeURIComponent(audience.id)}`); const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Could not load CSV contents.'); setCsvRows(result.contacts || []); setCsvInspect(result.audience || audience); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not load CSV contents.'); }
  }
  async function toggleCampaignArchive(campaign: Campaign) {
    const status = campaign.status === 'archived' ? 'paused' : 'archived';
    const response = await fetch('/api/banner-campaigns', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: campaign.id, status }) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) { setMessage(result.error || 'Could not update campaign status.'); return; }
    await load();
  }
  function duplicateCampaign(campaign: Campaign) {
    launchRequestKeyRef.current = '';
    applyCampaign(campaign);
    setEditingCampaignId(null);
    setTitle(`${campaign.title} (Copy)`);
    setMessage(`Loaded '${campaign.title}' as a new campaign copy.`);
  }
  function applyCampaign(campaign: Campaign) {

    const editable = Number(campaign.sent_count || 0) === 0 && ['draft','paused'].includes(campaign.status);
    setEditingCampaignId(editable ? campaign.id : null);
    setTitle(campaign.title || ''); setSender(campaign.sender_email || 'courseregistration.csda@gmail.com'); setSenderName(campaign.sender_name || 'Cordillera School of Digital Arts'); setSubject(campaign.subject || ''); setHeadline(campaign.headline || ''); setBodyText(campaign.body_text || ''); setCta(typeof campaign.cta_label === 'string' ? campaign.cta_label : ''); setDestination(campaign.destination_url || ''); setImageDataUrl(campaign.image_url || ''); setImageSizeKb(campaign.image_url?.startsWith('data:image/') ? Math.round((campaign.image_url.length * 3 / 4) / 1024) : 0); setImageLinkMode(campaign.image_link_mode||'none'); setWholeImageUrl(campaign.whole_image_url||''); setFallbackImageUrl(campaign.fallback_image_url||''); setHotspots((campaign.hotspots||[]).map(clampHotspot)); setImageGrid(campaign.image_grid||[]); setSelectedHotspotId(''); setSelectedAudienceIds(campaign.audience_ids || []); setMissingFields([]); setMessage(editable ? `Editing Existing Campaign: ${campaign.title}` : `Loaded as a new copy. The original campaign and send history will not be changed.`); onTabChange('email'); window.scrollTo({top:0,behavior:'smooth'});
  }
  async function saveDraftChanges(){
    if(!editingCampaignId||isLaunching)return;
    setIsLaunching(true);setMessage('Saving draft changes…');
    try{
      const response=await fetch('/api/banner-campaigns',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id:editingCampaignId,title,sender_email:sender,sender_name:senderName,subject,headline,body_text:bodyText,cta_label:cta,destination_url:destination,image_url:imageUrl||null,imageUrl:imageUrl||null,audience_ids:selectedAudienceIds,image_link_mode:imageLinkMode,whole_image_url:wholeImageUrl||destination,fallback_image_url:fallbackImageUrl,hotspots,image_grid:[],launch_now:false})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not save draft changes.');setImageGrid([]);setCampaigns((items)=>items.map((item)=>item.id===editingCampaignId?result.campaign:item));setMessage('Draft changes saved to the existing campaign.');
    }catch(error){setMessage(error instanceof Error?error.message:'Could not save draft changes.');}finally{setIsLaunching(false);}
  }
  function cancelCampaignEdit(){setEditingCampaignId(null);setMessage('Edit cancelled. No campaign changes were saved.');}

  async function selectAudience(audience: Audience) {
    const selected = selectedAudienceIds.includes(audience.id); const next = selected ? selectedAudienceIds.filter((id)=>id!==audience.id) : [...selectedAudienceIds,audience.id]; setSelectedAudienceIds(next); setCsvInspect(null); const fastCount=next.reduce((sum,id)=>sum+(audiences.find((item)=>item.id===id)?.contact_count||0),0);setDedupedCount(fastCount);if(fastCount>0)setMissingFields((fields)=>fields.filter((field)=>field!=='at least 1 CSV list with active recipients'));
    if(fastCount>0)setMissingFields((fields)=>fields.filter((field)=>field!=='at least 1 CSV list with active recipients'));
  }
  function clampHotspot(spot:Hotspot):Hotspot{const wPct=Math.max(5,Math.min(100,Number(spot.wPct)||5));const hPct=Math.max(5,Math.min(100,Number(spot.hPct)||5));const xPct=Math.max(0,Math.min(100-wPct,Number(spot.xPct)||0));const yPct=Math.max(0,Math.min(100-hPct,Number(spot.yPct)||0));return {...spot,xPct,yPct,wPct,hPct};}
  const rectsOverlap=(a:Hotspot,b:Hotspot)=>a.xPct<b.xPct+b.wPct&&a.xPct+a.wPct>b.xPct&&a.yPct<b.yPct+b.hPct&&a.yPct+a.hPct>b.yPct;
  function addHotspot(){if(hotspots.length>=8)return;let candidate:Hotspot|undefined;for(let slot=0;slot<8;slot++){const probe:Hotspot={id:crypto.randomUUID(),label:`Hotspot ${hotspots.length+1}`,url:'',xPct:2+(slot%4)*24,yPct:2+Math.floor(slot/4)*50,wPct:22,hPct:44};if(!hotspots.some((item)=>rectsOverlap(item,probe))){candidate=probe;break;}}if(!candidate){setMessage('No non-overlapping hotspot slot remains. Move or resize an existing hotspot first.');return;}setHotspots((items)=>[...items,candidate!]);setSelectedHotspotId(candidate.id);}
  function updateHotspot(id:string,patch:Partial<Hotspot>){setHotspots((items)=>items.map((item)=>{if(item.id!==id)return item;const next=clampHotspot({...item,...patch});return items.some((other)=>other.id!==id&&rectsOverlap(other,next))?item:next;}));}
  async function compileHotspotGrid(sourceUrl: string): Promise<ImageTile[]> {
    if (imageLinkMode !== 'hotspots') return [];
    const validHotspots = normalizedHotspots.filter((spot) => isValidHotspotUrl(spot.url));
    if (!validHotspots.length) throw new Error('Add at least one hotspot Target URL beginning with https://.');
    let canvasSourceUrl = sourceUrl;
    if (sourceUrl.startsWith('https://')) {
      const remoteImage = new Image(); remoteImage.crossOrigin = 'anonymous'; remoteImage.src = sourceUrl;
      try {
        await remoteImage.decode();
        const conversionCanvas = document.createElement('canvas');
        const conversionScale = Math.min(1, 600 / remoteImage.naturalWidth);
        conversionCanvas.width = Math.max(1, Math.round(remoteImage.naturalWidth * conversionScale));
        conversionCanvas.height = Math.max(1, Math.round(remoteImage.naturalHeight * conversionScale));
        const conversionContext = conversionCanvas.getContext('2d');
        if (!conversionContext) throw new Error('Could not prepare the legacy campaign image.');
        conversionContext.fillStyle = '#ffffff'; conversionContext.fillRect(0, 0, conversionCanvas.width, conversionCanvas.height);
        conversionContext.drawImage(remoteImage, 0, 0, conversionCanvas.width, conversionCanvas.height);
        canvasSourceUrl = conversionCanvas.toDataURL('image/jpeg', 0.84);
      } catch {
        throw new Error('Could not load this legacy HTTPS artwork onto the hotspot canvas. The image host may block CORS; replace the artwork with a locally selected image to continue.');
      }
    }
    if (!canvasSourceUrl.startsWith('data:image/jpeg;base64,')) throw new Error('Choose JPEG artwork before compiling hotspots.');
    const source = new Image(); source.src = canvasSourceUrl; await source.decode();
    const xs = [0, 100, ...validHotspots.flatMap((spot) => [spot.xPct, spot.xPct + spot.wPct])].map((v) => Math.max(0, Math.min(100, v))).sort((a,b)=>a-b).filter((v,i,all)=>i===0||Math.abs(v-all[i-1])>0.01);
    const ys = [0, 100, ...validHotspots.flatMap((spot) => [spot.yPct, spot.yPct + spot.hPct])].map((v) => Math.max(0, Math.min(100, v))).sort((a,b)=>a-b).filter((v,i,all)=>i===0||Math.abs(v-all[i-1])>0.01);
    const tiles: ImageTile[] = []; let totalBytes = 0;
    for (let row=0; row<ys.length-1; row++) for (let col=0; col<xs.length-1; col++) {
      const x=xs[col], y=ys[row], w=xs[col+1]-x, h=ys[row+1]-y, cx=x+w/2, cy=y+h/2;
      const active=validHotspots.find((spot)=>cx>=spot.xPct&&cx<=spot.xPct+spot.wPct&&cy>=spot.yPct&&cy<=spot.yPct+spot.hPct);
      const width=Math.max(1,Math.round(600*w/100)), height=Math.max(1,Math.round(source.naturalHeight/source.naturalWidth*600*h/100));
      const canvas=document.createElement('canvas'); canvas.width=width; canvas.height=height; const context=canvas.getContext('2d');
      if(!context) throw new Error('Could not slice artwork for email.');
      context.fillStyle='#ffffff'; context.fillRect(0,0,width,height); context.drawImage(source,source.naturalWidth*x/100,source.naturalHeight*y/100,source.naturalWidth*w/100,source.naturalHeight*h/100,0,0,width,height);
      const src=canvas.toDataURL('image/jpeg',0.84); const bytes=Math.ceil((src.length-src.indexOf(',')-1)*3/4); totalBytes+=bytes;
      if(totalBytes>240*1024) throw new Error('Hotspot artwork data exceeds the safe 240 KB campaign limit. Reduce hotspot count or simplify the graphic.');
      tiles.push({row,col,width,src,linkUrl:active?active.url.trim():fallbackImageUrl.trim(),alt:active?.label||headline||'Promotional artwork'});
    }
    return tiles;
  }
  function beginHotspotDrag(event:React.PointerEvent<HTMLElement>,spot:Hotspot,mode:'move'|'resize'){if(imageLinkMode!=='hotspots'||hideHotspotOverlay)return;event.preventDefault();event.stopPropagation();setSelectedHotspotId(spot.id);event.currentTarget.setPointerCapture(event.pointerId);hotspotDragRef.current={id:spot.id,mode,startX:event.clientX,startY:event.clientY,initial:{...spot},box:artworkRef.current!.getBoundingClientRect()};}
  function moveHotspot(event:React.PointerEvent<HTMLDivElement>){const drag=hotspotDragRef.current;if(!drag)return;const dx=(event.clientX-drag.startX)/drag.box.width*100,dy=(event.clientY-drag.startY)/drag.box.height*100;if(drag.mode==='move')updateHotspot(drag.id,{xPct:drag.initial.xPct+dx,yPct:drag.initial.yPct+dy});else updateHotspot(drag.id,{wPct:drag.initial.wPct+dx,hPct:drag.initial.hPct+dy});}
  function finishHotspotDrag(){hotspotDragRef.current=null;}
  async function compressImageToJpeg(file: File): Promise<{ dataUrl: string; sizeKb: number }> {
    const acceptedMime = ['image/webp', 'image/png', 'image/jpeg'].includes(file.type);
    const acceptedExtension = /\.(webp|png|jpe?g)$/i.test(file.name);
    if (!acceptedMime || !acceptedExtension) throw new Error('Choose a .webp, .png, or .jpg image.');
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Error('The selected image is damaged or cannot be decoded.'); }
    try {
      const scale = Math.min(1, 600 / bitmap.width);
      const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d'); if (!context) throw new Error('This browser could not prepare the image.');
      context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.72, 0.62]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1); const sizeBytes = Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
        if (sizeBytes <= 110 * 1024) return { dataUrl, sizeKb: Math.max(1, Math.ceil(sizeBytes / 1024)) };
      }
      throw new Error('This image is still over 110 KB after compression. Choose a simpler or smaller graphic.');
    } finally { bitmap.close(); }
  }
  async function uploadImage(file?: File) {
    if (!file) return;
    setIsCompressingImage(true); setMessage('');
    try { const compressed = await compressImageToJpeg(file); setImageDataUrl(compressed.dataUrl); setImageSizeKb(compressed.sizeKb); setImageGrid([]); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Image compression failed.'); }
    finally { setIsCompressingImage(false); }
  }
  return <section className="space-y-5">
    {message.startsWith('Campaign launched!')&&<div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">{message}</div>}
    <div className={`hidden gap-5 md:grid-cols-1 xl:grid-cols-[minmax(340px,0.9fr)_minmax(380px,1.1fr)] ${activeTab==='email'?'md:grid':''}`}>
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5"><h3 className="text-base font-semibold">Lightweight Email Ad Designer</h3><div className="mt-3 flex flex-wrap gap-2" aria-label="Email starter presets"><button type="button" onClick={()=>applyPreset('poster')} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50">Poster + Clickable Hotspots</button><button type="button" onClick={()=>applyPreset('workshop')} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50">Workshop Invite + CTA Button</button><button type="button" onClick={()=>applyPreset('personal')} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50">Personal Note + Flyer</button></div><div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium">Campaign title<input value={title} onChange={(e)=>setTitle(e.target.value)} placeholder="2027 Term Early Bird Promo" className="mt-1 block w-full rounded-[10px] border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium">Sender Gmail<select value={sender} onChange={(e)=>setSender(e.target.value)} className="mt-1 block w-full rounded-[10px] border px-3 py-2 text-sm"><option>courseregistration.csda@gmail.com</option><option>horizonenrollments.csda@gmail.com</option></select></label>
        <label className="text-xs font-medium">Sender Display Name<input value={senderName} onChange={(e)=>setSenderName(e.target.value)} placeholder="e.g., Your CSDA 2027 is here" className="mt-1 block w-full rounded-[10px] border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium sm:col-span-2">Email subject<input value={subject} onChange={(e)=>{setSubject(e.target.value);setMissingFields((fields)=>fields.filter((field)=>field!=='Email Subject'))}} className={`mt-1 block w-full rounded-[10px] border px-3 py-2 text-sm ${missingFields.includes('Email Subject')?'border-rose-500 ring-1 ring-rose-300':''}`}/></label>
        <label className="text-xs font-medium sm:col-span-2">Headline<input value={headline} onChange={(e)=>setHeadline(e.target.value)} className="mt-1 block w-full rounded-[10px] border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium sm:col-span-2">Short body copy<textarea rows={4} value={bodyText} onChange={(e)=>setBodyText(e.target.value)} placeholder="Hi {name}, ..." className="mt-1 block w-full rounded-[10px] border px-3 py-2 text-sm"/></label>
        <label className="text-xs font-medium">Ad graphic (.webp, .png, or .jpg)<input type="file" accept="image/webp,image/png,image/jpeg,.webp,.png,.jpg,.jpeg" disabled={isLaunching||isCompressingImage} onChange={(e)=>void uploadImage(e.target.files?.[0])} className="mt-1 block w-full text-xs"/>{isCompressingImage&&<span className="mt-1 inline-block rounded-md bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-800">Compressing in your browser…</span>}{imageDataUrl&&<><span className="mt-1 inline-block rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800">✓ Ready (JPEG · {imageSizeKb} KB)</span><img src={imageDataUrl} alt="Compressed JPEG artwork thumbnail" className="mt-2 block max-h-48 max-w-full rounded-[10px] border border-slate-200 object-contain"/><button type="button" onClick={(event)=>{event.preventDefault();event.stopPropagation();setImageDataUrl('');setImageSizeKb(0);setImageGrid([])}} className="mt-2 rounded-[10px] border border-slate-300 px-2 py-1 text-xs">Remove</button></>}</label>

        <div id="banner-artwork-editor" tabIndex={-1} className="sm:col-span-2 rounded-[10px] border border-slate-200 p-3"><p className="text-xs font-semibold">Artwork Click Behavior</p><div className="mt-2 flex flex-wrap gap-3 text-xs">{([['none','No Image Link'],['whole','Whole-Image Link'],['hotspots','Multiple Clickable Hotspots']] as const).map(([value,label])=><label key={value} className="flex items-center gap-1"><input type="radio" name="imageLinkMode" checked={imageLinkMode===value} onChange={()=>setImageLinkMode(value)}/>{label}</label>)}</div>{imageLinkMode==='whole'&&<label className="mt-2 block text-xs">Image Click URL<input value={wholeImageUrl||destination} onChange={(e)=>setWholeImageUrl(e.target.value)} placeholder="https://example.com" className="mt-1 w-full rounded-[10px] border px-2 py-1.5"/></label>}{imageLinkMode==='hotspots'&&<><label className="mt-2 block text-xs">Background / Fallback URL (optional)<input value={fallbackImageUrl} onChange={(e)=>setFallbackImageUrl(e.target.value)} placeholder="Leave blank to keep other areas unlinked" className="mt-1 w-full rounded-[10px] border px-2 py-1.5"/></label><div className="mt-3 flex items-center justify-between"><button type="button" disabled={hotspots.length>=8} onClick={addHotspot} className="rounded-[10px] border px-2 py-1 text-xs disabled:opacity-40">+ Add Hotspot ({hotspots.length}/8)</button><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={hideHotspotOverlay} onChange={(e)=>setHideHotspotOverlay(e.target.checked)}/>Preview Invisible (Inbox View)</label></div></>}{imageUrl&&<div ref={artworkRef} onPointerMove={moveHotspot} onPointerUp={finishHotspotDrag} onPointerCancel={finishHotspotDrag} className="relative mt-3 select-none overflow-hidden rounded-[10px] border bg-slate-50"><img src={imageUrl} alt="Artwork with editable email link regions" draggable={false} className="block h-auto w-full"/>{imageLinkMode==='hotspots'&&hotspots.map((spot,index)=><div key={spot.id} title={`${spot.label}: ${spot.url||'Target URL required'}`} onPointerDown={(event)=>beginHotspotDrag(event,spot,'move')} onClick={()=>setSelectedHotspotId(spot.id)} className={`absolute touch-none ${hideHotspotOverlay?'border-transparent bg-transparent':'border-2 border-dashed bg-opacity-25'} ${['border-red-500 bg-red-300','border-blue-500 bg-blue-300','border-emerald-500 bg-emerald-300','border-purple-500 bg-purple-300','border-amber-500 bg-amber-300','border-pink-500 bg-pink-300','border-cyan-500 bg-cyan-300','border-lime-500 bg-lime-300'][index%8]} ${selectedHotspotId===spot.id?'ring-2 ring-white':''}`} style={{left:`${spot.xPct}%`,top:`${spot.yPct}%`,width:`${spot.wPct}%`,height:`${spot.hPct}%`}}><span className={`${hideHotspotOverlay?'hidden':''} absolute left-0 top-0 rounded-br bg-slate-950/75 px-1 text-[10px] text-white`}>#{index+1} {spot.label}</span><button type="button" aria-label={`Resize ${spot.label}`} onPointerDown={(event)=>beginHotspotDrag(event,spot,'resize')} className={`${hideHotspotOverlay?'hidden':''} absolute -bottom-1 -right-1 h-3 w-3 cursor-nwse-resize rounded-md border border-white bg-slate-900`}/></div>)}</div>}{imageLinkMode==='hotspots'&&<div className="mt-3 space-y-2">{hotspots.map((spot,index)=><div key={spot.id} className={`rounded-[10px] border p-2 ${selectedHotspotId===spot.id?'border-blue-400 bg-blue-50':'border-slate-200'}`}><div className="flex items-center gap-2"><button type="button" onClick={()=>setSelectedHotspotId(spot.id)} className="text-left text-xs font-semibold">#{index+1} · {spot.label||'Unnamed hotspot'}</button><span className="min-w-0 flex-1 truncate text-[10px] text-slate-500">{spot.url||'Target URL missing'}</span><button type="button" aria-label={`Delete ${spot.label}`} onClick={()=>{setHotspots((items)=>items.filter((item)=>item.id!==spot.id));if(selectedHotspotId===spot.id)setSelectedHotspotId('')}} className="text-rose-700">×</button></div>{selectedHotspotId===spot.id&&<div className="mt-2 grid gap-2 sm:grid-cols-2"><label className="text-[11px]">Target URL<input value={spot.url} onChange={(e)=>updateHotspot(spot.id,{url:e.target.value})} onBlur={(e)=>updateHotspot(spot.id,{url:normalizeHotspotUrl(e.target.value)})} placeholder="csda.edu.ph/enroll or https://example.com" className="mt-1 w-full rounded-[10px] border px-2 py-1.5 text-xs"/></label><label className="text-[11px]">Accessible Alt Label<input value={spot.label} onChange={(e)=>updateHotspot(spot.id,{label:e.target.value})} className="mt-1 w-full rounded-[10px] border px-2 py-1.5 text-xs"/></label></div>}</div>)}{!hotspots.length&&<p className="text-xs text-slate-500">Add a hotspot, then drag and resize it over the artwork.</p>}</div>}</div>
        <label className="text-xs font-medium sm:col-span-2">Live destination URL <span className="text-slate-500">(Optional)</span><input type="url" value={destination} onChange={(e)=>{setDestination(e.target.value);setMissingFields((fields)=>fields.filter((field)=>field!=='valid Destination URL'))}} onBlur={(e)=>{const normalized=normalizeHotspotUrl(e.target.value.trim());if(normalized!==e.target.value)setDestination(normalized)}} placeholder="https://csda-term2027.vercel.app/" className={`mt-1 block w-full rounded-[10px] border px-3 py-2 text-sm ${missingFields.includes('valid Destination URL')?'border-rose-500 ring-1 ring-rose-300':''}`}/></label>
        <label className="text-xs font-medium">CTA button text <span className="text-slate-500">(Optional)</span><input value={cta} onChange={(e)=>setCta(e.target.value)} placeholder="Learn More" className="mt-1 block w-full rounded-[10px] border px-3 py-2 text-sm"/></label>

      </div>
      <fieldset className={`mt-4 rounded-[10px] ${missingFields.includes('at least 1 CSV list with active recipients')?'border border-rose-400 p-2':''}`}><legend className="text-xs font-semibold">Target CSV Audiences</legend><div className="mt-2 max-h-36 space-y-2 overflow-auto">{audiences.map((audience)=><div key={audience.id} className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label={`Select ${audience.name}`} checked={selectedAudienceIds.includes(audience.id)} onChange={()=>void selectAudience(audience)}/><button type="button" onClick={()=>void inspectAudience(audience)} className="truncate text-left hover:text-blue-700 hover:underline">{audience.name}</button><span className="ml-auto text-xs text-slate-500">{audience.contact_count}</span></div>)}{!audiences.length&&<p className="text-xs text-slate-500">Save a CSV audience first.</p>}</div></fieldset><button type="button" onClick={()=>onTabChange('lists')} className="mt-2 text-xs text-blue-700 hover:underline">Manage / Upload CSVs →</button>
      <div className="mt-4 rounded-[10px] border border-blue-100 bg-blue-50 p-3 text-sm"><strong>Auto-Schedule · 70%/day</strong><p className="mt-1 text-xs text-slate-700">{eligibleCount} contacts ➔ sends {targetCount} on Day 1{eligibleCount>targetCount?`, remaining ${eligibleCount-targetCount} automatically on Day 2+`:' in 1 sweep today'} (max 450/day)</p></div>
      <div className="mt-4 flex flex-wrap gap-2">{editingCampaignId&&<div className="w-full rounded-[10px] border border-blue-200 bg-blue-50 p-3 text-sm font-semibold text-blue-950">Editing Existing Campaign · changes apply to this unsent campaign.</div>}{editingCampaignId&&<button type="button" disabled={isLaunching||isCompressingImage} onClick={()=>void saveDraftChanges()} className="rounded-[10px] border px-3 py-2 text-sm font-semibold">Save Draft Changes</button>}<button type="button" disabled={isLaunching||isCompressingImage} onClick={()=>void launch()} className="rounded-[10px] bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{isCompressingImage?'Compressing graphic...':editingCampaignId?'Update & Launch Campaign':'Publish & Launch Campaign'}</button>{editingCampaignId&&<button type="button" disabled={isLaunching} onClick={cancelCampaignEdit} className="rounded-[10px] border px-3 py-2 text-sm">Cancel Edit</button>}</div>{missingFields.length>0&&<p role="alert" className="mt-2 rounded-[10px] border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">Cannot launch yet: please add {missingFields.join(', ')}.</p>}{preflightOpen&&<div role="dialog" aria-modal="true" aria-labelledby="banner-preflight-title" className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4"><div className="my-auto w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl"><h3 id="banner-preflight-title" className="text-lg font-semibold">{requiredMissing.length===0?'Preflight · confirm optional omissions':'Preflight · resolve campaign issues'}</h3><p className="mt-1 text-sm text-slate-600">Fix blockers here without losing your draft; optional content can be omitted.</p><div className="mt-4 space-y-3">{!validSenders.includes(sender)&&<label className="block rounded-[10px] border border-rose-200 bg-rose-50 p-3 text-sm"><strong>Select Sender Gmail.</strong><select value={sender} onChange={(e)=>setSender(e.target.value)} className="mt-2 block w-full rounded-[10px] border p-2"><option value="">Choose sender</option><option>courseregistration.csda@gmail.com</option><option>horizonenrollments.csda@gmail.com</option></select></label>}{!subject.trim()&&<label className="block rounded-[10px] border border-rose-200 bg-rose-50 p-3 text-sm"><strong>Email subject is required.</strong><input value={subject} onChange={(e)=>setSubject(e.target.value)} placeholder="Type subject line" className="mt-2 block w-full rounded-[10px] border p-2"/></label>}{destination.trim()&&!isValidDestinationUrl(destination.trim())&&<label className="block rounded-[10px] border border-rose-200 bg-rose-50 p-3 text-sm"><strong>Destination URL must begin with http:// or https://.</strong><input value={destination} onChange={(e)=>setDestination(e.target.value)} placeholder="https://example.com" className="mt-2 block w-full rounded-[10px] border p-2"/></label>}{fallbackImageUrl.trim()&&!/^https?:\/\//i.test(fallbackImageUrl.trim())&&<label className="block rounded-[10px] border border-rose-200 bg-rose-50 p-3 text-sm"><strong>Fallback URL must be a valid http:// or https:// address.</strong><input value={fallbackImageUrl} onChange={(e)=>setFallbackImageUrl(e.target.value)} placeholder="https://example.com" className="mt-2 block w-full rounded-[10px] border p-2"/><button type="button" onClick={()=>setFallbackImageUrl('')} className="mt-2 text-xs underline">Clear optional fallback URL</button></label>}{(selectedAudienceIds.length<1||selectedValidRecipientCount<1)&&<div className="rounded-[10px] border border-rose-200 bg-rose-50 p-3 text-sm"><strong>Select a CSV audience with valid recipients.</strong><div className="mt-2 max-h-32 space-y-1 overflow-auto">{audiences.map((audience)=><label key={audience.id} className="flex items-center gap-2"><input type="checkbox" checked={selectedAudienceIds.includes(audience.id)} onChange={()=>void selectAudience(audience)}/>{audience.name} ({audience.contact_count})</label>)}</div></div>}{imageLinkMode==='hotspots'&&(!hasArtwork||!hasValidHotspotTarget)&&<div className="rounded-[10px] border border-rose-200 bg-rose-50 p-3 text-sm"><strong>{!hasArtwork?'Choose an image for hotspot links.':'Add a Target URL to at least one hotspot (domains are automatically prefixed with https://).'}</strong><p className="mt-1">Other hotspot URLs may be left blank; regions without a valid URL will not be linked.</p><button type="button" onClick={()=>{setPreflightOpen(false);document.getElementById('banner-artwork-editor')?.scrollIntoView({behavior:'smooth',block:'center'});document.getElementById('banner-artwork-editor')?.focus()}} className="mt-2 underline">Go to artwork controls</button></div>}{!headline.trim()&&<div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-sm">Headline is blank; it will be omitted.</div>}{!bodyText.trim()&&<div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-sm">Body Copy is blank; it will be omitted.</div>}{!cta.trim()&&<div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-sm">CTA Button Text is blank; the button will be hidden.</div>}{!cta.trim()&&!destination.trim()&&<div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-sm">CTA button and destination URL are blank; CTA button will be omitted.</div>}{cta.trim()&&!destination.trim()&&<div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-sm">Live destination URL is blank; CTA button will be omitted unless a URL is added.</div>}{!imageUrl&&<div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-sm">Ad Image is optional and currently absent.</div>}{!requiredMissing.length&&<div className="rounded-[10px] border border-emerald-200 bg-emerald-50 p-3 text-sm">All preflight checks passed.</div>}</div>{requiredMissing.length>0&&<p role="alert" className="mt-3 text-sm text-rose-700">Cannot launch yet: {requiredMissing.join(', ')}.</p>}{preflightError&&<p role="alert" className="mt-3 rounded-[10px] border-2 border-rose-300 bg-rose-50 p-4 text-sm font-semibold text-rose-900">{preflightError}</p>}<div className="mt-5 flex justify-end gap-2"><button type="button" onClick={()=>setPreflightOpen(false)} className="rounded-[10px] border px-3 py-2 text-sm">Close</button><button type="button" disabled={isLaunching||isCompressingImage||requiredMissing.length>0} onClick={()=>void executeCampaignLaunch()} className="rounded-[10px] bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{isCompressingImage?'Compressing graphic...':isLaunching?'Saving & dispatching…':requiredMissing.length===0?'Confirm & Launch Now':'Save Fixes & Launch Now'}</button></div></div></div>}
      </div>
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5"><article className="mt-3 rounded-[10px] border bg-slate-50 p-4 text-sm"><header className="mb-2 flex flex-wrap items-center justify-between gap-2"><div className="min-w-0 flex-1"><div className="mb-2 inline-flex rounded-md border border-slate-300 bg-white p-0.5" aria-label="Live preview width"><button type="button" aria-pressed={previewWidth===600} onClick={()=>setPreviewWidth(600)} className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${previewWidth===600?'bg-slate-900 text-white':'text-slate-600'}`}>Desktop · 600px</button><button type="button" aria-pressed={previewWidth===375} onClick={()=>setPreviewWidth(375)} className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${previewWidth===375?'bg-slate-900 text-white':'text-slate-600'}`}>Mobile · 375px</button></div><h4 className="font-semibold">Live Inbox Preview</h4><p className="text-xs font-semibold text-slate-700">{senderName.trim() || 'Cordillera School of Digital Arts'}</p><p className="text-[11px] text-slate-500">{sender}</p></div>{previewRecipients.length>0&&<div className="flex items-center gap-1 text-xs"><button type="button" aria-label="Previous preview recipient" onClick={()=>setPreviewRecipientIndex((index)=>(index-1+previewRecipients.length)%previewRecipients.length)} className="rounded-[10px] px-1">‹</button><span>{(previewRecipientIndex%previewRecipients.length)+1} of {previewRecipients.length}</span><button type="button" aria-label="Next preview recipient" onClick={()=>setPreviewRecipientIndex((index)=>(index+1)%previewRecipients.length)} className="rounded-[10px] px-1">›</button></div>}</header><div className="overflow-x-auto"><div style={{width:previewWidth,minWidth:previewWidth,margin:'0 auto'}}><p>Hi {activePreviewRecipient.name || 'Friend'},</p>{imageDataUrl&&<div className="relative my-3">{imageLinkMode==='whole'&&(/^https?:\/\//i.test((wholeImageUrl||destination).trim()))?<a href={wholeImageUrl||destination} target="_blank" rel="noreferrer"><img src={imageDataUrl} alt={headline||'Campaign ad preview'} className="block w-full rounded-[10px] border border-slate-200"/></a>:imageLinkMode==='hotspots'&&fallbackImageUrl?<a href={fallbackImageUrl} target="_blank" rel="noreferrer"><img src={imageDataUrl} alt={headline||'Campaign ad preview'} className="block w-full rounded-[10px] border border-slate-200"/></a>:<img src={imageDataUrl} alt={headline||'Campaign ad preview'} className="block w-full rounded-[10px] border border-slate-200"/>}{imageLinkMode==='hotspots'&&hotspots.map((spot,index)=><a key={spot.id} href={normalizeHotspotUrl(spot.url)||'#'} target="_blank" rel="noreferrer" title={`${spot.label}: ${spot.url||'Target URL required'}`} aria-label={spot.label} className={`absolute border-2 border-dashed ${hideHotspotOverlay?'border-transparent bg-transparent':'border-blue-500 bg-blue-400/20'} hover:bg-blue-500/30`} style={{left:`${spot.xPct}%`,top:`${spot.yPct}%`,width:`${spot.wPct}%`,height:`${spot.hPct}%`}}><span className={`${hideHotspotOverlay?'hidden':''} rounded-br bg-slate-950/70 px-1 text-[10px] text-white`}>#{index+1} {spot.label}</span></a>)}</div>}{headline.trim()&&<h2 className="my-3 text-xl font-bold">{headline}</h2>}{bodyText.trim()&&<p className="whitespace-pre-wrap">{bodyText.replace(/\{name\}/gi,activePreviewRecipient.name||'Friend')}</p>}{cta.trim()&&destination.trim()&&isValidDestinationUrl(destination.trim())&&<a href={destination.trim()} className="mt-4 inline-block rounded-[10px] bg-blue-900 px-4 py-2 font-semibold text-white">{cta.trim()}</a>}<p className="mt-5 text-xs text-slate-500">CSDA announcements · Unsubscribe</p></div></div></article>
      </div>
      {message&&<p role="status" className="xl:col-span-2 text-sm text-slate-700">{message}</p>}
    </div>
    <div className={`${activeTab === 'lists' ? 'hidden md:grid' : 'hidden'} grid-cols-1 gap-6 lg:grid-cols-2`}>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="text-base font-semibold text-slate-900">Campaigns</h3>
        <div className="mt-3 divide-y divide-slate-100">
          {campaigns.map((campaign) => {
            const statusLabel = campaign.status === 'completed' ? 'Completed' : campaign.status === 'failed' ? 'Failed' : ['sending','preparing'].includes(campaign.status) ? 'Active' : campaign.status === 'paused' ? 'Paused' : 'Archived';
            const statusClass = statusLabel === 'Completed' ? 'bg-emerald-100 text-emerald-800' : statusLabel === 'Active' ? 'bg-blue-100 text-blue-800' : statusLabel === 'Failed' ? 'bg-rose-100 text-rose-800' : statusLabel === 'Paused' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700';
            return <article key={campaign.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1"><button type="button" onClick={() => applyCampaign(campaign)} className="block max-w-full truncate text-left text-sm font-semibold text-slate-900 hover:underline">{campaign.title}</button><span className={`mt-1 inline-flex rounded-md px-2 py-0.5 text-[10px] font-semibold ${statusClass}`}>{statusLabel}</span>{campaign.status === 'failed' && <p className="mt-1 text-[11px] leading-4 text-rose-700">{campaign.sent_count || 0}/{campaign.total_recipients || 0} sent{campaign.error_reason ? ` · ${campaign.error_reason}` : ''}</p>}</div>
              <div className="flex shrink-0 flex-wrap gap-1.5">
                {campaign.status !== 'completed' && <button type="button" disabled={['preparing','sending'].includes(campaign.status)} onClick={() => void toggleCampaignArchive(campaign)} className="rounded-md border px-2 py-1 text-xs disabled:opacity-40">{campaign.status === 'archived' ? 'Unarchive' : 'Archive'}</button>}
                <button type="button" onClick={() => duplicateCampaign(campaign)} className="rounded-md border px-2 py-1 text-xs">Duplicate</button>
                {confirmCampaignId === campaign.id ? <><button type="button" onClick={async()=>{const response=await fetch(`/api/banner-campaigns?id=${encodeURIComponent(campaign.id)}`,{method:'DELETE'});if(response.ok){setCampaigns((items)=>items.filter((item)=>item.id!==campaign.id));setConfirmCampaignId('');await load()}else setMessage('Could not delete campaign.')}} className="rounded-md bg-rose-700 px-2 py-1 text-xs text-white">Confirm</button><button type="button" onClick={()=>setConfirmCampaignId('')} className="rounded-md border px-2 py-1 text-xs">Cancel</button></> : <button type="button" disabled={campaign.status==='sending'||campaign.status==='preparing'} onClick={()=>setConfirmCampaignId(campaign.id)} className="rounded-md border border-rose-200 px-2 py-1 text-xs text-rose-700 disabled:opacity-40">Delete</button>}
              </div>
            </article>;
          })}
          {!campaigns.length && <p className="py-3 text-sm text-slate-500">No campaigns yet.</p>}
        </div>
      </section>
      <section className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="text-base font-semibold text-slate-900">Upload New CSV</h3><p className="mt-1 text-sm text-slate-600">Import an isolated audience list for Banner campaigns.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><input aria-label="Audience name" value={audienceName} onChange={(event) => setAudienceName(event.target.value)} placeholder="Audience name" className="min-w-0 rounded-[10px] border border-slate-300 px-3 py-2 text-sm"/><label className="flex min-w-0 cursor-pointer items-center rounded-[10px] border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600"><span className="truncate">{fileName || 'Choose or drop a CSV file'}</span><input type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => void readFile(event.target.files?.[0])}/></label><button type="button" disabled={!audienceName.trim()||!fileName||busy} onClick={()=>void save()} className="rounded-[10px] bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{busy?'Saving…':'Upload CSV'}</button></div>
          {contacts.length>0&&<p className="mt-3 text-xs text-slate-600">{contacts.length} valid · {skipped} skipped</p>}{message&&<p role="status" className="mt-3 text-sm text-slate-700">{message}</p>}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="text-base font-semibold text-slate-900">CSV Audiences</h3><div className="mt-3 divide-y divide-slate-100">
          {audiences.map((audience)=><article key={audience.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"><div className="min-w-0"><button type="button" onClick={()=>void inspectAudience(audience)} className="block max-w-full truncate text-left text-sm font-semibold text-slate-900 hover:underline">{audience.name}</button><p className="mt-1 text-xs text-slate-500">{audience.contact_count} valid · {audience.skipped_count||0} skipped · {safeDateFormat(audience.created_at)}</p></div>{confirmId===audience.id?<span className="flex gap-1"><button type="button" onClick={()=>void deleteAudience(audience.id)} className="rounded-md bg-rose-700 px-2 py-1 text-xs text-white">Confirm</button><button type="button" onClick={()=>setConfirmId('')} className="rounded-md border px-2 py-1 text-xs">Cancel</button></span>:<button type="button" onClick={()=>setConfirmId(audience.id)} className="shrink-0 rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700">Delete CSV</button>}</article>)}
          {!audiences.length&&<p className="py-3 text-sm text-slate-500">No CSV audiences uploaded.</p>}
        </div></div>
      </section>
    </div>
    {csvInspect&&<div role="dialog" aria-modal="true" aria-labelledby="csv-inspect-title" className="fixed inset-0 z-[210] flex items-center justify-center bg-slate-950/50 p-4"><section className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl bg-white p-5 shadow-2xl"><header className="flex items-start justify-between gap-3"><div><h2 id="csv-inspect-title" className="text-lg font-semibold">{csvInspect.name}</h2><p className="mt-1 text-xs text-slate-600">{csvInspect.valid_row_count??csvInspect.contact_count} valid rows · {csvInspect.skipped_count||0} invalid/skipped · Columns: {(csvInspect.detected_columns||[]).join(', ')||'Not recorded'}</p></div><button type="button" onClick={()=>setCsvInspect(null)} className="rounded-[10px] border px-3 py-1.5 text-sm">Close</button></header><input value={csvSearch} onChange={(e)=>setCsvSearch(e.target.value)} placeholder="Search name, email, or status" className="mt-4 rounded-[10px] border px-3 py-2 text-sm"/><div className="mt-3 flex-1 overflow-auto rounded-[10px] border"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-slate-100"><tr><th className="p-2">Name</th><th className="p-2">Email</th><th className="p-2">Status</th></tr></thead><tbody>{csvRows.filter((row)=>`${row.name} ${row.email} ${row.status}`.toLowerCase().includes(csvSearch.toLowerCase())).map((row,index)=><tr key={`${row.email}-${index}`} className="border-t"><td className="p-2">{row.name}</td><td className="p-2">{row.email}</td><td className="p-2">{row.status}</td></tr>)}</tbody></table>{!csvRows.length&&<p className="p-5 text-sm text-slate-500">Loading stored contacts…</p>}</div><div className="mt-4 flex justify-end gap-2"><button type="button" onClick={()=>setCsvInspect(null)} className="rounded-[10px] border px-3 py-2 text-sm">Close</button><button type="button" onClick={()=>void selectAudience(csvInspect)} className={`rounded-[10px] px-3 py-2 text-sm font-semibold text-white ${selectedAudienceIds.includes(csvInspect.id)?'bg-rose-700':'bg-slate-900'}`}>{selectedAudienceIds.includes(csvInspect.id)?'Remove from Current Campaign':'Select for Current Campaign'}</button></div></section></div>}
    <div className="md:hidden rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">Email Blast Studio is locked on mobile phones. Open The Terminal on a Tablet or Desktop to upload CSV lists or launch campaigns.</div>

  </section>;
}
