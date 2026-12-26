'use client';

import { Fragment, useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';

type OtpStatus = 'idle' | 'verifying' | 'error' | 'success';
type OtpAlign = 'start' | 'center';

export type OtpInputProps = {
  length?: number;
  separator?: boolean | number;
  numeric?: boolean;
  masked?: boolean;
  onToggleMask?: () => void;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onComplete?: (value: string) => void;
  status?: OtpStatus;
  errorMessage?: string;
  clearOnError?: boolean;
  successLabel?: string;
  onResend?: () => void;
  resendIn?: number;
  align?: OtpAlign;
  disabled?: boolean;
  autoFocus?: boolean;
  label?: string;
  className?: string;
};

const otpStyles = `
.otp-root{--otp-ink:#0D2B3E;--otp-focus:#0F5C6E;--otp-error:#B42318;--otp-success:#15803D;color-scheme:light;color:#0D2B3E;font-family:inherit;width:100%;max-width:100%;container-type:inline-size}
.otp-label{display:block;margin:0 0 8px;color:#0D2B3E;font-size:12px;font-weight:600;line-height:1.4}
.otp-shell{position:relative;width:100%;min-height:48px}
.otp-cells{display:flex;align-items:center;justify-content:flex-start;gap:clamp(4px,2cqi,8px);width:100%;min-height:48px}
.otp-cells[data-align="center"]{justify-content:center}
.otp-cell{display:flex;flex:1 1 40px;align-items:center;justify-content:center;min-width:0;max-width:52px;height:48px;border:1px solid #CBD5E1;border-radius:10px;background:#FFFFFF;color:#0D2B3E;font-size:22px;font-weight:650;line-height:1;font-variant-numeric:tabular-nums;transition:border-color 160ms ease,box-shadow 160ms ease,background-color 180ms ease,opacity 180ms ease,transform 180ms ease}
.otp-cell[data-active="true"]{border-color:#0F5C6E;box-shadow:0 0 0 3px rgb(15 92 110 / 16%)}
.otp-separator{flex:0 0 8px;height:2px;border-radius:2px;background:#94A3B8}
.otp-input-overlay{position:absolute;z-index:2;inset:0;width:100%;height:100%;margin:0;padding:0;border:0;border-radius:10px;background:transparent;color:transparent;caret-color:transparent;font-family:inherit;font-size:16px;font-weight:400;line-height:1;letter-spacing:0;opacity:0;outline:none;cursor:text;user-select:text;-webkit-text-fill-color:transparent}
.otp-input-overlay::selection{background:transparent;color:transparent}
.otp-shell:focus-within .otp-cell[data-active="true"]{border-color:#0F5C6E;box-shadow:0 0 0 3px rgb(15 92 110 / 22%),0 0 14px rgb(15 92 110 / 12%);animation:otp-glide 180ms ease-out}
.otp-root[data-status="verifying"] .otp-cell{border-color:#0F5C6E;background:#F0F9FA}
.otp-root[data-status="error"] .otp-cells{animation:otp-shake 320ms ease-in-out}
.otp-root[data-status="error"] .otp-cell{border-color:#B42318;background:#FFF7F6}
.otp-root[data-status="success"] .otp-cells{opacity:0;transform:scale(.96)}
.otp-success-pill{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;border-radius:10px;background:#15803D;color:#FFFFFF;font-size:14px;font-weight:700;opacity:0;transform:scale(.94);transition:opacity 200ms ease,transform 200ms ease}
.otp-root[data-status="success"] .otp-success-pill{opacity:1;transform:scale(1)}
.otp-status{min-height:18px;margin:7px 0 0;color:#475569;font-size:12px;line-height:1.5}
.otp-status[data-kind="error"]{color:#B42318}
.otp-resend-row{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:8px;color:#475569;font-size:12px;line-height:1.5}
.otp-resend-button{padding:2px 0;border:0;background:transparent;color:#0F5C6E;font:inherit;font-weight:700;text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.otp-resend-button:disabled{color:#64748B;text-decoration:none;cursor:not-allowed}
.otp-root[aria-disabled="true"] .otp-cell{background:#F1F5F9;color:#64748B}
@keyframes otp-shake{0%,100%{transform:translateX(0)}22%{transform:translateX(-5px)}48%{transform:translateX(4px)}72%{transform:translateX(-2px)}}
@keyframes otp-glide{from{box-shadow:0 0 0 0 rgb(15 92 110 / 0%)}to{box-shadow:0 0 0 3px rgb(15 92 110 / 22%)}}
@container (max-width:350px){.otp-cells{gap:4px}.otp-cell{height:44px;border-radius:10px;font-size:20px}.otp-separator{flex-basis:6px}.otp-shell,.otp-cells{min-height:44px}.otp-success-pill{min-height:44px}}
@media(prefers-reduced-motion:reduce){.otp-root *, .otp-root *::before,.otp-root *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;scroll-behavior:auto!important;transition-duration:.01ms!important}}
`;

function normalize(value: string, numeric: boolean, length: number) {
  const filtered = numeric ? value.replace(/\D/g, '') : value;
  return filtered.slice(0, length);
}

export function OtpInput({
  length = 6,
  separator = false,
  numeric = true,
  masked = false,
  onToggleMask,
  value,
  defaultValue = '',
  onChange,
  onComplete,
  status = 'idle',
  errorMessage,
  clearOnError = true,
  successLabel = 'Verified',
  onResend,
  resendIn = 30,
  align = 'start',
  disabled = false,
  autoFocus = false,
  label = 'Verification code',
  className = '',
}: OtpInputProps) {
  const safeLength = Math.max(1, Math.floor(Number.isFinite(length) ? length : 6));
  const inputId = useId();
  const controlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(() => normalize(defaultValue, numeric, safeLength));
  const currentValue = normalize(controlled ? value : internalValue, numeric, safeLength);
  const [caret, setCaret] = useState(Math.min(currentValue.length, safeLength - 1));
  const [remaining, setRemaining] = useState(Math.max(0, Math.ceil(resendIn)));
  const inputRef = useRef<HTMLInputElement>(null);
  const completeValueRef = useRef('');
  const controlledRef = useRef(controlled);
  const onChangeRef = useRef(onChange);
  const onCompleteRef = useRef(onComplete);
  const onResendRef = useRef(onResend);
  const clearFrameRef = useRef<number | null>(null);
  const countdownFrameRef = useRef<number | null>(null);
  const errorClearedRef = useRef(false);
  controlledRef.current = controlled;
  onChangeRef.current = onChange;
  onCompleteRef.current = onComplete;
  onResendRef.current = onResend;

  const updateValue = useCallback((nextValue: string) => {
    if (!controlledRef.current) setInternalValue(nextValue);
    onChangeRef.current?.(nextValue);
    setCaret(Math.min(nextValue.length, safeLength - 1));
  }, [safeLength]);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextValue = normalize(event.currentTarget.value, numeric, safeLength);
    if (event.currentTarget.value !== nextValue) event.currentTarget.value = nextValue;
    updateValue(nextValue);
    if (nextValue.length < safeLength) completeValueRef.current = '';
    if (nextValue.length === safeLength && completeValueRef.current !== nextValue) {
      completeValueRef.current = nextValue;
      onCompleteRef.current?.(nextValue);
    }
  };

  const updateCaret = (input: HTMLInputElement) => {
    const position = input.selectionStart ?? 0;
    setCaret(Math.min(Math.max(position, 0), safeLength - 1));
  };

  useEffect(() => {
    if (status !== 'error') {
      errorClearedRef.current = false;
      return;
    }
    if (!clearOnError || errorClearedRef.current) return;
    errorClearedRef.current = true;
    clearFrameRef.current = window.requestAnimationFrame(() => {
      if (!controlledRef.current) setInternalValue('');
      onChangeRef.current?.('');
      completeValueRef.current = '';
      setCaret(0);
      clearFrameRef.current = null;
    });
    return () => {
      if (clearFrameRef.current !== null) window.cancelAnimationFrame(clearFrameRef.current);
      clearFrameRef.current = null;
    };
  }, [clearOnError, status]);

  const hasResend = Boolean(onResend);
  useEffect(() => {
    if (countdownFrameRef.current !== null) window.cancelAnimationFrame(countdownFrameRef.current);
    countdownFrameRef.current = null;
    const seconds = hasResend ? Math.max(0, Math.ceil(resendIn)) : 0;
    setRemaining(seconds);
    if (!hasResend || seconds === 0) return;
    const startedAt = performance.now();
    const tick = (timestamp: number) => {
      const nextRemaining = Math.max(0, seconds - Math.floor((timestamp - startedAt) / 1000));
      setRemaining(previous => previous === nextRemaining ? previous : nextRemaining);
      if (nextRemaining > 0) countdownFrameRef.current = window.requestAnimationFrame(tick);
      else countdownFrameRef.current = null;
    };
    countdownFrameRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (countdownFrameRef.current !== null) window.cancelAnimationFrame(countdownFrameRef.current);
      countdownFrameRef.current = null;
    };
  }, [hasResend, resendIn]);

  useEffect(() => () => {
    if (clearFrameRef.current !== null) window.cancelAnimationFrame(clearFrameRef.current);
    if (countdownFrameRef.current !== null) window.cancelAnimationFrame(countdownFrameRef.current);
  }, []);

  const resend = () => {
    if (disabled || status === 'verifying' || remaining > 0) return;
    const seconds = Math.max(0, Math.ceil(resendIn));
    if (countdownFrameRef.current !== null) window.cancelAnimationFrame(countdownFrameRef.current);
    countdownFrameRef.current = null;
    onResendRef.current?.();
    setRemaining(seconds);
    if (seconds === 0) return;
    const startedAt = performance.now();
    const tick = (timestamp: number) => {
      const nextRemaining = Math.max(0, seconds - Math.floor((timestamp - startedAt) / 1000));
      setRemaining(previous => previous === nextRemaining ? previous : nextRemaining);
      if (nextRemaining > 0) countdownFrameRef.current = window.requestAnimationFrame(tick);
      else countdownFrameRef.current = null;
    };
    countdownFrameRef.current = window.requestAnimationFrame(tick);
  };

  const splitAfter = separator === true
    ? Math.floor(safeLength / 2)
    : typeof separator === 'number' ? Math.floor(separator) : 0;
  const showSeparator = splitAfter > 0 && splitAfter < safeLength;
  const isDisabled = disabled || status === 'verifying' || status === 'success';
  const rootClass = ['otp-root', className].filter(Boolean).join(' ');
  const errorId = `${inputId}-error`;
  const messageId = `${inputId}-message`;

  return <div className={rootClass} data-status={status} aria-disabled={isDisabled}>
    <style href="ui-otp-input" precedence="default">{otpStyles}</style>
    <div className="flex items-center justify-between gap-3">
      <label className="otp-label" htmlFor={inputId} style={onToggleMask ? { marginBottom: 0 } : undefined}>{label}</label>
      {onToggleMask && <button type="button" onClick={onToggleMask} aria-pressed={!masked} className="text-xs font-medium text-slate-500 hover:text-slate-800">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="mr-1 inline h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {masked ? <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></> : <><path d="m3 3 18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a15.7 15.7 0 0 1-3 3.8M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7a10.2 10.2 0 0 0 4.2-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></>}
        </svg>{masked ? 'Show' : 'Hide'}
      </button>}
    </div>
    <div className="otp-shell">
      <input
        ref={inputRef}
        id={inputId}
        className="otp-input-overlay"
        type={masked ? 'password' : 'text'}
        value={currentValue}
        onChange={handleChange}
        onSelect={event => updateCaret(event.currentTarget)}
        onClick={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          const position = Math.min(safeLength, Math.floor(((event.clientX - bounds.left) / Math.max(bounds.width, 1)) * safeLength));
          event.currentTarget.setSelectionRange(position, position);
          updateCaret(event.currentTarget);
        }}
        onKeyUp={event => updateCaret(event.currentTarget)}
        maxLength={safeLength}
        inputMode={numeric ? 'numeric' : 'text'}
        pattern={numeric ? '[0-9]*' : undefined}
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        disabled={isDisabled}
        aria-label={label}
        aria-invalid={status === 'error'}
        aria-busy={status === 'verifying'}
        aria-describedby={status === 'error' && errorMessage ? errorId : messageId}
        spellCheck={false}
      />
      <div className="otp-cells" data-align={align} aria-hidden="true" style={{ '--otp-length': safeLength } as CSSProperties}>
        {Array.from({ length: safeLength }, (_, index) => <Fragment key={index}>
          {showSeparator && index === splitAfter && <span className="otp-separator" />}
          <span className="otp-cell" data-active={!isDisabled && caret === index}>
            {currentValue[index] ? (masked ? '•' : currentValue[index]) : ''}
          </span>
        </Fragment>)}
      </div>
      <div className="otp-success-pill" aria-hidden={status !== 'success'}><span aria-hidden="true">✓</span>{successLabel}</div>
    </div>
    {status === 'error' && errorMessage
      ? <p id={errorId} className="otp-status" data-kind="error" role="alert">{errorMessage}</p>
      : <p id={messageId} className="otp-status" aria-live="polite">{status === 'verifying' ? 'Verifying code…' : ''}</p>}
    {hasResend && <div className="otp-resend-row" aria-live="polite">
      <span>{remaining > 0 ? `Resend code in ${remaining}s` : 'You can request a new code.'}</span>
      {remaining === 0 && <button type="button" className="otp-resend-button" disabled={isDisabled} onClick={resend}>Resend code</button>}
    </div>}
  </div>;
}
