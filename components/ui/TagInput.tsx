"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

type TagInputProps = {
  value: readonly string[];
  onChange: (value: string[]) => void;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  maxTags?: number;
  id?: string;
  className?: string;
};

const tagInputStyles = `
.tag-input-root{display:grid;gap:6px;min-width:0;color:#344054}
.tag-input-label{color:#344054;font-size:12px;font-weight:600;line-height:1.4}
.tag-input-box{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:44px;padding:6px 8px;border:1px solid #d0d5dd;border-radius:10px;background:#fff;transition:border-color .15s ease,box-shadow .15s ease}
.tag-input-box:focus-within{border-color:#84adff;box-shadow:0 0 0 3px rgba(46,114,237,.12)}
.tag-input-chip{display:inline-flex;align-items:center;gap:5px;min-height:28px;padding:4px 6px 4px 9px;border:1px solid #e4e7ec;border-radius:6px;background:#f2f4f7;color:#344054;font-family:inherit;font-size:12px;font-weight:500;line-height:1.25}
.tag-input-chip-remove{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;border:0;border-radius:10px;background:transparent;color:#667085;font:600 15px/1 Arial,sans-serif;cursor:pointer}
.tag-input-chip-remove:hover:not(:disabled){background:#e4e7ec;color:#1d2939}
.tag-input-chip-remove:focus-visible{outline:2px solid #2563eb;outline-offset:1px}
.tag-input-entry{flex:1 1 100px;min-width:80px;height:30px;padding:3px 4px;border:0;outline:0;background:transparent;color:#101828;font-family:inherit;font-size:13px;font-weight:400;line-height:1.4}
.tag-input-entry::placeholder{color:#98a2b3}
.tag-input-entry:disabled,.tag-input-chip-remove:disabled{cursor:not-allowed;opacity:.55}
@media(prefers-reduced-motion:reduce){.tag-input-box{transition:none}}
`;

export function TagInput({ value, onChange, label, ariaLabel, placeholder = 'Add a tag…', disabled = false, maxTags = Infinity, id, className = '' }: TagInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);

  useEffect(() => {
    const pendingIndex = pendingFocusIndexRef.current;
    if (pendingIndex === null) return;
    pendingFocusIndexRef.current = null;
    if (value[pendingIndex] !== undefined) chipRefs.current[pendingIndex]?.focus();
    else inputRef.current?.focus();
  }, [value]);

  function addDraft() {
    const nextTag = draft.trim().replace(/,$/, '').trim();
    if (!nextTag || value.length >= maxTags || value.some((tag) => tag.toLocaleLowerCase() === nextTag.toLocaleLowerCase())) {
      setDraft('');
      return;
    }
    setDraft('');
    onChange([...value, nextTag]);
  }

  function removeAt(index: number) {
    pendingFocusIndexRef.current = Math.max(0, index - 1);
    onChange(value.filter((_, currentIndex) => currentIndex !== index));
  }

  function onChipKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      removeAt(index);
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (index > 0) chipRefs.current[index - 1]?.focus();
      else inputRef.current?.focus();
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (index + 1 < value.length) chipRefs.current[index + 1]?.focus();
      else inputRef.current?.focus();
    }
  }

  function onInputKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addDraft();
      return;
    }
    if (event.key === 'Backspace' && !draft && value.length > 0) removeAt(value.length - 1);
  }

  return (
    <>
      <style href="terminal-tag-input" precedence="default">{tagInputStyles}</style>
      <div className={`tag-input-root${className ? ` ${className}` : ''}`} role="group" aria-label={ariaLabel ?? label ?? 'Tags'}>
        {label && <label className="tag-input-label" htmlFor={inputId}>{label}</label>}
        <div className="tag-input-box">
          {value.map((tag, index) => (
            <span className="tag-input-chip" key={`${tag}-${index}`}>
              <span>{tag}</span>
              <button
                ref={(element) => { chipRefs.current[index] = element; }}
                type="button"
                className="tag-input-chip-remove"
                aria-label={`Remove ${tag}`}
                disabled={disabled}
                onKeyDown={(event) => onChipKey(event, index)}
                onClick={() => removeAt(index)}
              >
                ×
              </button>
            </span>
          ))}
          <input
            ref={inputRef}
            id={inputId}
            className="tag-input-entry"
            type="text"
            value={draft}
            placeholder={placeholder}
            aria-label={ariaLabel ?? (label ? `Add to ${label}` : 'Add tag')}
            disabled={disabled || value.length >= maxTags}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={onInputKey}
            onBlur={() => { if (draft.includes(',')) addDraft(); }}
          />
        </div>
      </div>
    </>
  );
}

export type { TagInputProps };
