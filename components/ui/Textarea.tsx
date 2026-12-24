"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from 'react';

type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'children' | 'rows'> & {
  label?: ReactNode;
  description?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  counter?: boolean;
  minRows?: number;
  maxRows?: number;
  expandable?: boolean;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  onSubmitShortcut?: (value: string) => void;
  inputClassName?: string;
};

const EXPANDED_ROWS = 16;
const textareaStyles = `
.ui-textarea-field{display:grid;gap:6px;min-width:0;color:#344054;color-scheme:light}
.ui-textarea-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}
.ui-textarea-label{color:#344054;font-size:12px;font-weight:650;line-height:1.4}
.ui-textarea-optional{margin-left:5px;color:#667085;font-size:11px;font-weight:400}
.ui-textarea-description{margin:0;color:#667085;font-size:12px;line-height:1.5}
.ui-textarea-control{display:block;box-sizing:border-box;width:100%;min-height:0;padding:10px 12px;border:1px solid #d0d5dd;border-radius:10px;outline:0;background:#fff;color:#101828;font-family:inherit;font-size:14px;line-height:1.5;resize:vertical;overflow-y:hidden;transition:border-color .15s ease,box-shadow .15s ease}
.ui-textarea-control::placeholder{color:#98a2b3}
.ui-textarea-control:focus{border-color:#84adff;box-shadow:0 0 0 3px rgba(46,114,237,.12)}
.ui-textarea-control:disabled{background:#f2f4f7;color:#98a2b3;cursor:not-allowed}
.ui-textarea-control.ui-textarea-invalid{border-color:#f04438}
.ui-textarea-control.ui-textarea-invalid:focus{box-shadow:0 0 0 3px rgba(240,68,56,.12)}
.ui-textarea-expand{flex:0 0 auto;min-height:30px;padding:4px 9px;border:1px solid #d0d5dd;border-radius:8px;background:#fff;color:#344054;font:inherit;font-size:11px;font-weight:600;cursor:pointer}
.ui-textarea-expand:hover{background:#f8fafc}
.ui-textarea-expand:focus-visible{outline:2px solid #2e72ed;outline-offset:2px}
.ui-textarea-footer{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.ui-textarea-error{margin:0;color:#b42318;font-size:12px;line-height:1.4}
.ui-textarea-count{margin-left:auto;color:#667085;font-size:11px;font-variant-numeric:tabular-nums;line-height:1.4;white-space:nowrap}
.ui-textarea-count-over{color:#b42318}
@media(pointer:coarse){.ui-textarea-control{font-size:16px}}
@media(prefers-reduced-motion:reduce){.ui-textarea-control{transition:none}}
`;

