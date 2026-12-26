'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import type { CarouselRatio } from '@/lib/socialPostCarousel';

type FormState = 'Idle' | 'Submitting' | 'Success_MessengerHandoff' | 'Success_Standard' | 'ValidationError' | 'NetworkError';
type PreferredReplyChannel = 'Messenger' | 'Call / SMS' | 'WhatsApp / Viber' | 'Email';
const PREFERRED_CHANNELS: PreferredReplyChannel[] = ['Messenger', 'Call / SMS', 'WhatsApp / Viber', 'Email'];
const CSDA_MESSENGER_HANDLE = process.env.NEXT_PUBLIC_CSDA_MESSENGER_HANDLE || 'CordilleraSchoolofDigitalArts';
const CSDA_MESSENGER_URL = `https://m.me/${encodeURIComponent(CSDA_MESSENGER_HANDLE)}`;

export function beginInquirySubmission(lock: { current: boolean }) {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

export function buildMessengerHandoffUrl(reference: string, question: string) {
  const cleanQuestion = question.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  const summary = `Reference ID: ${reference}\nQuestion: ${cleanQuestion}`;
  return `${CSDA_MESSENGER_URL}?ref=${encodeURIComponent(reference)}&text=${encodeURIComponent(summary)}`;
}

function cleanSocialSource(value: string) {
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export default function InquiryForm({ program, channels: initialChannels, carousel }: { program: string; channels: string; carousel?: { slide: number; total: number; ratio: CarouselRatio } }) {
  const [state, setState] = useState<FormState>('Idle');
  const [message, setMessage] = useState('');
  const [channel, setChannel] = useState(initialChannels || 'facebook');
  const [poster, setPoster] = useState('');
  const [preferredChannel, setPreferredChannel] = useState<PreferredReplyChannel>('Messenger');
  const [messengerHandle, setMessengerHandle] = useState('');
  const [socialSource, setSocialSource] = useState('Direct');
  const [messengerHandoffUrl, setMessengerHandoffUrl] = useState('');
  const submitting = useRef(false);
  const pendingReference = useRef('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const allowlist = ['facebook', 'instagram', 'tiktok', 'messenger'];
    const values = (params.get('channels') || params.get('channel') || initialChannels || 'facebook').split(',').map(value => value.trim().toLowerCase()).filter(value => allowlist.includes(value));
    setChannel([...new Set(values)].join(',') || 'facebook');
    setPoster(params.get('poster')?.trim() || params.get('img')?.trim() || '');
    const requestedSource = cleanSocialSource(params.get('source') || '');
    const referrer = document.referrer.toLowerCase();
    setSocialSource(requestedSource || (referrer.includes('facebook.com') ? 'Facebook' : 'Direct'));
  }, [initialChannels]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!beginInquirySubmission(submitting)) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const fullName = String(data.get('fullName') || '').trim();
    const email = String(data.get('email') || '').trim().toLowerCase();
    const phone = String(data.get('phone') || '').trim();
    const question = String(data.get('question') || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
    const cleanHandle = messengerHandle.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!fullName || (!email && !phone) || !question) {
      submitting.current = false;
      setState('ValidationError');
      setMessage(!fullName ? 'Enter your full name.' : !email && !phone ? 'Enter a mobile number or email address.' : 'Tell us what you would like to know.');
      return;
    }
    if (preferredChannel === 'Email' && !email) {
      submitting.current = false;
      setState('ValidationError');
      setMessage('Enter an email address for your preferred reply channel.');
      return;
    }
    if ((preferredChannel === 'Call / SMS' || preferredChannel === 'WhatsApp / Viber') && !phone) {
      submitting.current = false;
      setState('ValidationError');
      setMessage('Enter a mobile number for your preferred reply channel.');
      return;
    }
    setState('Submitting');
    setMessage('Sending your inquiry…');
    if (!pendingReference.current) {
      const bytes = crypto.getRandomValues(new Uint8Array(4));
      pendingReference.current = `CSDA-2027-${Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    }
    const reference = pendingReference.current;
    const handoffUrl = preferredChannel === 'Messenger' ? buildMessengerHandoffUrl(reference, question) : '';
    setMessengerHandoffUrl(handoffUrl);
    const handoffWindow = handoffUrl ? window.open('about:blank', '_blank') : null;
    if (handoffWindow) handoffWindow.opener = null;
    try {
      const response = await fetch('/api/inquire', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          question,
          channel,
          poster,
          program,
          reference,
          preferredChannel,
          channelDetail: preferredChannel === 'Messenger' ? cleanHandle : preferredChannel === 'Email' ? email : phone,
          socialSource,
          ...(carousel ? { slide: carousel.slide, total: carousel.total, ratio: carousel.ratio } : {}),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        handoffWindow?.close();
        setState('ValidationError');
        setMessage(result.error || 'Please check your details and try again.');
        return;
      }
      if (handoffWindow && handoffUrl) handoffWindow.location.href = handoffUrl;
      form.reset();
      setMessengerHandle('');
      setState(preferredChannel === 'Messenger' ? 'Success_MessengerHandoff' : 'Success_Standard');
      setMessage(preferredChannel === 'Messenger' ? `Inquiry saved · ${reference}. Continue in Messenger to reach the CSDA Page Inbox.` : `Thank you! Your inquiry was sent to our team. Reference: ${reference}.`);
      pendingReference.current = '';
    } catch {
      handoffWindow?.close();
      setState('NetworkError');
      setMessage('Unable to send your inquiry. Check your connection and try again.');
    } finally {
      submitting.current = false;
    }
  }

  const fieldClass = 'mt-1.5 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-white px-4 py-3 text-base text-[#0D2B3E] outline-none transition focus:border-[#0F5C6E] focus:ring-2 focus:ring-[#0F5C6E]/20';
  const success = state === 'Success_MessengerHandoff' || state === 'Success_Standard';
  return (
    <form onSubmit={submit} noValidate className="w-full rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-[0_12px_36px_rgba(13,43,62,.08)] sm:p-8">
      <fieldset className="mb-5">
        <legend className="text-sm font-semibold text-[#0D2B3E]">Preferred Reply Channel</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {PREFERRED_CHANNELS.map(option => (
            <label key={option} className={`flex min-h-[44px] cursor-pointer items-center justify-center rounded-[10px] border px-3 py-2 text-center text-sm font-semibold transition ${preferredChannel === option ? 'border-[#0F5C6E] bg-[#0F5C6E] text-white' : 'border-[#CBD5E1] bg-[#F4F8FA] text-[#0D2B3E] hover:bg-white'}`}>
              <input type="radio" name="preferredChannel" value={option} checked={preferredChannel === option} onChange={() => setPreferredChannel(option)} className="sr-only" />
              {option}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block text-sm font-semibold text-[#0D2B3E]">Full Name <span className="text-[#B91C1C]">*</span>
        <input name="fullName" autoComplete="name" required maxLength={160} className={fieldClass} placeholder="Your name" />
      </label>
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-[#0D2B3E]">Mobile Number
          <input name="phone" type="tel" autoComplete="tel" maxLength={40} className={fieldClass} placeholder="09XX XXX XXXX" />
        </label>
        <label className="block text-sm font-semibold text-[#0D2B3E]">Email Address
          <input name="email" type="email" autoComplete="email" maxLength={254} className={fieldClass} placeholder="you@example.com" />
        </label>
      </div>
      <p className="mt-2 text-xs leading-5 text-[#475569]">Provide at least one: mobile number or email address.</p>
      <label className="mt-5 block text-sm font-semibold text-[#0D2B3E]">Question / Course Interest <span className="text-[#B91C1C]">*</span>
        <textarea name="question" required maxLength={3000} rows={4} className={`${fieldClass} resize-y`} placeholder="What would you like to know?" />
      </label>
      {preferredChannel === 'Messenger' && <>
        <button type="submit" disabled={state === 'Submitting'} className="mt-5 min-h-[44px] w-full rounded-[10px] bg-[#0F5C6E] px-5 py-3 text-base font-bold text-white transition hover:bg-[#0D2B3E] focus:outline-none focus:ring-2 focus:ring-[#0F5C6E] focus:ring-offset-2 disabled:cursor-wait disabled:opacity-60">
          {state === 'Submitting' ? 'Saving inquiry…' : 'Continue in Messenger (Fastest)'}
        </button>
        <label className="mt-4 block text-sm font-semibold text-[#0D2B3E]">Facebook Name or m.me/username <span className="font-normal text-[#475569]">(optional)</span>
          <input name="messengerHandle" value={messengerHandle} onChange={event => setMessengerHandle(event.target.value)} autoComplete="off" maxLength={160} className={fieldClass} placeholder="Your Facebook name or m.me/username" />
        </label>
      </>}
      {preferredChannel !== 'Messenger' && <button type="submit" disabled={state === 'Submitting'} className="mt-6 min-h-[44px] w-full rounded-[10px] bg-[#0F5C6E] px-5 py-3 text-base font-bold text-white transition hover:bg-[#0D2B3E] focus:outline-none focus:ring-2 focus:ring-[#0F5C6E] focus:ring-offset-2 disabled:cursor-wait disabled:opacity-60">
        {state === 'Submitting' ? 'Sending…' : state === 'Success_Standard' ? 'Send another inquiry' : 'Send Inquiry'}
      </button>}
      {message && <div role={success ? 'status' : 'alert'} aria-live="polite" className={`mt-4 rounded-[10px] border px-4 py-3 text-sm leading-6 ${success ? 'border-emerald-200 bg-[#F4F8FA] text-[#0D2B3E]' : state === 'Submitting' ? 'border-[#CBD5E1] bg-[#F4F8FA] text-[#475569]' : 'border-red-200 bg-red-50 text-[#B91C1C]'}`}>
        <p>{message}</p>
        {state === 'Success_MessengerHandoff' && messengerHandoffUrl && <a href={messengerHandoffUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0F5C6E] px-4 py-2 font-semibold text-[#0F5C6E]">Open Messenger</a>}
      </div>}
      <input type="hidden" name="channel" value={channel} />
      <input type="hidden" name="poster" value={poster} />
      <input type="hidden" name="program" value={program} />
    </form>
  );
}
