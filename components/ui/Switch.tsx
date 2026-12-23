"use client";

import { useId, type ReactNode } from 'react';

type SwitchProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: ReactNode;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
};

const switchStyles = `
.switch-root{display:inline-flex;align-items:center;gap:10px;color:#344054;font-family:inherit;font-size:13px;font-weight:500;line-height:1.4}
.switch-control{position:relative;display:inline-flex;align-items:center;flex:0 0 40px;width:40px;height:24px;padding:2px;border:1px solid #cbd5e1;border-radius:999px;background:#e4e7ec;cursor:pointer;transition:background-color .16s ease,border-color .16s ease;appearance:none}
.switch-control[aria-checked="true"]{border-color:#2563eb;background:#2563eb}
.switch-control:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
.switch-control:disabled{opacity:.5;cursor:not-allowed}
.switch-thumb{display:block;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(16,24,40,.2);transform:translateX(0);transition:transform .16s ease}
.switch-control[aria-checked="true"] .switch-thumb{transform:translateX(16px)}
.switch-label{cursor:pointer}
.switch-control:disabled+.switch-label{cursor:not-allowed}
@media(prefers-reduced-motion:reduce){.switch-control,.switch-thumb{transition:none}}
`;

export function Switch({ checked, onCheckedChange, label, ariaLabel, disabled = false, className = '', id }: SwitchProps) {
  const generatedId = useId();
  const labelId = id ?? generatedId;
  return (
    <>
      <style href="terminal-switch" precedence="default">{switchStyles}</style>
      <span className={`switch-root${className ? ` ${className}` : ''}`}>
        <button
          id={`${labelId}-control`}
          type="button"
          role="switch"
          className="switch-control"
          aria-checked={checked}
          aria-label={ariaLabel ?? (label ? undefined : 'Toggle')}
          aria-labelledby={label ? labelId : undefined}
          disabled={disabled}
          onClick={() => onCheckedChange(!checked)}
        >
          <span className="switch-thumb" aria-hidden="true" />
        </button>
        {label != null && <span className="switch-label" id={labelId} onClick={() => { if (!disabled) onCheckedChange(!checked); }}>{label}</span>}
      </span>
    </>
  );
}

export type { SwitchProps };