export function Textarea({ label, description, hint, error, optional = false, counter, minRows = 3, maxRows = 10, expandable = false, expanded, onExpandedChange, onSubmitShortcut, inputClassName = '', id, className = '', maxLength, value, defaultValue, onChange, onKeyDown, 'aria-describedby': ariaDescribedBy, 'aria-invalid': ariaInvalid, ...props }: TextareaProps) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;
  const descriptionId = `${textareaId}-description`;
  const errorId = `${textareaId}-error`;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [characterCount, setCharacterCount] = useState(() => String(value ?? defaultValue ?? '').length);
  const [internalExpanded, setInternalExpanded] = useState(false);
  useEffect(() => {
    if (value !== undefined) setCharacterCount(String(value).length);
  }, [value]);
  const isExpanded = expanded ?? internalExpanded;
  const safeMinRows = Math.max(1, Math.floor(Number.isFinite(minRows) ? minRows : 3));
  const safeMaxRows = Math.max(safeMinRows, Math.floor(Number.isFinite(maxRows) ? maxRows : 10));
  const rowLimit = expandable && isExpanded ? EXPANDED_ROWS : safeMaxRows;
  const visibleHint = hint ?? description;
  const showCounter = counter ?? maxLength !== undefined;

  function measureHeight() {
    const element = textareaRef.current;
    if (!element) return;
    const computed = window.getComputedStyle(element);
    const lineHeight = Number.parseFloat(computed.lineHeight) || 21;
    const padding = (Number.parseFloat(computed.paddingTop) || 0) + (Number.parseFloat(computed.paddingBottom) || 0);
    const border = (Number.parseFloat(computed.borderTopWidth) || 0) + (Number.parseFloat(computed.borderBottomWidth) || 0);
    element.style.height = 'auto';
    const contentRows = Math.max(1, Math.ceil(Math.max(0, element.scrollHeight - padding - border) / lineHeight));
    const rows = Math.max(safeMinRows, Math.min(rowLimit, contentRows));
    const targetHeight = Math.ceil(rows * lineHeight + padding + border);
    if (Math.abs(element.getBoundingClientRect().height - targetHeight) > 1) element.style.height = `${targetHeight}px`;
    element.style.overflowY = contentRows > rowLimit ? 'auto' : 'hidden';
  }

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    let frame = window.requestAnimationFrame(measureHeight);
    let measuredWidth = element.getBoundingClientRect().width;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
      const nextWidth = entries[0]?.contentRect.width ?? element.getBoundingClientRect().width;
      if (Math.abs(nextWidth - measuredWidth) < 1) return;
      measuredWidth = nextWidth;
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(measureHeight);
    });
    observer?.observe(element);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [safeMinRows, rowLimit, value, defaultValue]);

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    setCharacterCount(event.currentTarget.value.length);
    onChange?.(event);
    window.requestAnimationFrame(measureHeight);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    onKeyDown?.(event);
    if (onSubmitShortcut && !event.repeat && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !event.defaultPrevented && (event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      onSubmitShortcut(event.currentTarget.value);
    }
  }

  function toggleExpanded() {
    const nextExpanded = !isExpanded;
    if (expanded === undefined) setInternalExpanded(nextExpanded);
    onExpandedChange?.(nextExpanded);
  }

  const describedBy = [ariaDescribedBy, visibleHint != null ? descriptionId : null, error != null ? errorId : null].filter(Boolean).join(' ') || undefined;
  const formattedCount = new Intl.NumberFormat('en-US');
  const countOverLimit = maxLength !== undefined && characterCount > maxLength;

  return (
    <>
      <style href="ui-textarea" precedence="default">{textareaStyles}</style>
      <div className={`ui-textarea-field${className ? ` ${className}` : ''}`}>
        {(label != null || expandable) && <div className="ui-textarea-heading">
          {label != null && <label className="ui-textarea-label" htmlFor={textareaId}>{label}{optional && <span className="ui-textarea-optional">Optional</span>}</label>}
          {expandable && <button type="button" className="ui-textarea-expand" aria-pressed={isExpanded} aria-label={isExpanded ? 'Collapse text area' : 'Expand text area'} onClick={toggleExpanded}>{isExpanded ? 'Collapse' : 'Expand'}</button>}
        </div>}
        {visibleHint != null && <p className="ui-textarea-description" id={descriptionId}>{visibleHint}</p>}
        <textarea
          {...props}
          ref={textareaRef}
          id={textareaId}
          rows={safeMinRows}
          className={`ui-textarea-control${error != null ? ' ui-textarea-invalid' : ''}${inputClassName ? ` ${inputClassName}` : ''}`}
          maxLength={maxLength}
          value={value}
          defaultValue={defaultValue}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          aria-invalid={error != null ? true : ariaInvalid}
          aria-describedby={describedBy}
        />
        {(error != null || (showCounter && maxLength !== undefined)) && <div className="ui-textarea-footer">
          {error != null && <p className="ui-textarea-error" id={errorId} role="alert">{error}</p>}
          {showCounter && maxLength !== undefined && <span className={`ui-textarea-count${countOverLimit ? ' ui-textarea-count-over' : ''}`} aria-live="polite">{formattedCount.format(characterCount)}/{formattedCount.format(maxLength)}</span>}
        </div>}
      </div>
    </>
  );
}

export type { TextareaProps };
