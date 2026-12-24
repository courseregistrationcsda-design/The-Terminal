'use client';

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

export type ChatComposerTemplate = {
  id: string;
  label: string;
  lang?: 'EN' | 'TL';
  text: string;
};

type ChatComposerProps = {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onSubmit: (value: string, attachments: File[]) => void | Promise<void>;
  onStop?: () => void | Promise<void>;
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
  templates?: ChatComposerTemplate[];
  onError?: (error: unknown) => void;
};

const chatComposerStyles = `
.ui-chat-composer{display:grid;gap:10px;min-width:0;padding:12px;border:1px solid #E2E8F0;border-radius:16px;background:#fff;color:#101828;box-shadow:0 1px 2px rgba(16,24,40,.05);transition:border-color .16s ease,box-shadow .16s ease;color-scheme:light}
.ui-chat-composer:focus-within{border-color:#0F5C6E;box-shadow:0 0 0 3px rgba(15,92,110,.16)}
.ui-chat-composer-templates{display:flex;gap:7px;overflow-x:auto;padding:1px 1px 5px;scrollbar-width:thin}
.ui-chat-composer-chip,.ui-chat-composer-attachment{display:inline-flex;flex:0 0 auto;align-items:center;gap:6px;min-height:44px;padding:7px 10px;border:1px solid #e4e7ec;border-radius:6px;background:#f8fafc;color:#344054;font-family:inherit;font-size:11px;font-weight:600;line-height:1.25;white-space:nowrap}
.ui-chat-composer-chip{cursor:pointer;transition:background-color .14s ease,border-color .14s ease,color .14s ease}
.ui-chat-composer-chip:hover:not(:disabled){border-color:#0F5C6E;background:#f0f9fa;color:#0D2B3E}
.ui-chat-composer-chip:focus-visible,.ui-chat-composer-attachment-remove:focus-visible{outline:2px solid #0F5C6E;outline-offset:2px}
.ui-chat-composer-chip:disabled{opacity:.5;cursor:not-allowed}
.ui-chat-composer-lang{color:#0F5C6E;font-size:9px;font-weight:800;letter-spacing:.04em}
.ui-chat-composer-textarea{display:block;width:100%;min-height:44px;max-height:180px;padding:8px 9px;resize:none;overflow-y:auto;border:0;outline:0;background:transparent;color:#101828;font-family:inherit;font-size:16px;font-weight:400;line-height:1.5}
.ui-chat-composer-textarea::placeholder{color:#98a2b3}
.ui-chat-composer-textarea:disabled{cursor:not-allowed;opacity:.55}
.ui-chat-composer-attachments{display:flex;flex-wrap:wrap;gap:6px}
.ui-chat-composer-attachment{min-height:44px;padding:3px 7px;font-size:10px}
.ui-chat-composer-attachment>span:first-child{max-width:min(48vw,240px);overflow:hidden;text-overflow:ellipsis}
.ui-chat-composer-attachment-remove{display:inline-flex;width:44px;height:44px;flex:0 0 44px;align-items:center;justify-content:center;padding:0;border:0;border-radius:6px;background:transparent;color:#667085;font-family:inherit;font-size:14px;font-weight:600;line-height:1;cursor:pointer}
.ui-chat-composer-attachment-remove:hover{background:#e4e7ec;color:#101828}
.ui-chat-composer-footer{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}
.ui-chat-composer-tools{display:flex;align-items:center;gap:8px;min-width:0}
.ui-chat-composer-file{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;clip-path:inset(50%)}
.ui-chat-composer-attach{display:inline-flex;min-width:44px;min-height:44px;align-items:center;justify-content:center;padding:7px 10px;border:1px solid transparent;border-radius:10px;background:transparent;color:#475467;font-family:inherit;font-size:12px;font-weight:600;line-height:1.25;cursor:pointer}
.ui-chat-composer-attach:hover:not(:disabled){background:#f2f4f7;color:#101828}
.ui-chat-composer-send{display:inline-flex;min-width:88px;min-height:44px;align-items:center;justify-content:center;gap:7px;padding:9px 14px;border:1px solid #0F5C6E;border-radius:10px;background:#0F5C6E;color:#fff;font-family:inherit;font-size:13px;font-weight:650;line-height:1.2;cursor:pointer;transition:background-color .15s ease,transform .15s ease}
.ui-chat-composer-send:hover:not(:disabled){background:#0D4D5C}
.ui-chat-composer-send:active:not(:disabled){transform:translateY(1px)}
.ui-chat-composer-send:disabled{opacity:.45;cursor:not-allowed}
.ui-chat-composer-error{margin:0;padding:7px 9px;border:1px solid #fecdca;border-radius:6px;background:#fef3f2;color:#b42318;font-size:12px;line-height:1.4}
.ui-chat-composer-counter{color:#667085;font-size:10px;font-variant-numeric:tabular-nums;white-space:nowrap}
.ui-chat-composer-stop{border-color:#b42318;background:#b42318}
.ui-chat-composer-stop:hover:not(:disabled){background:#912018}
@media(prefers-reduced-motion:reduce){.ui-chat-composer,.ui-chat-composer-chip,.ui-chat-composer-send{transition:none}}
`;

