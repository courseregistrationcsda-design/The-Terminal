"use client";

import { useEffect, useId, useState, type ChangeEvent, type ReactNode, type TextareaHTMLAttributes } from 'react';

type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'children'> & {
  label: ReactNode;
  description?: ReactNode;
  error?: ReactNode;
};

const textareaStyles = `
.ui-textarea-field{display:grid;gap:6px;min-width:0;color:#344054}
.ui-textarea-label{color:#344054;font-size:12px;font-weight:650;line-height:1.4}
.ui-textarea-description{margin:0;color:#667085;font-size:12px;line-height:1.5}
.ui-textarea-control{display:block;width:100%;min-height:96px;padding:10px 12px;border:1px solid #d0d5dd;border-radius:10px;outline:0;background:#fff;color:#101828;font-family:inherit;font-size:13px;line-height:1.5;resize:vertical;transition:border-color .15s ease,box-shadow .15s ease}
.ui-textarea-control::placeholder{color:#98a2b3}
.ui-textarea-control:focus{border-color:#84adff;box-shadow:0 0 0 3px rgba(46,114,237,.12)}
.ui-textarea-control:disabled{background:#f2f4f7;color:#98a2b3;cursor:not-allowed}
.ui-textarea-control.ui-textarea-invalid{border-color:#f04438}
.ui-textarea-control.ui-textarea-invalid:focus{box-shadow:0 0 0 3px rgba(240,68,56,.12)}
.ui-textarea-footer{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.ui-textarea-error{margin:0;color:#b42318;font-size:12px;line-height:1.4}
.ui-textarea-count{margin-left:auto;color:#667085;font-size:11px;font-variant-numeric:tabular-nums;line-height:1.4;white-space:nowrap}
@media(prefers-reduced-motion:reduce){.ui-textarea-control{transition:none}}
`;

export function Textarea({ label, description, error, id, className = '', maxLength, value, defaultValue, onChange, 'aria-describedby': ariaDescribedBy, 'aria-invalid': ariaInvalid, ...props }: TextareaProps) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;
  const descriptionId = `${textareaId}-description`;
  const errorId = `${textareaId}-error`;
  const [characterCount, setCharacterCount] = useState(() => String(value ?? defaultValue ?? '').length);
  useEffect(() => {
    if (value !== undefined) setCharacterCount(String(value).length);
  }, [value]);

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    setCharacterCount(event.currentTarget.value.length);
    onChange?.(event);
  }

  const describedBy = [ariaDescribedBy, description != null ? descriptionId : null, error != null ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <>
      <style href="terminal-textarea" precedence="default">{textareaStyles}</style>
      <div className={`ui-textarea-field${className ? ` ${className}` : ''}`}>
        <label className="ui-textarea-label" htmlFor={textareaId}>{label}</label>
        {description != null && <p className="ui-textarea-description" id={descriptionId}>{description}</p>}
        <textarea
          {...props}
          id={textareaId}
          className={`ui-textarea-control${error != null ? ' ui-textarea-invalid' : ''}`}
          maxLength={maxLength}
          value={value}
          defaultValue={defaultValue}
          onChange={handleChange}
          aria-invalid={error != null ? true : ariaInvalid}
          aria-describedby={describedBy}
        />
        {(error != null || maxLength !== undefined) && (
          <div className="ui-textarea-footer">
            {error != null && <p className="ui-textarea-error" id={errorId} role="alert">{error}</p>}
            {maxLength !== undefined && <span className="ui-textarea-count" aria-live="polite">{characterCount}/{maxLength}</span>}
          </div>
        )}
      </div>
    </>
  );
}

export type { TextareaProps };
