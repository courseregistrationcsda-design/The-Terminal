"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Textarea } from '@/components/ui/Textarea';

type ContactVariant = 'form' | 'channels' | 'offices';
export type ContactFormValues = { name: string; email: string; topic: string; message: string };
export type ContactChannel = { id: string; label: string; value: string; detail?: string; description?: string };
export type ContactOffice = { name: string; address: string; timeZone?: string; openHour?: number; closeHour?: number; description?: string };
export type ContactSectionProps = {
  variant?: ContactVariant;
  title?: string;
  description?: string;
  topics?: readonly string[];
  onSubmit?: (values: ContactFormValues) => void | Promise<void>;
  channels?: readonly ContactChannel[];
  channel?: string;
  defaultChannel?: string;
  onChannelChange?: (channel: string) => void;
  offices?: readonly ContactOffice[];
  className?: string;
};

const defaultTopics = ['General question', 'Technical support', 'Account access'];
const contactStyles = `
.ui-contact-section{--contact-ink:#0D2B3E;--contact-accent:#0F5C6E;--contact-border:#E2E8F0;container-type:inline-size;container-name:contactSection;min-width:0;color:var(--contact-ink);color-scheme:light;font-family:inherit}
.ui-contact-card{min-width:0;padding:clamp(16px,3cqi,26px);border:1px solid var(--contact-border);border-radius:16px;background:#FFFFFF;box-shadow:0 8px 24px rgba(15,43,62,.06)}
.ui-contact-heading{margin:0;color:#0D2B3E;font-size:19px;font-weight:700;line-height:1.3;letter-spacing:-.015em}
.ui-contact-description{margin:7px 0 0;color:#475569;font-size:13px;line-height:1.6}
.ui-contact-form{display:grid;gap:17px;margin-top:20px}
.ui-contact-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.ui-contact-label{display:grid;gap:6px;min-width:0;color:#0D2B3E;font-size:12px;font-weight:650;line-height:1.4}
.ui-contact-input,.ui-contact-select{width:100%;min-height:44px;padding:9px 11px;border:1px solid #CBD5E1;border-radius:10px;outline:0;background:#FFFFFF;color:#0D2B3E;font-family:inherit;font-size:14px;font-weight:400;line-height:1.4;transition:border-color .16s ease,box-shadow .16s ease}
.ui-contact-input::placeholder{color:#94A3B8}
.ui-contact-input:focus,.ui-contact-select:focus{border-color:#0F5C6E;box-shadow:0 0 0 3px rgba(15,92,110,.14)}
.ui-contact-topic-group{display:grid;min-width:0;gap:8px;margin:0;padding:0;border:0}
.ui-contact-legend{margin:0 0 2px;padding:0;color:#0D2B3E;font-size:12px;font-weight:650}
.ui-contact-topic-list{display:flex;flex-wrap:wrap;gap:8px}
.ui-contact-topic{display:inline-flex;min-height:44px;align-items:center;justify-content:center;padding:8px 13px;border:1px solid #CBD5E1;border-radius:10px;background:#FFFFFF;color:#334155;font-family:inherit;font-size:12px;font-weight:600;line-height:1.3;cursor:pointer;transition:background-color .16s ease,border-color .16s ease,color .16s ease,transform .16s ease}
.ui-contact-topic:hover{border-color:#0F5C6E;color:#0F5C6E}
.ui-contact-topic[aria-checked="true"]{border-color:#0F5C6E;background:#0F5C6E;color:#FFFFFF}
.ui-contact-topic:focus-visible,.ui-contact-button:focus-visible,.ui-contact-channel:focus-visible{outline:3px solid rgba(15,92,110,.28);outline-offset:2px}
.ui-contact-error{margin:0;padding:11px 13px;border:1px solid #FECACA;border-radius:16px;background:#FEF2F2;color:#991B1B;font-size:13px;line-height:1.5}
.ui-contact-submit{display:inline-flex;min-width:150px;min-height:48px;align-items:center;justify-content:center;gap:8px;padding:11px 18px;border:1px solid #0F5C6E;border-radius:10px;background:#0F5C6E;color:#FFFFFF;font-family:inherit;font-size:14px;font-weight:650;line-height:1.2;cursor:pointer;transition:background-color .18s ease,border-color .18s ease,transform .18s ease,box-shadow .18s ease}
.ui-contact-submit:hover:not(:disabled){border-color:#0D4C5B;background:#0D4C5B;box-shadow:0 5px 14px rgba(15,92,110,.2)}
.ui-contact-submit:active:not(:disabled){transform:translateY(1px)}
.ui-contact-submit:disabled{opacity:.6;cursor:wait}
.ui-contact-morph{display:grid;margin-top:20px}
.ui-contact-form-panel,.ui-contact-confirmation{grid-area:1/1;transition:opacity .22s ease,transform .22s ease}
.ui-contact-form-panel[data-hidden="true"]{visibility:hidden;opacity:0;transform:translateY(-8px) scale(.985);pointer-events:none}
.ui-contact-confirmation{display:grid;align-content:center;justify-items:start;gap:10px;min-height:235px;padding:22px;border:1px solid #BBF7D0;border-radius:16px;background:#F0FDF4;opacity:0;transform:translateY(8px) scale(.985);pointer-events:none}
.ui-contact-confirmation[data-visible="true"]{opacity:1;transform:translateY(0) scale(1);pointer-events:auto}
.ui-contact-confirm-icon{display:grid;width:40px;height:40px;place-items:center;border-radius:50%;background:#DCFCE7;color:#166534;font-size:18px;font-weight:700}
.ui-contact-confirmation h3{margin:0;color:#14532D;font-size:18px;font-weight:700}
.ui-contact-confirmation p{margin:0;color:#166534;font-size:13px;line-height:1.6}
.ui-contact-another{min-height:44px;margin-top:4px;padding:9px 13px;border:1px solid #15803D;border-radius:10px;background:#FFFFFF;color:#166534;font-family:inherit;font-size:13px;font-weight:650;line-height:1.25;cursor:pointer}
.ui-contact-channels-layout{display:grid;grid-template-columns:minmax(170px,.8fr) minmax(0,1.4fr);gap:16px;margin-top:20px}
.ui-contact-channel-list{display:grid;align-content:start;gap:7px}
.ui-contact-channel{min-height:48px;padding:10px 12px;border:1px solid var(--contact-border);border-radius:10px;background:#FFFFFF;color:#334155;text-align:left;font-family:inherit;font-size:13px;font-weight:600;line-height:1.4;cursor:pointer}
.ui-contact-channel[aria-pressed="true"]{border-color:#0F5C6E;background:#F0F9FA;color:#0D2B3E}
.ui-contact-channel-pane{display:flex;min-width:0;flex-direction:column;align-items:flex-start;justify-content:center;gap:11px;padding:18px;border:1px solid var(--contact-border);border-radius:16px;background:#F8FAFC}
.ui-contact-channel-pane h3{margin:0;color:#0D2B3E;font-size:16px;font-weight:700}
.ui-contact-channel-value{max-width:100%;overflow-wrap:anywhere;color:#0F5C6E;font-size:15px;font-weight:650}
.ui-contact-detail{margin:0;color:#475569;font-size:13px;line-height:1.6;overflow-wrap:anywhere}
.ui-contact-copy{display:inline-flex;min-height:44px;align-items:center;justify-content:center;padding:9px 14px;border:1px solid #0F5C6E;border-radius:10px;background:#0F5C6E;color:#FFFFFF;font-family:inherit;font-size:13px;font-weight:650;line-height:1.2;cursor:pointer}
.ui-contact-copy:disabled{opacity:.65;cursor:wait}
.ui-contact-copy-status{min-height:18px;margin:0;color:#475569;font-size:12px}
.ui-contact-offices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:20px}
.ui-contact-office{min-width:0;padding:15px;border:1px solid var(--contact-border);border-radius:16px;background:#FFFFFF}
.ui-contact-office-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.ui-contact-office h3{margin:0;color:#0D2B3E;font-size:14px;font-weight:700}
.ui-contact-office p{margin:7px 0 0;color:#475569;font-size:12px;line-height:1.55;overflow-wrap:anywhere}
.ui-contact-time{margin-top:12px;color:#0D2B3E;font-size:13px;font-variant-numeric:tabular-nums;font-weight:650}
.ui-contact-open{flex:0 0 auto;padding:4px 9px;border:1px solid #BBF7D0;border-radius:6px;background:#F0FDF4;color:#166534;font-size:10px;font-weight:700;white-space:nowrap}
.ui-contact-closed{border-color:#E2E8F0;background:#F1F5F9;color:#475569}
.ui-contact-empty{margin:18px 0 0;padding:14px;border:1px dashed #CBD5E1;border-radius:16px;color:#475569;font-size:13px}
@media(pointer:coarse){.ui-contact-topic,.ui-contact-channel,.ui-contact-copy,.ui-contact-submit,.ui-contact-another{min-height:48px}}
@container contactSection (max-width:819px){.ui-contact-fields,.ui-contact-channels-layout,.ui-contact-offices{grid-template-columns:minmax(0,1fr)}.ui-contact-card{padding:18px}.ui-contact-channel-list{grid-template-columns:repeat(auto-fit,minmax(125px,1fr))}}
@container contactSection (max-width:519px){.ui-contact-submit{width:100%}.ui-contact-topic-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.ui-contact-topic{width:100%;padding-inline:8px}.ui-contact-office-head{align-items:flex-start}}
@media(prefers-reduced-motion:reduce){.ui-contact-input,.ui-contact-select,.ui-contact-topic,.ui-contact-submit,.ui-contact-form-panel,.ui-contact-confirmation{transition:none}.ui-contact-submit:active:not(:disabled){transform:none}}
`;

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function officeClock(office: ContactOffice, now: Date | null) {
  if (!now) return { time: 'Checking local time…', open: null as boolean | null };
  const timeZone = office.timeZone || 'Asia/Manila';
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const hour = Number(parts.find(part => part.type === 'hour')?.value);
    const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(now);
    const opens = Number.isFinite(office.openHour) ? Number(office.openHour) : 9;
    const closes = Number.isFinite(office.closeHour) ? Number(office.closeHour) : 18;
    return { time, open: Number.isFinite(hour) && hour >= opens && hour < closes };
  } catch {
    return { time: 'Local time unavailable', open: null as boolean | null };
  }
}

