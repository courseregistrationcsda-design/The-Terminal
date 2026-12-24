'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';

export type CalendarView = 'day' | 'week' | 'month' | 'year';
export type CalendarEvent = { id: string; title: string; start: string; end?: string; description?: string; attendees?: string[]; color?: string };
export type CalendarProps = {
  events: CalendarEvent[];
  date?: Date | string;
  onDateChange?: (date: Date) => void;
  view?: CalendarView;
  onViewChange?: (view: CalendarView) => void;
  days?: number;
  startHour?: number;
  endHour?: number;
  today?: Date | string;
  onEventClick?: (event: CalendarEvent) => void;
  bar?: boolean;
  className?: string;
};

const styles = `
.ui-calendar{min-width:0;overflow:hidden;border:1px solid #E2E8F0;border-radius:16px;background:#FFFFFF;color:#0D2B3E;color-scheme:light;font-family:inherit}
.ui-calendar-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:14px;border-bottom:1px solid #E2E8F0}
.ui-calendar-title{margin:0;color:#0D2B3E;font-size:16px;font-weight:750;line-height:1.35}
.ui-calendar-subtitle{margin:3px 0 0;color:#64748B;font-size:11px}
.ui-calendar-controls{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.ui-calendar-button{display:inline-flex;min-width:44px;min-height:44px;align-items:center;justify-content:center;gap:6px;padding:8px 11px;border:1px solid #CBD5E1;border-radius:10px;background:#FFFFFF;color:#334155;font:inherit;font-size:12px;font-weight:650;cursor:pointer}
.ui-calendar-button:hover,.ui-calendar-button[aria-pressed="true"]{border-color:#0F5C6E;background:#F0F9FA;color:#0F5C6E}
.ui-calendar-button:focus-visible,.ui-calendar-event:focus-visible{outline:3px solid rgba(15,92,110,.24);outline-offset:2px}
.ui-calendar-nav-group{display:flex;gap:5px}
.ui-calendar-view-group{display:flex;gap:4px}
.ui-calendar-view-group .ui-calendar-button{min-width:48px}
.ui-calendar-scroll{max-width:100%;overflow:auto}
.ui-calendar-timegrid{display:grid;min-width:600px;grid-template-columns:64px repeat(var(--calendar-days),minmax(90px,1fr));position:relative}
.ui-calendar-time-head{position:sticky;top:0;z-index:5;display:flex;min-height:52px;align-items:center;justify-content:center;border-bottom:1px solid #E2E8F0;background:#F8FAFC;color:#64748B;font-size:10px;font-weight:700}
.ui-calendar-time-head[data-today="true"]{color:#0F5C6E}
.ui-calendar-time-label{position:relative;display:flex;height:68px;justify-content:flex-end;padding:0 9px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:10px;font-variant-numeric:tabular-nums}
.ui-calendar-time-label span{position:relative;top:-7px}
.ui-calendar-day-column{position:relative;border-right:1px solid #F1F5F9;background:repeating-linear-gradient(to bottom,transparent 0,transparent 67px,#F1F5F9 67px,#F1F5F9 68px)}
.ui-calendar-day-column:last-child{border-right:0}
.ui-calendar-event{position:absolute;right:4px;left:4px;z-index:2;display:block;min-height:44px;overflow:hidden;padding:6px 7px;border:1px solid color-mix(in srgb,var(--event-color) 28%,white);border-left:3px solid var(--event-color);border-radius:6px;background:color-mix(in srgb,var(--event-color) 10%,white);color:#0D2B3E;text-align:left;font:inherit;cursor:pointer}
.ui-calendar-event strong{display:block;overflow:hidden;font-size:10px;font-weight:700;line-height:1.35;text-overflow:ellipsis;white-space:nowrap}
.ui-calendar-event span{display:block;margin-top:2px;color:#475569;font-size:9px;line-height:1.3}
.ui-calendar-now{position:absolute;right:0;left:64px;z-index:4;height:2px;background:#0F5C6E;pointer-events:none}
.ui-calendar-now::before{position:absolute;top:-4px;left:-4px;width:10px;height:10px;border-radius:50%;background:#0F5C6E;content:""}
.ui-calendar-now-label{position:absolute;top:-16px;left:4px;padding:1px 4px;border-radius:4px;background:#0F5C6E;color:#FFFFFF;font-size:9px;font-weight:700;white-space:nowrap}
.ui-calendar-day-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(190px,250px)}
.ui-calendar-attendees{padding:14px;border-left:1px solid #E2E8F0;background:#F8FAFC}
.ui-calendar-attendees h3{margin:0;color:#0D2B3E;font-size:12px;font-weight:750}
.ui-calendar-attendees p{margin:7px 0 0;color:#475569;font-size:11px;line-height:1.5}
.ui-calendar-attendees ul{display:grid;gap:7px;margin:12px 0 0;padding:0;list-style:none}
.ui-calendar-attendees li{padding:8px 9px;border:1px solid #E2E8F0;border-radius:8px;background:#FFFFFF;color:#334155;font-size:11px;overflow-wrap:anywhere}
.ui-calendar-empty{padding:18px;color:#64748B;font-size:12px;text-align:center}
.ui-calendar-month{display:grid;min-width:560px;grid-template-columns:repeat(7,minmax(0,1fr));padding:10px;gap:4px}
.ui-calendar-month-head{display:flex;min-height:36px;align-items:center;justify-content:center;color:#64748B;font-size:10px;font-weight:700}
.ui-calendar-month-cell{min-height:88px;padding:6px;border:1px solid #F1F5F9;border-radius:8px;background:#FFFFFF}
.ui-calendar-month-cell[data-outside="true"]{background:#F8FAFC;color:#94A3B8}
.ui-calendar-month-cell[data-today="true"]{border-color:#0F5C6E}
.ui-calendar-month-date{display:flex;width:28px;height:28px;align-items:center;justify-content:center;border-radius:50%;color:#334155;font-size:11px;font-weight:650}
.ui-calendar-month-cell[data-today="true"] .ui-calendar-month-date{background:#0F5C6E;color:#FFFFFF}
.ui-calendar-month-event{display:block;width:100%;overflow:hidden;margin-top:3px;padding:3px 5px;border:0;min-height:44px;border-left:2px solid var(--event-color);border-radius:6px;background:color-mix(in srgb,var(--event-color) 10%,white);color:#334155;text-align:left;text-overflow:ellipsis;white-space:nowrap;font:inherit;font-size:9px;cursor:pointer}
.ui-calendar-year{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;padding:14px}
.ui-calendar-year-month{padding:11px;border:1px solid #E2E8F0;border-radius:10px;background:#FFFFFF}
.ui-calendar-year-month h3{margin:0 0 8px;color:#0D2B3E;font-size:12px;font-weight:700}
.ui-calendar-year-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}
.ui-calendar-year-day{display:grid;aspect-ratio:1;place-items:center;border-radius:5px;color:#475569;font-size:9px}
.ui-calendar-year-day[data-has-event="true"]{background:#DCEFF1;color:#0D2B3E;font-weight:700}
.ui-calendar-year-day[data-today="true"]{outline:1px solid #0F5C6E}
@media(max-width:760px){.ui-calendar-day-layout{grid-template-columns:minmax(0,1fr)}.ui-calendar-attendees{border-top:1px solid #E2E8F0;border-left:0}.ui-calendar-month-cell{min-height:64px;padding:4px}.ui-calendar-toolbar{align-items:flex-start}.ui-calendar-controls{justify-content:flex-start}}
@media(prefers-reduced-motion:reduce){.ui-calendar-button{transition:none}}
`;

