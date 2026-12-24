import type { ReactNode } from 'react';

export type KpiBoardItem = {
  id: string;
  label: string;
  value: ReactNode;
  delta?: string;
  deltaTone?: 'positive' | 'warning' | 'neutral';
  sparkline?: number[];
  subtitle?: string;
};

export type KpiBoardProps = {
  items: KpiBoardItem[];
  activeId?: string;
  onSelect?: (id: string) => void;
  className?: string;
};

const styles = `
.ui-kpi-board{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px;min-width:0;color:#0D2B3E;color-scheme:light;font-family:inherit}
.ui-kpi-card{position:relative;display:flex;min-width:0;min-height:146px;flex-direction:column;align-items:stretch;gap:12px;padding:16px;border:1px solid #E2E8F0;border-radius:16px;background:#FFFFFF;text-align:left;color:inherit;box-shadow:0 4px 14px rgba(15,43,62,.04);transition:border-color .16s ease,box-shadow .16s ease,transform .16s ease}
button.ui-kpi-card{width:100%;cursor:pointer;font:inherit}
.ui-kpi-card:hover{border-color:#94A3B8;box-shadow:0 8px 20px rgba(15,43,62,.08);transform:translateY(-1px)}
.ui-kpi-card:focus-visible{outline:3px solid rgba(15,92,110,.24);outline-offset:2px}
.ui-kpi-card[data-active="true"]{border:2px solid #0F5C6E;padding:15px;box-shadow:0 0 0 3px rgba(15,92,110,.08)}
.ui-kpi-head{display:flex;min-width:0;align-items:flex-start;justify-content:space-between;gap:10px}
.ui-kpi-label{min-width:0;color:#475569;font-size:12px;font-weight:650;line-height:1.45}
.ui-kpi-delta{flex:0 0 auto;padding:4px 7px;border:1px solid transparent;border-radius:6px;font-size:10px;font-weight:700;line-height:1.2}
.ui-kpi-delta-positive{border-color:#BBF7D0;background:#F0FDF4;color:#166534}
.ui-kpi-delta-warning{border-color:#FDE68A;background:#FFFBEB;color:#92400E}
.ui-kpi-delta-neutral{border-color:#E2E8F0;background:#F1F5F9;color:#475569}
.ui-kpi-value-row{display:flex;min-width:0;flex:1;align-items:center;justify-content:space-between;gap:8px}
.ui-kpi-value{min-width:0;overflow-wrap:anywhere;color:#0D2B3E;font-size:clamp(24px,4vw,32px);font-weight:750;letter-spacing:-.035em;line-height:1.1;font-variant-numeric:tabular-nums}
.ui-kpi-sparkline{width:74px;height:32px;flex:0 0 74px;overflow:visible;color:#0F5C6E}
.ui-kpi-subtitle{margin-top:auto;color:#64748B;font-size:11px;line-height:1.45}
@media(prefers-reduced-motion:reduce){.ui-kpi-card{transition:none}.ui-kpi-card:hover{transform:none}}
`;

function Sparkline({ values, label }: { values: number[]; label: string }) {
  const safe = values.map(value => Number.isFinite(value) ? value : 0);
  const low = Math.min(...safe);
  const high = Math.max(...safe);
  const spread = high - low || 1;
  const points = safe.map((value, index) => `${safe.length < 2 ? 0 : index * 100 / (safe.length - 1)},${27 - ((value - low) / spread) * 22}`).join(' ');
  return <svg className="ui-kpi-sparkline" viewBox="0 0 100 32" role="img" aria-label={`${label} trend`}>
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

export function KpiBoard({ items, activeId, onSelect, className = '' }: KpiBoardProps) {
  return <>
    <style href="ui-kpi-board" precedence="default">{styles}</style>
    <div className={`ui-kpi-board${className ? ` ${className}` : ''}`}>
      {items.map(item => {
        const content = <>
          <span className="ui-kpi-head"><span className="ui-kpi-label">{item.label}</span>{item.delta && <span className={`ui-kpi-delta ui-kpi-delta-${item.deltaTone || 'neutral'}`}>{item.delta}</span>}</span>
          <span className="ui-kpi-value-row"><span className="ui-kpi-value">{item.value}</span>{item.sparkline && item.sparkline.length > 1 && <Sparkline values={item.sparkline} label={item.label} />}</span>
          {item.subtitle && <span className="ui-kpi-subtitle">{item.subtitle}</span>}
        </>;
        return onSelect
          ? <button key={item.id} type="button" className="ui-kpi-card" data-active={activeId === item.id} aria-pressed={activeId === item.id} onClick={() => onSelect(item.id)}>{content}</button>
          : <article key={item.id} className="ui-kpi-card" data-active={activeId === item.id}>{content}</article>;
      })}
    </div>
  </>;
}