export function ContactSection({
  variant = 'form',
  title = 'Contact us',
  description,
  topics = defaultTopics,
  onSubmit,
  channels = [],
  channel,
  defaultChannel,
  onChannelChange,
  offices = [],
  className = '',
}: ContactSectionProps) {
  const id = useId();
  const topicGroupId = `${id}-topics`;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [topic, setTopic] = useState(topics[0] || '');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [internalChannel, setInternalChannel] = useState(defaultChannel || channels[0]?.id || '');
  const [copied, setCopied] = useState('');
  const [officeNow, setOfficeNow] = useState<Date | null>(null);
  const pendingRef = useRef(false);
  const selectedChannel = channel !== undefined ? channel : internalChannel;
  const resolvedChannel = channels.find(item => item.id === selectedChannel) || channels.find(item => item.label === selectedChannel) || channels[0];

  useEffect(() => {
    if (topics.length && !topics.includes(topic)) setTopic(topics[0]);
  }, [topics, topic]);

  useEffect(() => {
    if (variant !== 'offices') return;
    const update = () => setOfficeNow(new Date());
    update();
    const intervalId = window.setInterval(update, 30_000);
    return () => window.clearInterval(intervalId);
  }, [variant]);

  function selectChannel(nextChannel: string) {
    if (channel === undefined) setInternalChannel(nextChannel);
    onChannelChange?.(nextChannel);
    setCopied('');
  }

  function onTopicKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || topics.length === 0) return;
    event.preventDefault();
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? topics.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + topics.length) % topics.length;
    setTopic(topics[nextIndex]);
    document.getElementById(`${topicGroupId}-${nextIndex}`)?.focus();
  }

  async function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingRef.current) return;
    const values = { name: name.trim(), email: email.trim(), topic, message: message.trim() };
    if (!values.name || values.name.length > 160) { setError('Enter your name (up to 160 characters).'); return; }
    if (!validEmail(values.email)) { setError('Enter a valid email address.'); return; }
    if (!topics.includes(values.topic)) { setError('Choose a topic so the request reaches the right team.'); return; }
    if (!values.message || values.message.length > 500) { setError('Enter a message of up to 500 characters.'); return; }
    if (!onSubmit) { setError('This contact form is not configured yet.'); return; }
    pendingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      await onSubmit(values);
      setSubmitted(true);
      setName('');
      setEmail('');
      setMessage('');
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : 'Your message could not be sent. Please try again.');
    } finally {
      pendingRef.current = false;
      setSubmitting(false);
    }
  }

  async function copyChannel() {
    if (!resolvedChannel) return;
    setCopied('');
    try {
      await navigator.clipboard.writeText(resolvedChannel.value);
      setCopied(`${resolvedChannel.label} copied.`);
    } catch {
      setCopied('Clipboard access is unavailable. Select and copy the contact detail.');
    }
  }

  function sendAnother() {
    setSubmitted(false);
    setError('');
  }

  return <section className={`ui-contact-section${className ? ` ${className}` : ''}`} data-variant={variant}>
    <style href="ui-contact-section" precedence="default">{contactStyles}</style>
    <div className="ui-contact-card">
      <header>
        <h2 className="ui-contact-heading">{title}</h2>
        {description && <p className="ui-contact-description">{description}</p>}
      </header>
      {variant === 'form' && <div className="ui-contact-morph">
        <form className="ui-contact-form ui-contact-form-panel" data-hidden={submitted} aria-hidden={submitted} onSubmit={event => void submitForm(event)}>
          {error && <p className="ui-contact-error" role="alert">{error}</p>}
          <div className="ui-contact-fields">
            <label className="ui-contact-label">Name<input className="ui-contact-input" name="name" autoComplete="name" required maxLength={160} value={name} onChange={event => setName(event.currentTarget.value)} placeholder="Your name" disabled={submitting} /></label>
            <label className="ui-contact-label">Email<input className="ui-contact-input" name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.currentTarget.value)} placeholder="you@example.com" disabled={submitting} /></label>
          </div>
          <fieldset className="ui-contact-topic-group" disabled={submitting}>
            <legend className="ui-contact-legend">What can we help with?</legend>
            <div id={topicGroupId} className="ui-contact-topic-list" role="radiogroup" aria-label="Contact topic">
              {topics.map((item, index) => <button key={`${item}-${index}`} id={`${topicGroupId}-${index}`} type="button" role="radio" aria-checked={topic === item} tabIndex={topic === item ? 0 : -1} className="ui-contact-topic" onClick={() => setTopic(item)} onKeyDown={event => onTopicKeyDown(event, index)}>{item}</button>)}
            </div>
          </fieldset>
          <Textarea label="Message" name="message" required maxLength={500} value={message} onChange={event => setMessage(event.currentTarget.value)} placeholder="Tell us how we can help…" disabled={submitting} />
          <div><button className="ui-contact-submit" type="submit" disabled={submitting}>{submitting ? 'Sending…' : 'Send message'}<span aria-hidden="true">→</span></button></div>
        </form>
        <div className="ui-contact-confirmation" data-visible={submitted} role="status" aria-live="polite" aria-hidden={!submitted}>
          <span aria-hidden="true" className="ui-contact-confirm-icon">✓</span>
          <h3>Message sent</h3>
          <p>Thanks for getting in touch. Your message has been sent to the support team.</p>
          <button type="button" className="ui-contact-another" onClick={sendAnother} tabIndex={submitted ? 0 : -1}>Send another message</button>
        </div>
      </div>}
      {variant === 'channels' && <div className="ui-contact-channels-layout">
        {channels.length ? <>
          <div className="ui-contact-channel-list" role="group" aria-label="Contact channels">{channels.map(item => <button key={item.id} type="button" className="ui-contact-channel" aria-pressed={resolvedChannel?.id === item.id} onClick={() => selectChannel(item.id)}>{item.label}</button>)}</div>
          {resolvedChannel ? <section className="ui-contact-channel-pane" aria-live="polite"><h3>{resolvedChannel.label}</h3><span className="ui-contact-channel-value">{resolvedChannel.value}</span>{resolvedChannel.description && <p className="ui-contact-detail">{resolvedChannel.description}</p>}{resolvedChannel.detail && <p className="ui-contact-detail">{resolvedChannel.detail}</p>}<button type="button" className="ui-contact-copy" onClick={() => void copyChannel()}>{copied.toLowerCase().startsWith('copied') ? 'Copied' : 'Copy contact'}</button><p className="ui-contact-copy-status" role="status" aria-live="polite">{copied}</p></section> : null}
        </> : <p className="ui-contact-empty">No contact channels are available.</p>}
      </div>}
      {variant === 'offices' && <div className="ui-contact-offices">
        {offices.length ? offices.map((office, index) => {
          const clock = officeClock(office, officeNow);
          return <article key={`${office.name}-${office.timeZone || index}`} className="ui-contact-office"><header className="ui-contact-office-head"><h3>{office.name}</h3><span className={`ui-contact-open${clock.open !== true ? ' ui-contact-closed' : ''}`}>{clock.open === null ? 'Status unavailable' : clock.open ? 'Open now' : 'Closed now'}</span></header><p>{office.address}</p>{office.description && <p>{office.description}</p>}<div className="ui-contact-time">{clock.time} · {office.timeZone || 'Asia/Manila'}</div><p>Hours: {Number.isFinite(office.openHour) ? office.openHour : 9}:00–{Number.isFinite(office.closeHour) ? office.closeHour : 18}:00 local</p></article>;
        }) : <p className="ui-contact-empty">No office details are available.</p>}
      </div>}
    </div>
  </section>;
}
