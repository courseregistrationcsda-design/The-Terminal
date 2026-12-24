"use client";

import type { ReactNode } from 'react';

type TipsPanelProps = {
  title?: ReactNode;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
};

type KbdProps = {
  children: ReactNode;
  className?: string;
};

const tipsPanelStyles = `
.tips-panel{display:flex;align-items:flex-start;gap:12px;padding:15px 16px;border:1px solid #dbeafe;border-radius:16px;background:#f5f9ff;color:#344054}
.tips-panel-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 28px;width:28px;height:28px;border-radius:8px;background:#e7f0ff;color:#2563eb}
.tips-panel-content{min-width:0;flex:1}
.tips-panel-title{margin:0 0 5px;color:#1d2939;font-size:13px;font-weight:700;line-height:1.35}
.tips-panel-body{color:#475467;font-size:13px;line-height:1.55}
.tips-panel-body>:first-child{margin-top:0}
.tips-panel-body>:last-child{margin-bottom:0}
.tips-panel-kbd{display:inline-flex;align-items:center;justify-content:center;min-height:22px;padding:1px 6px;border:1px solid #d0d5dd;border-bottom-width:2px;border-radius:6px;background:#fff;color:#344054;font:600 11px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap}
`;

export function Kbd({ children, className = '' }: KbdProps) {
  return (
    <>
      <style href="terminal-tips-panel" precedence="default">{tipsPanelStyles}</style>
      <kbd className={`tips-panel-kbd${className ? ` ${className}` : ''}`}>{children}</kbd>
    </>
  );
}

export function TipsPanel({ title = 'Helpful tip', children, icon, className = '' }: TipsPanelProps) {
  return (
    <>
      <style href="terminal-tips-panel" precedence="default">{tipsPanelStyles}</style>
      <aside className={`tips-panel${className ? ` ${className}` : ''}`}>
        {icon != null && <span className="tips-panel-icon" aria-hidden="true">{icon}</span>}
        <div className="tips-panel-content">
          <h3 className="tips-panel-title">{title}</h3>
          <div className="tips-panel-body">{children}</div>
        </div>
      </aside>
    </>
  );
}

export type { KbdProps, TipsPanelProps };
