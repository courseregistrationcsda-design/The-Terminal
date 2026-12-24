"use client";

import { useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

type TimelineTone = 'neutral' | 'success' | 'danger';
type TimelineEvent = {
  id: string;
  at: string | number | Date;
  actor?: string;
  title: ReactNode;
  meta?: ReactNode;
  detail?: ReactNode;
  tone?: TimelineTone;
};
type TimelineProps = {
  events: readonly TimelineEvent[];
  label: string;
  timeZone?: string;
  locale?: string;
  maxHeight?: CSSProperties['maxHeight'];
  defaultExpanded?: boolean;
  className?: string;
};

type GroupedEvents = { key: string; label: string; events: TimelineEvent[] };

const timelineStyles = `
.ui-timeline{width:100%;min-width:0;overflow-y:auto;color:#344054}
.ui-timeline-group+.ui-timeline-group{margin-top:22px}
.ui-timeline-day{margin:0 0 10px;padding:0 0 7px;border-bottom:1px solid #eaecf0;color:#667085;font-size:11px;font-weight:700;letter-spacing:.045em;text-transform:uppercase}
.ui-timeline-list{display:grid;gap:2px;margin:0;padding:0;list-style:none}
.ui-timeline-item{position:relative;display:grid;grid-template-columns:18px minmax(0,1fr);gap:10px;padding:7px 0}
.ui-timeline-rail{position:relative;display:flex;justify-content:center}
.ui-timeline-rail:after{position:absolute;top:13px;bottom:-11px;width:1px;background:#eaecf0;content:""}
.ui-timeline-item:last-child .ui-timeline-rail:after{display:none}
.ui-timeline-marker{position:relative;z-index:1;display:block;width:9px;height:9px;margin-top:4px;border:2px solid #98a2b3;border-radius:50%;background:#fff}
.ui-timeline-marker-success{border-color:#12b76a;background:#ecfdf3}
.ui-timeline-marker-danger{border-color:#f04438;background:#fef3f2}
.ui-timeline-trigger{display:flex;width:100%;min-height:44px;align-items:center;justify-content:space-between;gap:12px;padding:0;border:0;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}
.ui-timeline-trigger:focus-visible{outline:2px solid #2563eb;outline-offset:4px;border-radius:10px}
.ui-timeline-copy{min-width:0;flex:1}
.ui-timeline-title{display:block;color:#1d2939;font-size:13px;font-weight:600;line-height:1.4}
.ui-timeline-meta{display:block;margin-top:2px;color:#667085;font-size:11px;line-height:1.4}
.ui-timeline-actor{color:#475467;font-weight:600}
.ui-timeline-time{flex:0 0 auto;color:#667085;font-size:11px;font-variant-numeric:tabular-nums;line-height:1.4;white-space:nowrap}
.ui-timeline-detail{margin:8px 0 2px;padding:10px 12px;border:1px solid #eaecf0;border-radius:16px;background:#f9fafb;color:#475467;font-size:12px;line-height:1.55}
.ui-timeline-detail>:first-child{margin-top:0}
.ui-timeline-detail>:last-child{margin-bottom:0}
.ui-timeline-empty{padding:12px 0;color:#667085;font-size:12px}
@media(max-width:420px){.ui-timeline-group+.ui-timeline-group{margin-top:16px}.ui-timeline-item{grid-template-columns:16px minmax(0,1fr);gap:8px;padding:6px 0}.ui-timeline-detail{padding:9px 10px}.ui-timeline-time{font-size:10px}}
`;

function asDate(value: string | number | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function Timeline({ events, label, timeZone = 'Asia/Manila', locale = 'en-PH', maxHeight, defaultExpanded = false, className = '' }: TimelineProps) {
  const idPrefix = useId();
  const itemButtonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => defaultExpanded ? new Set(events.filter((event) => event.detail != null).map((event) => event.id)) : new Set());
  const grouped = useMemo(() => {
    const dayFormatter = new Intl.DateTimeFormat(locale, { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    const labelFormatter = new Intl.DateTimeFormat(locale, { timeZone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const sorted = [...events].sort((left, right) => (asDate(right.at)?.getTime() ?? 0) - (asDate(left.at)?.getTime() ?? 0));
    const groups = new Map<string, GroupedEvents>();
    for (const event of sorted) {
      const date = asDate(event.at);
      const parts = date ? dayFormatter.formatToParts(date) : [];
      const part = (type: string) => parts.find((item) => item.type === type)?.value ?? 'unknown';
      const key = date ? `${part('year')}-${part('month')}-${part('day')}` : `unknown-${event.id}`;
      const group = groups.get(key);
      if (group) group.events.push(event);
      else groups.set(key, { key, label: date ? labelFormatter.format(date) : 'Date unavailable', events: [event] });
    }
    return [...groups.values()];
  }, [events, locale, timeZone]);
  const orderedEvents = grouped.flatMap((group) => group.events);

  function toggle(id: string) {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const nextIndex = Math.max(0, Math.min(orderedEvents.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
    itemButtonsRef.current[nextIndex]?.focus();
  }

  let flatIndex = 0;
  const style: CSSProperties = maxHeight === undefined ? {} : { maxHeight, overflowY: 'auto' };
  const timeFormatter = new Intl.DateTimeFormat(locale, { timeZone, hour: 'numeric', minute: '2-digit' });

  return (
    <>
      <style href="terminal-timeline" precedence="default">{timelineStyles}</style>
      <div className={`ui-timeline${className ? ` ${className}` : ''}`} role="region" aria-label={label} style={style}>
        {grouped.length === 0 && <div className="ui-timeline-empty">No activity yet.</div>}
        {grouped.map((group) => (
          <section className="ui-timeline-group" key={group.key} aria-label={group.label}>
            <h3 className="ui-timeline-day">{group.label}</h3>
            <ol className="ui-timeline-list">
              {group.events.map((event) => {
                const index = flatIndex++;
                const expanded = expandedIds.has(event.id);
                const detailId = `${idPrefix}-detail-${index}`;
                const date = asDate(event.at);
                return (
                  <li className="ui-timeline-item" key={`${event.id}-${index}`}>
                    <span className="ui-timeline-rail" aria-hidden="true"><span className={`ui-timeline-marker${event.tone ? ` ui-timeline-marker-${event.tone}` : ''}`} /></span>
                    <div className="ui-timeline-copy">
                      <button
                        ref={(element) => { itemButtonsRef.current[index] = element; }}
                        type="button"
                        className="ui-timeline-trigger"
                        aria-expanded={event.detail != null ? expanded : undefined}
                        aria-controls={event.detail != null ? detailId : undefined}
                        onClick={() => { if (event.detail != null) toggle(event.id); }}
                        onKeyDown={(keyboardEvent) => handleKeyDown(keyboardEvent, index)}
                      >
                        <span className="ui-timeline-copy">
                          <span className="ui-timeline-title">{event.title}</span>
                          {(event.actor || event.meta) && <span className="ui-timeline-meta">{event.actor && <span className="ui-timeline-actor">{event.actor}</span>}{event.actor && event.meta ? ' · ' : ''}{event.meta}</span>}
                        </span>
                        {date && <time className="ui-timeline-time" dateTime={date.toISOString()}>{timeFormatter.format(date)}</time>}
                      </button>
                      {expanded && event.detail != null && <div className="ui-timeline-detail" id={detailId}>{event.detail}</div>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </>
  );
}

export type { TimelineEvent, TimelineProps, TimelineTone };
