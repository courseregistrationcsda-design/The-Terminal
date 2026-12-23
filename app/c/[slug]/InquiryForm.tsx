'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';

type FormState = 'Idle' | 'Submitting' | 'Success' | 'ValidationError' | 'NetworkTimeout';

export default function InquiryForm({ program, channels: initialChannels }: { program: string; channels: string }) {
  const [state, setState] = useState<FormState>('Idle');
  const [message, setMessage] = useState('');
  const [channel, setChannel] = useState(initialChannels || 'facebook');
  const [poster, setPoster] = useState('');
  const submitting = useRef(false);
  const pendingReference = useRef('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const allowlist = ['facebook', 'instagram', 'tiktok', 'messenger'];
    const values = (params.get('channels') || params.get('channel') || initialChannels || 'facebook').split(',').map(value => value.trim().toLowerCase()).filter(value => allowlist.includes(value));
    setChannel([...new Set(values)].join(',') || 'facebook');
    setPoster(params.get('poster')?.trim() || params.get('img')?.trim() || '');
  }, [initialChannels]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const fullName = String(data.get('fullName') || '').trim();
    const email = String(data.get('email') || '').trim();
    const phone = String(data.get('phone') || '').trim();
    const question = String(data.get('question') || '').trim();
    if (!fullName || (!email && !phone) || !question) {
      setState('ValidationError');
      setMessage(!fullName ? 'Enter your full name.' : !email && !phone ? 'Enter a mobile number or email address.' : 'Tell us what you would like to know.');
      return;
    }
    submitting.current = true;
    setState('Submitting');
    setMessage('Sending your inquiry…');
    if (!pendingReference.current) {
      const bytes = crypto.getRandomValues(new Uint8Array(4));
      pendingReference.current = `CSDA-2027-${Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch('/api/inquire', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ fullName, email, phone, question, channel, poster, program, reference: pendingReference.current }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setState('ValidationError');
        setMessage(result.error || 'Please check your details and try again.');
        return;
      }
      setState('Success');
      setMessage('Thank you! Your inquiry has been sent to our team.');
      pendingReference.current = '';
      form.reset();
    } catch (error) {
      setState('NetworkTimeout');
      setMessage(error instanceof DOMException && error.name === 'AbortError' ? 'The request took too long. Please try again.' : 'Unable to send your inquiry. Check your connection and try again.');
    } finally {
      window.clearTimeout(timeout);
      submitting.current = false;
    }
  }

  const fieldClass = 'mt-1.5 min-h-12 w-full rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-base text-[#1E293B] outline-none transition focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20';
  return (
    <form onSubmit={submit} noValidate className="w-full rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-[0_12px_36px_rgba(30,41,59,.08)] sm:p-8">
      <label className="block text-sm font-semibold text-[#1E293B]">Full Name <span className="text-[#B91C1C]">*</span>
        <input name="fullName" autoComplete="name" required maxLength={160} className={fieldClass} placeholder="Your name" />
      </label>
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-[#1E293B]">Mobile Number
          <input name="phone" type="tel" autoComplete="tel" maxLength={40} className={fieldClass} placeholder="09XX XXX XXXX" />
        </label>
        <label className="block text-sm font-semibold text-[#1E293B]">Email Address
          <input name="email" type="email" autoComplete="email" maxLength={254} className={fieldClass} placeholder="you@example.com" />
        </label>
      </div>
      <p className="mt-2 text-xs leading-5 text-[#475569]">Provide at least one: mobile number or email address.</p>
      <label className="mt-5 block text-sm font-semibold text-[#1E293B]">Question / Course Interest <span className="text-[#B91C1C]">*</span>
        <textarea name="question" required maxLength={3000} rows={4} className={`${fieldClass} resize-y`} placeholder="What would you like to know?" />
      </label>
      {message && <p role={state === 'Success' ? 'status' : 'alert'} aria-live="polite" className={`mt-4 rounded-xl border px-4 py-3 text-sm leading-6 ${state === 'Success' ? 'border-green-200 bg-green-50 text-[#15803D]' : state === 'Submitting' ? 'border-[#E2E8F0] bg-[#FAF9F6] text-[#475569]' : 'border-red-200 bg-red-50 text-[#B91C1C]'}`}>{message}</p>}
      <button type="submit" disabled={state === 'Submitting'} className="mt-6 min-h-12 w-full rounded-xl bg-[#0F766E] px-5 py-3 text-base font-bold text-white transition hover:bg-[#115E59] focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:ring-offset-2 disabled:cursor-wait disabled:opacity-60">
        {state === 'Submitting' ? 'Sending…' : state === 'Success' ? 'Send another inquiry' : 'Send Inquiry'}
      </button>
      <input type="hidden" name="channel" value={channel} />
      <input type="hidden" name="poster" value={poster} />
      <input type="hidden" name="program" value={program} />
    </form>
  );
}
