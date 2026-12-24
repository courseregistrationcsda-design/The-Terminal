"use client";

import { useEffect, useRef, type ReactNode } from 'react';

type ToastTone = 'neutral' | 'success' | 'warning' | 'danger';
type ToastProps = {
  title: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  duration?: number;
  className?: string;
};

const toastStyles = `
.ui-toast{display:flex;align-items:flex-start;gap:12px;width:min(420px,calc(100vw - 32px));padding:14px 14px 14px 16px;border:1px solid #e4e7ec;border-radius:16px;background:#fff;color:#344054;box-shadow:0 12px 32px rgba(16,24,40,.14);animation:ui-toast-in .24s cubic-bezier(.2,.8,.2,1) both}
.ui-toast-neutral{border-color:#e4e7ec}
.ui-toast-success{border-color:#abefc6;background:#f6fef9}
.ui-toast-warning{border-color:#fedf89;background:#fffcf5}
.ui-toast-danger{border-color:#fecdca;background:#fffbfa}
.ui-toast-copy{min-width:0;flex:1}
.ui-toast-title{margin:0;color:#101828;font-size:13px;font-weight:700;line-height:1.4}
.ui-toast-description{margin:3px 0 0;color:#475467;font-size:12px;line-height:1.5}
.ui-toast-dismiss{display:inline-flex;align-items:center;justify-content:center;flex:0 0 36px;width:36px;height:36px;margin:-6px -6px 0 0;padding:0;border:0;border-radius:10px;background:transparent;color:#667085;cursor:pointer}
.ui-toast-dismiss:hover{background:#f2f4f7;color:#344054}
.ui-toast-dismiss:focus-visible{outline:2px solid #2563eb;outline-offset:1px}
.ui-toast-dismiss svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
@keyframes ui-toast-in{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
@media(pointer:coarse){.ui-toast-dismiss{flex-basis:44px;width:44px;height:44px}}
@media(prefers-reduced-motion:reduce){.ui-toast{animation:none}}
`;

export function Toast({ title, description, tone = 'neutral', open, onOpenChange, duration = 4500, className = '' }: ToastProps) {
  const frameRef = useRef<number | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  useEffect(() => {
    if (!open || duration <= 0) return;
    const startedAt = performance.now();
    const tick = (now: number) => {
      if (now - startedAt >= duration) {
        frameRef.current = null;
        onOpenChangeRef.current(false);
        return;
      }
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [open, duration]);

  return (
    <>
      <style href="terminal-toast" precedence="default">{toastStyles}</style>
      {open && (
        <div className={`ui-toast ui-toast-${tone}${className ? ` ${className}` : ''}`} role="status" aria-live="polite">
          <div className="ui-toast-copy">
            <p className="ui-toast-title">{title}</p>
            {description != null && <p className="ui-toast-description">{description}</p>}
          </div>
          <button className="ui-toast-dismiss" type="button" aria-label="Dismiss notification" onClick={() => onOpenChange(false)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
          </button>
        </div>
      )}
    </>
  );
}

export type { ToastProps, ToastTone };
