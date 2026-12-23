"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

type ConfirmMode = 'press' | 'hold' | 'countdown';
type ConfirmTone = 'danger' | 'neutral';
type ConfirmPhase = 'idle' | 'confirming' | 'pending' | 'done' | 'error';
type ConfirmMorphProps = {
  label: ReactNode;
  confirmLabel?: ReactNode;
  pendingLabel?: ReactNode;
  doneLabel?: ReactNode;
  errorLabel?: ReactNode;
  undoLabel?: ReactNode;
  confirmMode?: ConfirmMode;
  tone?: ConfirmTone;
  onConfirm: () => void | Promise<void>;
  onUndo?: () => void | Promise<void>;
  onError?: (error: unknown) => void;
  onCancel?: () => void;
  holdDuration?: number;
  countdownMs?: number;
  disabled?: boolean;
  className?: string;
};

const confirmMorphStyles = `
.confirm-morph-wrap{position:relative;display:inline-flex;max-width:100%}
.confirm-morph-button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:44px;padding:10px 16px;overflow:hidden;border:1px solid transparent;border-radius:10px;font-family:inherit;font-size:13px;font-weight:650;line-height:1.25;cursor:pointer;transition:background-color .18s ease,border-color .18s ease,color .18s ease,transform .18s ease,box-shadow .18s ease}
.confirm-morph-button:active:not(:disabled){transform:translateY(1px)}
.confirm-morph-button:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
.confirm-morph-button:disabled{opacity:.58;cursor:not-allowed}
.confirm-morph-danger{background:#b42318;color:#fff;box-shadow:0 1px 2px rgba(16,24,40,.08)}
.confirm-morph-danger:hover:not(:disabled){background:#912018}
.confirm-morph-danger.confirm-morph-confirming{border-color:#fda29b;background:#fff4f2;color:#b42318}
.confirm-morph-neutral{border-color:#d0d5dd;background:#fff;color:#344054}
.confirm-morph-neutral:hover:not(:disabled){background:#f9fafb}
.confirm-morph-neutral.confirm-morph-confirming{border-color:#fdb022;background:#fffaeb;color:#93370d}
.confirm-morph-progress{position:absolute;inset:auto 0 0;height:3px;background:rgba(255,255,255,.55);transform-origin:left;transform:scaleX(var(--confirm-progress,0));transition:transform .08s linear}
.confirm-morph-danger .confirm-morph-progress{background:rgba(255,255,255,.7)}
.confirm-morph-neutral .confirm-morph-progress{background:#f79009}
.confirm-morph-status{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.confirm-morph-mark{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px}
.confirm-morph-mark svg{display:block;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.confirm-morph-pending{animation:confirm-morph-spin .8s linear infinite}
@keyframes confirm-morph-spin{to{transform:rotate(360deg)}}
@media(pointer:coarse){.confirm-morph-button{min-height:48px;padding-inline:18px}}
@media(prefers-reduced-motion:reduce){.confirm-morph-button,.confirm-morph-progress{transition:none}.confirm-morph-pending{animation:none}}
`;

