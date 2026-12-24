"use client";

import type { ReactNode } from 'react';

type ToggleGroupItem<T extends string = string> = {
  value: T;
  label: ReactNode;
  disabled?: boolean;
};

type ToggleGroupProps<T extends string = string> = {
  items: readonly ToggleGroupItem<T>[];
  value: T;
  onValueChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  fullWidth?: boolean;
};

const toggleGroupStyles = `
.tg-root{display:inline-flex;align-items:center;gap:3px;padding:3px;border:1px solid #e4e7ec;border-radius:10px;background:#f8fafc;color:#344054;max-width:100%}
.tg-root.tg-wide{display:flex;width:100%}
.tg-item{appearance:none;display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:7px 13px;border:0;border-radius:10px;background:transparent;color:#475467;font-family:inherit;font-size:13px;font-weight:600;line-height:1.2;white-space:nowrap;cursor:pointer;transition:background-color .15s ease,color .15s ease,box-shadow .15s ease}
.tg-item:hover:not(:disabled){background:#eef2f6;color:#1d2939}
.tg-item[aria-pressed="true"]{background:#fff;color:#101828;box-shadow:0 1px 3px rgba(16,24,40,.12),0 0 0 1px #eaecf0}
.tg-item:focus-visible{outline:2px solid #2563eb;outline-offset:2px;z-index:1}
.tg-item:disabled{opacity:.48;cursor:not-allowed}
.tg-wide .tg-item{flex:1;min-width:0}
@media(prefers-reduced-motion:reduce){.tg-item{transition:none}}
`;

export function ToggleGroup<T extends string = string>({ items, value, onValueChange, ariaLabel, className = '', fullWidth = false }: ToggleGroupProps<T>) {
  return (
    <>
      <style href="terminal-toggle-group" precedence="default">{toggleGroupStyles}</style>
      <div role="group" aria-label={ariaLabel} className={`tg-root${fullWidth ? ' tg-wide' : ''}${className ? ` ${className}` : ''}`}>
        {items.map((item) => (
          <button
            key={item.value}
            type="button"
            className="tg-item"
            aria-pressed={value === item.value}
            disabled={item.disabled}
            onClick={() => onValueChange(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </>
  );
}

export type { ToggleGroupItem, ToggleGroupProps };
