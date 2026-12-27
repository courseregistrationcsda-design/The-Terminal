"use client";

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

type ActionButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'onClick'> & {
  label: ReactNode;
  onAction: () => void | Promise<void>;
  pendingLabel?: ReactNode;
  successLabel?: ReactNode;
  resetAfterMs?: number;
  onActionError?: (error: unknown) => void;
};

type ActionPhase = 'idle' | 'pending' | 'success' | 'error';

const actionButtonStyles = `
.action-button{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:44px;padding:10px 16px;border:1px solid var(--terminal-primary,#B55923);border-radius:10px;background:var(--terminal-primary,#B55923);color:#fff;font-family:inherit;font-size:13px;font-weight:650;line-height:1.25;cursor:pointer;transition:background-color 180ms ease,border-color 180ms ease,transform 180ms ease,box-shadow 180ms ease}
.action-button:hover:not(:disabled){border-color:var(--terminal-hover,#5A332F);background:var(--terminal-hover,#5A332F);transform:translateY(-2px) scale(1.01)}
.action-button:active:not(:disabled){transform:scale(.98)}
.action-button:focus-visible{outline:2px solid #0F5C6E;outline-offset:2px}
.action-button:disabled,.action-button[aria-busy="true"]{opacity:.62;cursor:not-allowed;transform:none}
.action-button-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 18px;width:18px;height:18px}
.action-button-icon svg{display:block;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.action-button-spinner{animation:action-button-spin .8s linear infinite}
.action-button-check{transform:scale(.4);opacity:0;animation:action-button-check-in .2s ease forwards}
.action-button-status{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@keyframes action-button-spin{to{transform:rotate(360deg)}}
@keyframes action-button-check-in{to{transform:scale(1);opacity:1}}
@media(pointer:coarse){.action-button{min-height:48px;padding-inline:18px}}
@media(prefers-reduced-motion:reduce){.action-button{transition:none;transform:none}.action-button:hover:not(:disabled),.action-button:active:not(:disabled){transform:none}.action-button-spinner,.action-button-check{animation:none;transform:none;opacity:1}}
`;

export function ActionButton({ label, onAction, pendingLabel = 'Saving', successLabel = 'Saved', resetAfterMs = 2400, onActionError, className = '', disabled = false, type = 'button', ...buttonProps }: ActionButtonProps) {
  const [phase, setPhase] = useState<ActionPhase>('idle');
  const [announcement, setAnnouncement] = useState('');
  const phaseRef = useRef<ActionPhase>('idle');
  const resetFrameRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);

  function changePhase(next: ActionPhase) {
    phaseRef.current = next;
    setPhase(next);
  }

  function stopResetFrame() {
    if (resetFrameRef.current !== null) cancelAnimationFrame(resetFrameRef.current);
    resetFrameRef.current = null;
  }

  function scheduleReset() {
    stopResetFrame();
    const start = performance.now();
    const reset = (now: number) => {
      if (now - start >= Math.max(0, resetAfterMs)) {
        resetFrameRef.current = null;
        changePhase('idle');
        setAnnouncement('');
        return;
      }
      resetFrameRef.current = requestAnimationFrame(reset);
    };
    resetFrameRef.current = requestAnimationFrame(reset);
  }

  useEffect(() => () => stopResetFrame(), []);

  async function runAction() {
    if (inFlightRef.current || disabled || phaseRef.current === 'pending' || phaseRef.current === 'success') return;
    inFlightRef.current = true;
    changePhase('pending');
    setAnnouncement(typeof pendingLabel === 'string' ? pendingLabel : 'Saving');
    try {
      await onAction();
      changePhase('success');
      setAnnouncement(typeof successLabel === 'string' ? successLabel : 'Saved');
    } catch (error) {
      changePhase('error');
      setAnnouncement(error instanceof Error && error.message ? error.message : 'Action failed');
      onActionError?.(error);
    } finally {
      inFlightRef.current = false;
      scheduleReset();
    }
  }

  const icon = phase === 'pending' ? (
    <svg className="action-button-spinner" viewBox="0 0 20 20" aria-hidden="true"><path d="M17 10a7 7 0 1 1-2.05-4.95" /></svg>
  ) : phase === 'success' ? (
    <svg className="action-button-check" viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-8" /></svg>
  ) : phase === 'error' ? (
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 6v5m0 3h.01M3.5 16.5h13L10 3.5z" /></svg>
  ) : (
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 10h12m-5-5 5 5-5 5" /></svg>
  );

  return (
    <>
      <style href="terminal-action-button" precedence="default">{actionButtonStyles}</style>
      <span style={{ position: 'relative', display: 'inline-flex' }}>
        <button
          {...buttonProps}
          type={type}
          className={`action-button${className ? ` ${className}` : ''}`}
          aria-busy={phase === 'pending'}
          disabled={disabled || phase === 'pending'}
          onClick={() => { void runAction(); }}
        >
          <span>{phase === 'pending' ? pendingLabel : phase === 'success' ? successLabel : label}</span>
          <span className="action-button-icon" aria-hidden="true">{icon}</span>
        </button>
        <span className="action-button-status" role="status" aria-live="polite">{announcement}</span>
      </span>
    </>
  );
}

export type { ActionButtonProps, ActionPhase };