export function ConfirmMorph({ label, confirmLabel = 'Confirm', pendingLabel = 'Working…', doneLabel = 'Done', errorLabel = 'Try again', undoLabel = 'Undo', confirmMode = 'press', tone = 'danger', onConfirm, onUndo, onError, onCancel, holdDuration = 700, countdownMs = 3000, disabled = false, className = '' }: ConfirmMorphProps) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const phaseRef = useRef<ConfirmPhase>('idle');
  const rafRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const lastConfirmAtRef = useRef(Number.NEGATIVE_INFINITY);
  const [phase, setPhase] = useState<ConfirmPhase>('idle');
  const [announcement, setAnnouncement] = useState('');
  const [progress, setProgress] = useState(0);

  function changePhase(next: ConfirmPhase) {
    phaseRef.current = next;
    setPhase(next);
  }

  function reportError(prefix: string, error: unknown) {
    const message = error instanceof Error ? error.message : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' ? error.message : '';
    setAnnouncement(message ? `${prefix}: ${message}` : prefix);
    onError?.(error);
  }

  function stopFrame() {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }

  async function confirmAction() {
    const now = performance.now();
    if (now - lastConfirmAtRef.current < 280 || phaseRef.current === 'pending') return;
    lastConfirmAtRef.current = now;
    stopFrame();
    setProgress(0);
    changePhase('pending');
    setAnnouncement('Action in progress');
    try {
      await onConfirm();
      changePhase('done');
      setAnnouncement('Action complete');
    } catch (error) {
      changePhase('error');
      reportError('Action failed', error);
    }
  }

  function startProgress(duration: number) {
    stopFrame();
    startedAtRef.current = performance.now();
    const frame = (now: number) => {
      const ratio = Math.min(1, Math.max(0, (now - startedAtRef.current) / Math.max(1, duration)));
      setProgress(ratio);
      if (ratio >= 1) {
        void confirmAction();
        return;
      }
      rafRef.current = requestAnimationFrame(frame);
    };
    rafRef.current = requestAnimationFrame(frame);
  }

  function beginConfirmation() {
    if (phaseRef.current !== 'idle') return;
    changePhase('confirming');
    setProgress(0);
    setAnnouncement(confirmMode === 'hold' ? 'Hold to confirm' : confirmMode === 'countdown' ? 'Confirmation countdown started' : 'Confirmation required');
    if (confirmMode === 'countdown') startProgress(countdownMs);
  }

  function cancelConfirmation() {
    if (phaseRef.current !== 'confirming') return;
    stopFrame();
    setProgress(0);
    changePhase('idle');
    setAnnouncement('Action cancelled');
    onCancel?.();
  }

  function startHold() {
    if (phaseRef.current !== 'idle') return;
    beginConfirmation();
    startProgress(holdDuration);
  }

  async function undoAction() {
    if (!onUndo || phaseRef.current !== 'done') return;
    try {
      await onUndo();
      changePhase('idle');
      setAnnouncement('Action undone');
    } catch (error) {
      changePhase('error');
      reportError('Undo failed', error);
    }
  }

  useEffect(() => {
    if (phase !== 'confirming') return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') cancelConfirmation();
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) cancelConfirmation();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [phase]);

  useEffect(() => () => stopFrame(), []);

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (confirmMode !== 'hold' || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    startHold();
  }

  function onPointerUp() {
    if (confirmMode === 'hold' && phaseRef.current === 'confirming') cancelConfirmation();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'Escape') cancelConfirmation();
    if (confirmMode === 'hold' && !event.repeat && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      startHold();
    }
  }

  function onKeyUp(event: KeyboardEvent<HTMLButtonElement>) {
    if (confirmMode === 'hold' && (event.key === 'Enter' || event.key === ' ') && phaseRef.current === 'confirming') cancelConfirmation();
  }

  function onClick() {
    if (confirmMode === 'hold') return;
    if (phaseRef.current === 'idle') beginConfirmation();
    else if (phaseRef.current === 'confirming' && confirmMode === 'press') void confirmAction();
    else if (phaseRef.current === 'confirming' && confirmMode === 'countdown') cancelConfirmation();
    else if (phaseRef.current === 'done') void undoAction();
    else if (phaseRef.current === 'error') {
      changePhase('idle');
      beginConfirmation();
    }
  }

  const buttonText = phase === 'idle' ? label : phase === 'confirming' ? (confirmMode === 'hold' ? 'Hold to confirm' : confirmMode === 'countdown' ? 'Cancel confirmation' : confirmLabel) : phase === 'pending' ? pendingLabel : phase === 'done' ? (onUndo ? undoLabel : doneLabel) : errorLabel;
  const progressStyle = { '--confirm-progress': `${progress}` } as CSSProperties;
  const icon = phase === 'pending' ? (
    <svg className="confirm-morph-pending" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.25" opacity=".35" /><path d="M17.25 10a7.25 7.25 0 0 0-7.25-7.25" /></svg>
  ) : phase === 'done' ? (
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-8" /></svg>
  ) : phase === 'error' || phase === 'confirming' ? (
    <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.25" /><path d="M10 6.5v4.25m0 2.75h.01" /></svg>
  ) : (
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 10h12m-5-5 5 5-5 5" /></svg>
  );

  return (
    <>
      <style href="terminal-confirm-morph" precedence="default">{confirmMorphStyles}</style>
      <span className={`confirm-morph-wrap${className ? ` ${className}` : ''}`} ref={rootRef}>
        <button
          type="button"
          className={`confirm-morph-button confirm-morph-${tone}${phase === 'confirming' ? ' confirm-morph-confirming' : ''}`}
          aria-busy={phase === 'pending'}
          disabled={disabled || phase === 'pending' || (phase === 'done' && !onUndo)}
          style={progressStyle}
          onClick={onClick}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
        >
          <span>{buttonText}</span>
          <span className={`confirm-morph-mark${phase === 'pending' ? ' confirm-morph-pending' : ''}`} aria-hidden="true">{icon}</span>
          {phase === 'confirming' && <span className="confirm-morph-progress" aria-hidden="true" />}
        </button>
        <span className="confirm-morph-status" role="status" aria-live="polite">{announcement}</span>
      </span>
    </>
  );
}

export type { ConfirmMode, ConfirmMorphProps, ConfirmPhase, ConfirmTone };
