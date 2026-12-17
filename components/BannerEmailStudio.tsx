'use client';

import { useCallback, useEffect, useState } from 'react';
type Audience = { id: string; name: string; description?: string | null; contact_count: number; created_at: string };
type Contact = { name: string; email: string };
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

export default function BannerEmailStudio() {
  const [audiences, setAudiences] = useState<Audience[]>([]);
  const [audienceName, setAudienceName] = useState('');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState('');
  const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    try { const response = await fetch('/api/banner-audiences'); const result = await response.json(); if (response.ok) setAudiences(result.audiences || []); } catch { /* keep current view */ }
  }, []);
  useEffect(() => { void load(); }, [load]);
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
  return <section className="space-y-5">
    <div className="hidden rounded-xl border border-slate-200 bg-white p-5 md:block"><h3 className="text-base font-semibold text-slate-900">Step 1: CSV Audience Lists</h3><p className="mt-1 text-sm text-slate-600">Import isolated email audiences for The Banner campaigns.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><input aria-label="Audience name" value={audienceName} onChange={(event) => setAudienceName(event.target.value)} placeholder="Audience name (e.g., 2026 Workshop Leads)" className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"/><label className="flex min-w-0 cursor-pointer items-center rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600"><span className="truncate">{fileName || 'Choose or drop a CSV file'}</span><input type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => void readFile(event.target.files?.[0])} /></label><button type="button" disabled={!audienceName.trim() || !contacts.length || busy} onClick={() => void save()} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Save Audience List'}</button></div>
      {contacts.length > 0 && <><div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-600"><span>{contacts.length} valid rows</span><span>{skipped} duplicate/invalid rows skipped</span></div><div className="mt-3 overflow-x-auto rounded-lg border"><table className="w-full min-w-[420px] text-left text-sm"><thead className="bg-slate-50"><tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Email</th></tr></thead><tbody>{contacts.slice(0, 5).map((contact, index) => <tr key={`${contact.email}-${index}`} className="border-t"><td className="px-3 py-2">{contact.name}</td><td className="px-3 py-2">{contact.email}</td></tr>)}</tbody></table></div></>}
      {message && <p role="status" className="mt-3 text-sm text-slate-700">{message}</p>}
    </div>
    <div className="md:hidden rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">Email Blast Studio is locked on mobile phones. Open The Terminal on a Tablet or Desktop to upload CSV lists or launch campaigns.</div>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{audiences.map((audience) => <article key={audience.id} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h4 className="truncate font-semibold text-slate-900">{audience.name}</h4><p className="mt-1 text-xs text-slate-500">{audience.contact_count} contacts · {new Date(audience.created_at).toLocaleDateString()}</p></div>{confirmId === audience.id ? <span className="flex shrink-0 gap-1"><button type="button" onClick={() => void deleteAudience(audience.id)} className="rounded-md bg-rose-700 px-2 py-1 text-xs text-white">Confirm</button><button type="button" onClick={() => setConfirmId('')} className="rounded-md border px-2 py-1 text-xs">Cancel</button></span> : <button type="button" onClick={() => setConfirmId(audience.id)} className="hidden shrink-0 rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 md:inline-flex">Delete List</button>}</div></article>)}</div>
  </section>;
}