export function ChatComposer({ value, defaultValue = '', onChange, onSubmit, onStop, placeholder = 'Write a message…', disabled = false, maxLength = 1000, templates = [], onError }: ChatComposerProps) {
  const [draft, setDraft] = useState(() => defaultValue.slice(0, Math.max(0, maxLength)));
  const [error, setError] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composingRef = useRef(false);
  const isControlled = value !== undefined;
  const limit = Math.max(0, maxLength);
  const text = (isControlled ? value : draft).slice(0, limit);
  const textRef = useRef(text);

  useEffect(() => {
    textRef.current = text;
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [text]);

  function updateText(next: string) {
    const limited = next.slice(0, limit);
    textRef.current = limited;
    setError('');
    if (!isControlled) setDraft(limited);
    onChange?.(limited);
  }

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (disabled || isSubmitting || (!text.trim() && attachments.length === 0)) return;
    const submittedText = text.trim().slice(0, limit);
    const submittedAttachments = [...attachments];
    setError('');
    try {
      const result = onSubmit(submittedText, submittedAttachments);
      if (result && typeof result.then === 'function') {
        setIsSubmitting(true);
        await result;
      }
      if (textRef.current.trim() === submittedText) updateText('');
      if (attachments.length === submittedAttachments.length && attachments.every((file, index) => file === submittedAttachments[index])) setAttachments([]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to send. Please try again.');
      try { onError?.(caught); } catch {}
    } finally {
      setIsSubmitting(false);
      setIsStopping(false);
    }
  }

  async function requestStop() {
    if (!isSubmitting || isStopping || !onStop) return;
    setIsStopping(true);
    try {
      await onStop();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to stop the current send.');
      try { onError?.(caught); } catch {}
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const native = event.nativeEvent;
    if (event.key === 'Enter' && !event.shiftKey && !composingRef.current && !native.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  function insertTemplate(template: ChatComposerTemplate) {
    updateText(template.text);
    textareaRef.current?.focus();
  }

  function addAttachments(files: FileList | null) {
    if (!files?.length) return;
    const selectedFiles = Array.from(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (attachments.length + selectedFiles.length > 8) { setError('Attach up to 8 images per reply.'); return; }
    const imageFiles = selectedFiles.filter(file => file.type.startsWith('image/'));
    if (imageFiles.length !== selectedFiles.length) { setError('Attach image files only.'); return; }
    setError('');
    setAttachments(current => [...current, ...imageFiles]);
  }

  return (
    <>
      <style href="ui-chat-composer" precedence="default">{chatComposerStyles}</style>
      <form className="ui-chat-composer" onSubmit={event => void submit(event)}>
        {templates.length > 0 && <div className="ui-chat-composer-templates" role="group" aria-label="Quick reply templates">{templates.map(template => <button key={template.id} type="button" className="ui-chat-composer-chip" disabled={disabled || isSubmitting} onClick={() => insertTemplate(template)}><span>{template.label}</span>{template.lang && <span className="ui-chat-composer-lang">{template.lang}</span>}</button>)}</div>}
        <textarea
          ref={textareaRef}
          className="ui-chat-composer-textarea"
          value={text}
          placeholder={placeholder}
          disabled={disabled || isSubmitting}
          maxLength={limit}
          rows={1}
          onChange={event => updateText(event.target.value)}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => { composingRef.current = true; }}
          onCompositionEnd={() => { composingRef.current = false; }}
          aria-label="Message"
        />
        {attachments.length > 0 && <div className="ui-chat-composer-attachments" role="group" aria-label="Attached files">{attachments.map((file, index) => <span className="ui-chat-composer-attachment" key={`${file.name}-${file.lastModified}-${index}`} title={file.name}><span>{file.name}</span><button type="button" className="ui-chat-composer-attachment-remove" aria-label={`Remove ${file.name}`} disabled={disabled || isSubmitting} onClick={() => { setError(''); setAttachments(current => current.filter((_, itemIndex) => itemIndex !== index)); }}>×</button></span>)}</div>}
        {error && <p className="ui-chat-composer-error" role="alert">{error}</p>}
        <div className="ui-chat-composer-footer">
          <div className="ui-chat-composer-tools">
            <input ref={fileInputRef} className="ui-chat-composer-file" type="file" accept="image/*" multiple disabled={disabled || isSubmitting} onChange={event => addAttachments(event.target.files)} aria-label="Attach images" />
            <button type="button" className="ui-chat-composer-attach" disabled={disabled || isSubmitting} onClick={() => fileInputRef.current?.click()}>Attach image</button>
            <span className="ui-chat-composer-counter" aria-live="polite">{text.length}/{limit}</span>
          </div>
          {isSubmitting && onStop ? <button type="button" className="ui-chat-composer-send ui-chat-composer-stop" disabled={isStopping} onClick={requestStop}>{isStopping ? 'Stopping…' : 'Stop'}</button> : <button type="submit" className="ui-chat-composer-send" disabled={disabled || isSubmitting || (!text.trim() && attachments.length === 0)}>Send</button>}
        </div>
      </form>
    </>
  );
}