const pad = (value: number) => String(value).padStart(2, '0');
function toDate(value?: Date | string) { return value instanceof Date ? value : value ? new Date(value) : new Date(); }
function dateKey(value: Date | string) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = toDate(value);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (type: string) => parts.find(item => item.type === type)?.value || '01';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function parseKey(value: string) { const [year, month, day] = value.split('-').map(Number); return new Date(Date.UTC(year, month - 1, day, 12)); }
function keyFromDate(value: Date) { return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`; }
function shiftKey(value: string, amount: number) { const date = parseKey(value); date.setUTCDate(date.getUTCDate() + amount); return keyFromDate(date); }
function weekday(value: string) { return parseKey(value).getUTCDay(); }
function monthStartKey(value: string) { return `${value.slice(0, 7)}-01`; }
function monthTitle(value: string) { return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(parseKey(value)); }
function eventKey(value: string) { const parsed = new Date(value); return Number.isNaN(parsed.getTime()) && !/^\d{4}-\d{2}-\d{2}$/.test(value) ? '' : dateKey(value); }
function eventOccursOn(event: CalendarEvent, key: string) { const start=eventKey(event.start); const end=event.end?eventKey(event.end)||start:start; return Boolean(start&&end&&key>=start&&key<=end); }
function clockParts(value: Date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(value);
  return { hour: Number(parts.find(part => part.type === 'hour')?.value || 0), minute: Number(parts.find(part => part.type === 'minute')?.value || 0) };
}
function timeLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'All day';
  try { return new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).format(date); } catch { return ''; }
}
function dateLabel(value: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) { return new Intl.DateTimeFormat('en-PH', { ...options, timeZone: 'UTC' }).format(parseKey(value)); }
function daysInMonth(value: string) { const date = parseKey(value); return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate(); }
function addMonthKey(value: string, amount: number) { const date = parseKey(value); return keyFromDate(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1, 12))); }

export function Calendar({ events, date, onDateChange, view, onViewChange, days = 7, startHour = 8, endHour = 18, today, onEventClick, bar = true, className = '' }: CalendarProps) {
  const controlledDate = date !== undefined && onDateChange !== undefined;
  const controlledView = view !== undefined && onViewChange !== undefined;
  const [internalDate, setInternalDate] = useState<Date | string>(() => date || today || new Date());
  const [internalView, setInternalView] = useState<CalendarView>(view || 'week');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [clock, setClock] = useState(() => new Date());
  const currentDate = controlledDate ? date : internalDate;
  const currentView = controlledView ? view : internalView;
  const selectedKey = dateKey(currentDate);
  const todayKey = dateKey(today || clock);
  const base = parseKey(selectedKey);
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth();
  const safeDays = Math.max(1, Math.min(14, Math.floor(days)));
  const safeStartHour = Math.max(0, Math.min(23, Math.floor(startHour)));
  const safeEndHour = Math.max(safeStartHour + 1, Math.min(24, Math.floor(endHour)));
  const dayKeys = useMemo(() => {
    if (currentView === 'day') return [selectedKey];
    const monday = (weekday(selectedKey) + 6) % 7;
    const first = currentView === 'week' ? shiftKey(selectedKey, -monday) : selectedKey;
    return Array.from({ length: currentView === 'week' ? safeDays : 1 }, (_, index) => shiftKey(first, index));
  }, [currentView, safeDays, selectedKey]);
  const scheduleEvents = useMemo(() => events.filter(event => {
    const first = eventKey(event.start);
    const last = event.end ? eventKey(event.end) : first;
    return dayKeys.some(key => key >= first && key <= last);
  }), [dayKeys, events]);
  const activeEvent = scheduleEvents.find(event => event.id === selectedEventId) || scheduleEvents[0];

  useEffect(() => { if (!controlledDate && date !== undefined) setInternalDate(date); }, [controlledDate, date]);
  useEffect(() => {
    const intervalId = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  function changeDate(next: Date) {
    if (!controlledDate) setInternalDate(next);
    onDateChange?.(next);
  }
  function changeView(next: CalendarView) {
    if (!controlledView) setInternalView(next);
    onViewChange?.(next);
  }
  function navigate(amount: number) {
    if (currentView === 'year') changeDate(new Date(Date.UTC(year + amount, month, base.getUTCDate(), 12)));
    else if (currentView === 'month') changeDate(new Date(Date.UTC(year, month + amount, 1, 12)));
    else changeDate(parseKey(shiftKey(selectedKey, amount * (currentView === 'week' ? safeDays : 1))));
  }
  function goToday() { changeDate(parseKey(todayKey)); }
  function eventButton(event: CalendarEvent, className: string, style?: CSSProperties) {
    return <button key={event.id} type="button" className={className} style={{ '--event-color': event.color || '#0F5C6E', ...style } as CSSProperties} onClick={() => { setSelectedEventId(event.id); onEventClick?.(event); }}><strong>{event.title}</strong><span>{timeLabel(event.start)}</span></button>;
  }

  const title = currentView === 'year' ? String(year) : currentView === 'month' ? monthTitle(monthStartKey(selectedKey)) : currentView === 'day' ? dateLabel(selectedKey, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : `${dateLabel(dayKeys[0], { month: 'short', day: 'numeric' })} – ${dateLabel(dayKeys[dayKeys.length - 1], { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const hours = Array.from({ length: safeEndHour - safeStartHour }, (_, index) => safeStartHour + index);

  return <section className={`ui-calendar${className ? ` ${className}` : ''}`}>
    <style href="ui-calendar" precedence="default">{styles}</style>
    {bar && <header className="ui-calendar-toolbar"><div><h2 className="ui-calendar-title">{title}</h2><p className="ui-calendar-subtitle">Asia/Manila · Registrar schedule</p></div><div className="ui-calendar-controls"><div className="ui-calendar-nav-group"><button type="button" className="ui-calendar-button" aria-label="Previous period" onClick={() => navigate(-1)}>‹</button><button type="button" className="ui-calendar-button" onClick={goToday}>Today</button><button type="button" className="ui-calendar-button" aria-label="Next period" onClick={() => navigate(1)}>›</button></div><div className="ui-calendar-view-group" role="group" aria-label="Calendar view">{(['day', 'week', 'month', 'year'] as const).map(item => <button key={item} type="button" className="ui-calendar-button" aria-pressed={currentView === item} onClick={() => changeView(item)}>{item[0].toUpperCase() + item.slice(1)}</button>)}</div></div></header>}
    {currentView === 'year' ? <div className="ui-calendar-year">{Array.from({ length: 12 }, (_, monthIndex) => {
      const monthKey = `${year}-${pad(monthIndex + 1)}-01`;
      const count = daysInMonth(monthKey);
      const offset = weekday(monthKey);
      return <article className="ui-calendar-year-month" key={monthKey}><h3>{monthTitle(monthKey)}</h3><div className="ui-calendar-year-grid">{Array.from({ length: offset }, (_, index) => <span key={`blank-${index}`} />)}{Array.from({ length: count }, (_, index) => {
        const key = `${monthKey.slice(0, 7)}-${pad(index + 1)}`;
        return <span className="ui-calendar-year-day" key={key} data-today={key === todayKey} data-has-event={events.some(event => eventOccursOn(event,key))}>{index + 1}</span>;
      })}</div></article>;
    })}</div> : currentView === 'month' ? <div className="ui-calendar-scroll"><div className="ui-calendar-month">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => <span className="ui-calendar-month-head" key={day}>{day}</span>)}{Array.from({ length: 42 }, (_, index) => {
      const first = parseKey(monthStartKey(selectedKey));
      const offset = first.getUTCDay();
      const current = new Date(Date.UTC(year, month, index - offset + 1, 12));
      const key = keyFromDate(current);
      const eventsOnDate = events.filter(event => eventOccursOn(event,key)).slice(0, 3);
      return <div className="ui-calendar-month-cell" key={key} data-outside={current.getUTCMonth() !== month} data-today={key === todayKey}><span className="ui-calendar-month-date">{current.getUTCDate()}</span>{eventsOnDate.map(event => <button type="button" key={event.id} className="ui-calendar-month-event" style={{ '--event-color': event.color || '#0F5C6E' } as CSSProperties} onClick={() => { setSelectedEventId(event.id); onEventClick?.(event); }}>{event.title}</button>)}</div>;
    })}</div></div> : <div className={currentView === 'day' ? 'ui-calendar-day-layout' : ''}><div className="ui-calendar-scroll"><div className="ui-calendar-timegrid" style={{ '--calendar-days': dayKeys.length } as CSSProperties}><div className="ui-calendar-time-head">GMT+8</div>{dayKeys.map(key => <div className="ui-calendar-time-head" data-today={key === todayKey} key={`head-${key}`}>{dateLabel(key)}</div>)}{hours.map(hour => <div key={`hour-${hour}`} className="ui-calendar-time-label" style={{ gridColumn: 1, gridRow: `${hour - safeStartHour + 2} / span 1` }}><span>{new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', hour: 'numeric', hour12: true }).format(new Date(Date.UTC(2000, 0, 1, hour)))}</span></div>)}{dayKeys.map((key, index) => <div key={`col-${key}`} className="ui-calendar-day-column" style={{ gridColumn: index + 2, gridRow: `2 / span ${hours.length}` }}>{(() => {
        const dayEvents=scheduleEvents.filter(event=>eventOccursOn(event,key));
        const positioned:Array<{event:CalendarEvent;startMinute:number;endMinute:number;top:number;height:number;lane:number}>=[];
        const laneEnds:number[]=[];
        const intervals=dayEvents.map(event=>{
          const startDate=new Date(event.start);const endDate=event.end?new Date(event.end):new Date(startDate.getTime()+30*60_000);
          const startKey=eventKey(event.start);const endKey=event.end?eventKey(event.end)||startKey:startKey;
          const startParts=startKey===key&&!Number.isNaN(startDate.getTime())?clockParts(startDate):{hour:safeStartHour,minute:0};
          const endParts=endKey===key&&!Number.isNaN(endDate.getTime())?clockParts(endDate):{hour:safeEndHour,minute:0};
          const startMinute=startParts.hour*60+startParts.minute;let endMinute=endParts.hour*60+endParts.minute;
          if(endMinute<=startMinute)endMinute=Math.min(safeEndHour*60,startMinute+30);
          return {event,startMinute,endMinute};
        }).sort((left,right)=>left.startMinute-right.startMinute||right.endMinute-left.endMinute);
        for(const interval of intervals){let lane=laneEnds.findIndex(endMinute=>endMinute<=interval.startMinute);if(lane<0)lane=laneEnds.length;laneEnds[lane]=interval.endMinute;positioned.push({...interval,lane,top:Math.max(0,(interval.startMinute-safeStartHour*60)*68/60),height:Math.max(44,(interval.endMinute-interval.startMinute)*68/60-3)});}
        return positioned.map(item=>{const cluster=positioned.filter(other=>other.startMinute<item.endMinute&&other.endMinute>item.startMinute);const laneCount=Math.max(1,...cluster.map(other=>other.lane+1));return eventButton(item.event,'ui-calendar-event',{top:item.top,height:item.height,left:`calc(4px + (100% - 12px) * ${item.lane} / ${laneCount})`,width:`calc((100% - 12px) / ${laneCount} - 2px)`,right:'auto'});});
      })()}</div>)}{dayKeys.includes(todayKey) && (() => { const { hour, minute } = clockParts(clock); if (hour < safeStartHour || hour >= safeEndHour) return null; const offset = dayKeys.indexOf(todayKey); return <div className="ui-calendar-now" style={{ top: `${52 + ((hour - safeStartHour) * 60 + minute) * 68 / 60}px`, left: `calc(64px + (100% - 64px) / ${dayKeys.length} * ${offset})`, width: `calc((100% - 64px) / ${dayKeys.length})` }}><span className="ui-calendar-now-label">Now</span></div>; })()}</div></div>{currentView === 'day' && <aside className="ui-calendar-attendees"><h3>{activeEvent?.title || 'Attendees'}</h3>{activeEvent ? <><p>{timeLabel(activeEvent.start)}{activeEvent.end ? ` – ${timeLabel(activeEvent.end)}` : ''}</p><ul>{(activeEvent.attendees || []).length ? activeEvent.attendees?.map((attendee, index) => <li key={`${attendee}-${index}`}>{attendee}</li>) : <li>No attendees listed.</li>}</ul></> : <p>Select an event to review its attendees.</p>}</aside>}</div>}
    {(currentView === 'day' || currentView === 'week') && scheduleEvents.length === 0 && <p className="ui-calendar-empty">No scheduled events for this period.</p>}
  </section>;
}
