'use client';

import { useEffect, useId, useRef, useState } from 'react';

export type DateRangeValue = { start: string | null; end: string | null };
export type DateRangePreset = { id: string; label: string; value: DateRangeValue };
export type DateRangePickerProps = {
  value?: DateRangeValue;
  defaultValue?: DateRangeValue;
  onChange?: (value: DateRangeValue) => void;
  presets?: DateRangePreset[];
  minDate?: string;
  maxDate?: string;
  disabledDates?: string[];
  placeholder?: string;
  disabled?: boolean;
  align?: 'left' | 'right';
  className?: string;
};

const styles = `
.ui-date-range{position:relative;display:inline-flex;min-width:0;color:#0D2B3E;color-scheme:light;font-family:inherit}
.ui-date-range-trigger{display:flex;min-width:210px;min-height:44px;align-items:center;justify-content:space-between;gap:12px;padding:9px 12px;border:1px solid #CBD5E1;border-radius:10px;background:#FFFFFF;color:#0D2B3E;text-align:left;font-family:inherit;font-size:13px;line-height:1.35;cursor:pointer}
.ui-date-range-trigger:hover:not(:disabled),.ui-date-range-trigger[aria-expanded="true"]{border-color:#0F5C6E}
.ui-date-range-trigger:focus-visible,.ui-date-range-button:focus-visible,.ui-date-range-day:focus-visible{outline:3px solid rgba(15,92,110,.23);outline-offset:2px}
.ui-date-range-trigger:disabled{cursor:not-allowed;opacity:.55}
.ui-date-range-trigger-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ui-date-range-popover{position:absolute;top:calc(100% + 8px);z-index:70;width:min(700px,calc(100vw - 24px));padding:16px;border:1px solid #E2E8F0;border-radius:16px;background:#FFFFFF;box-shadow:0 18px 44px rgba(15,43,62,.18)}
.ui-date-range-popover[data-align="right"]{right:0}.ui-date-range-popover[data-align="left"]{left:0}
.ui-date-range-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.ui-date-range-presets{display:flex;flex-wrap:wrap;gap:6px}
.ui-date-range-button{display:inline-flex;min-height:44px;align-items:center;justify-content:center;gap:6px;padding:8px 12px;border:1px solid #CBD5E1;border-radius:10px;background:#FFFFFF;color:#334155;font:inherit;font-size:12px;font-weight:650;line-height:1.3;cursor:pointer}
.ui-date-range-button:hover:not(:disabled),.ui-date-range-button[data-selected="true"]{border-color:#0F5C6E;background:#F0F9FA;color:#0F5C6E}
.ui-date-range-button:disabled{cursor:not-allowed;opacity:.5}
.ui-date-range-month-nav{display:flex;align-items:center;gap:6px}
.ui-date-range-month-nav .ui-date-range-button{width:44px;padding:6px}
.ui-date-range-months{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin-top:14px}
.ui-date-range-month{min-width:0}
.ui-date-range-month-title{display:flex;min-height:40px;align-items:center;justify-content:center;color:#0D2B3E;font-size:14px;font-weight:700}
.ui-date-range-grid{display:grid;grid-template-columns:repeat(7,minmax(44px,1fr));gap:0}
.ui-date-range-weekday{display:grid;height:32px;place-items:center;color:#64748B;font-size:10px;font-weight:700}
.ui-date-range-day{position:relative;display:grid;min-width:44px;min-height:44px;place-items:center;border:1px solid transparent;border-radius:8px;background:transparent;color:#334155;font-family:inherit;font-size:12px;font-weight:550;cursor:pointer}
.ui-date-range-day:hover:not(:disabled){background:#F1F5F9}
.ui-date-range-day[data-start="true"],.ui-date-range-day[data-end="true"]{z-index:1;border-color:#0F5C6E;background:#0F5C6E;color:#FFFFFF;font-weight:750}
.ui-date-range-day[data-in-range="true"]{border-radius:0;background:#E6F2F4;color:#0D2B3E}
.ui-date-range-day[data-start="true"]{border-radius:8px 0 0 8px}.ui-date-range-day[data-end="true"]{border-radius:0 8px 8px 0}
.ui-date-range-day[data-start="true"][data-end="true"]{border-radius:8px}
.ui-date-range-day[data-today="true"]:not([data-start="true"]):not([data-end="true"]){border-color:#99C5CD}
.ui-date-range-day:disabled{color:#CBD5E1;cursor:not-allowed}
.ui-date-range-empty{min-width:44px;height:44px}
.ui-date-range-footer{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:14px;padding-top:12px;border-top:1px solid #E2E8F0}
.ui-date-range-summary{color:#475569;font-size:12px;line-height:1.4}
.ui-date-range-actions{display:flex;gap:8px}
.ui-date-range-apply{border-color:#0F5C6E;background:#0F5C6E;color:#FFFFFF}.ui-date-range-apply:hover:not(:disabled){border-color:#0D4C5B;background:#0D4C5B;color:#FFFFFF}
@media(max-width:620px){.ui-date-range-trigger{min-width:0;width:100%}.ui-date-range-months{grid-template-columns:minmax(0,1fr);gap:10px}.ui-date-range-popover{position:fixed;top:50%;left:50%;right:auto;width:min(520px,calc(100vw - 20px));max-height:calc(100dvh - 24px);overflow-y:auto;transform:translate(-50%,-50%)}.ui-date-range-footer{align-items:stretch}.ui-date-range-actions{width:100%}.ui-date-range-actions .ui-date-range-button{flex:1}}
`;

const weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const emptyRange: DateRangeValue = { start: null, end: null };

function isoDate(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function fromIso(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year || 2000, (month || 1) - 1, day || 1, 12));
}

function manilaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value || '01';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function monthStart(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 12));
}

function addMonths(date: Date, amount: number) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1, 12));
}

function shortDate(value: string | null) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(fromIso(value));
}

function monthLabel(date: Date) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(date);
}

function monthDays(date: Date) {
  const count = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const firstDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)).getUTCDay();
  const mondayOffset = (firstDay + 6) % 7;
  return { count, mondayOffset };
}

export function DateRangePicker({ value, defaultValue = emptyRange, onChange, presets = [], minDate, maxDate, disabledDates = [], placeholder = 'Select date range', disabled = false, align = 'left', className = '' }: DateRangePickerProps) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef(false);
  const controlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<DateRangeValue>(defaultValue);
  const currentValue = controlled ? value : internalValue;
  const [draft, setDraft] = useState<DateRangeValue>(currentValue);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  openRef.current = open;
  const [visibleMonth, setVisibleMonth] = useState(() => monthStart(fromIso(currentValue.start || manilaToday())));
  const [activeStart, setActiveStart] = useState(true);

  useEffect(() => setDraft(currentValue), [currentValue.start, currentValue.end]);
  useEffect(() => {
    if (!open) {
      if (restoreFocusRef.current) {
        restoreFocusRef.current = false;
        const frame = window.requestAnimationFrame(() => triggerRef.current?.focus());
        return () => window.cancelAnimationFrame(frame);
      }
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const selected = popoverRef.current?.querySelector<HTMLElement>('.ui-date-range-day[aria-pressed="true"]');
      const first = popoverRef.current?.querySelector<HTMLElement>('.ui-date-range-day:not(:disabled)');
      (selected || first || popoverRef.current?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus();
    });
    const onPointerDown = (event: PointerEvent) => { if (event.target instanceof Node && !rootRef.current?.contains(event.target)) closePicker(false); };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closePicker(); return; }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(popoverRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') || []);
      if (!focusable.length) { event.preventDefault(); popoverRef.current?.focus(); return; }
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !popoverRef.current?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !popoverRef.current?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => { window.cancelAnimationFrame(frame); document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown); };
  }, [open]);

  function closePicker(restoreFocus = true) { if(!openRef.current)return;restoreFocusRef.current = restoreFocus; setOpen(false); }

  function commit(next: DateRangeValue) {
    if (!controlled) setInternalValue(next);
    setDraft(next);
    onChange?.(next);
  }

  function chooseDate(date: string) {
    if (activeStart || !draft.start || draft.end) { setDraft({ start: date, end: null }); setActiveStart(false); return; }
    if (date < draft.start) setDraft({ start: date, end: null });
    else setDraft({ start: draft.start, end: date });
    setActiveStart(true);
  }

  function presetRange(preset: DateRangePreset) {
    setDraft(preset.value);
    setActiveStart(!preset.value.start || Boolean(preset.value.end));
    if (preset.value.start) setVisibleMonth(monthStart(fromIso(preset.value.start)));
  }

  function clear() {
    commit(emptyRange);
    setActiveStart(true);
    closePicker();
  }

  function apply() {
    if (!draft.start || !draft.end) return;
    commit(draft);
    closePicker();
  }

  const label = currentValue.start && currentValue.end ? `${shortDate(currentValue.start)} – ${shortDate(currentValue.end)}` : currentValue.start ? `${shortDate(currentValue.start)} – …` : '';

  return <div ref={rootRef} className={`ui-date-range${className ? ` ${className}` : ''}`}>
    <style href="ui-date-range-picker" precedence="default">{styles}</style>
    <button ref={triggerRef} id={`${id}-trigger`} type="button" className="ui-date-range-trigger" aria-haspopup="dialog" aria-expanded={open} aria-controls={`${id}-popover`} disabled={disabled} onClick={() => { if(open){closePicker();return;}restoreFocusRef.current=false;setDraft(currentValue);setVisibleMonth(monthStart(fromIso(currentValue.start || manilaToday())));setOpen(true); }}>
      <span className="ui-date-range-trigger-text">{label || placeholder}</span><span aria-hidden="true">▦</span>
    </button>
    {open && <section ref={popoverRef} tabIndex={-1} id={`${id}-popover`} className="ui-date-range-popover" data-align={align} role="dialog" aria-label="Choose a date range" aria-modal="true">
      <div className="ui-date-range-top"><div className="ui-date-range-presets">{presets.map(preset => <button key={preset.id} type="button" className="ui-date-range-button" onClick={() => presetRange(preset)}>{preset.label}</button>)}</div><div className="ui-date-range-month-nav"><button type="button" className="ui-date-range-button" aria-label="Previous month" onClick={() => setVisibleMonth(month => addMonths(month, -1))}>‹</button><button type="button" className="ui-date-range-button" aria-label="Next month" onClick={() => setVisibleMonth(month => addMonths(month, 1))}>›</button></div></div>
      <div className="ui-date-range-months">{[visibleMonth, addMonths(visibleMonth, 1)].map(month => {
        const { count, mondayOffset } = monthDays(month);
        const monthKey = `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, '0')}`;
        return <div className="ui-date-range-month" key={monthKey}><h3 className="ui-date-range-month-title">{monthLabel(month)}</h3><div className="ui-date-range-grid" role="grid" aria-label={monthLabel(month)}>{weekdays.map((day, index) => <span className="ui-date-range-weekday" role="columnheader" key={`${day}-${index}`}>{day}</span>)}{Array.from({ length: mondayOffset }, (_, index) => <span className="ui-date-range-empty" key={`empty-${index}`} />)}{Array.from({ length: count }, (_, index) => {
          const day = index + 1;
          const iso = `${monthKey}-${String(day).padStart(2, '0')}`;
          const rangeStart = draft.start === iso;
          const rangeEnd = draft.end === iso;
          const inRange = Boolean(draft.start && draft.end && iso > draft.start && iso < draft.end);
          const isDisabled = Boolean((minDate && iso < minDate) || (maxDate && iso > maxDate) || disabledDates.includes(iso));
          return <button key={iso} type="button" className="ui-date-range-day" aria-label={new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'full' }).format(fromIso(iso))} aria-pressed={rangeStart || rangeEnd || inRange} data-start={rangeStart} data-end={rangeEnd} data-in-range={inRange} data-today={iso === manilaToday()} disabled={isDisabled} onClick={() => chooseDate(iso)}>{day}</button>;
        })}</div></div>;
      })}</div>
      <div className="ui-date-range-footer"><span className="ui-date-range-summary" aria-live="polite">{draft.start ? `${shortDate(draft.start)}${draft.end ? ` – ${shortDate(draft.end)}` : ' – choose an end date'}` : 'Choose a start date'}</span><div className="ui-date-range-actions"><button type="button" className="ui-date-range-button" onClick={clear}>Clear</button><button type="button" className="ui-date-range-button ui-date-range-apply" disabled={!draft.start || !draft.end} onClick={apply}>Apply</button></div></div>
    </section>}
  </div>;
}
