'use client';

import { useMemo, useState } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';

export type AgentGalleryItem = {
  id: string;
  name: string;
  category: string;
  description: string;
  status: 'live' | 'online' | 'paused';
  metricLabel?: string;
  metricValue?: string | number;
  actionLabel?: string;
  onAction?: () => void;
};

export type AgentGalleryProps = { items: AgentGalleryItem[]; categories?: string[]; className?: string };

const styles = `
.ui-agent-gallery{min-width:0;color:#0D2B3E;color-scheme:light;font-family:inherit}
.ui-agent-filters{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px}
.ui-agent-filter{display:inline-flex;min-height:44px;align-items:center;justify-content:center;gap:6px;padding:8px 13px;border:1px solid #CBD5E1;border-radius:10px;background:#FFFFFF;color:#475569;font:inherit;font-size:12px;font-weight:650;cursor:pointer;transition:border-color .16s ease,background-color .16s ease,color .16s ease}
.ui-agent-filter:hover,.ui-agent-filter:focus-visible{border-color:#0F5C6E;color:#0F5C6E}
.ui-agent-filter[aria-pressed="true"]{border-color:#0F5C6E;background:#0F5C6E;color:#FFFFFF}
.ui-agent-filter:focus-visible,.ui-agent-action:focus-visible{outline:3px solid rgba(15,92,110,.22);outline-offset:2px}
.ui-agent-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr));gap:12px}
.ui-agent-card{display:flex;min-width:0;flex-direction:column;gap:13px;padding:16px;border:1px solid #E2E8F0;border-radius:16px;background:#FFFFFF;box-shadow:0 5px 16px rgba(15,43,62,.05)}
.ui-agent-head{display:flex;min-width:0;align-items:center;gap:11px}
.ui-agent-title-wrap{min-width:0;flex:1}
.ui-agent-name{margin:0;overflow-wrap:anywhere;color:#0D2B3E;font-size:14px;font-weight:700;line-height:1.35}
.ui-agent-category{margin:3px 0 0;color:#64748B;font-size:11px;line-height:1.4}
.ui-agent-card-body{flex:1;margin:0;color:#475569;font-size:12px;line-height:1.6}
.ui-agent-metric{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding-top:10px;border-top:1px solid #F1F5F9;color:#64748B;font-size:11px}
.ui-agent-metric strong{color:#0D2B3E;font-size:15px;font-weight:750;font-variant-numeric:tabular-nums}
.ui-agent-footer{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.ui-agent-action{display:inline-flex;min-height:44px;align-items:center;justify-content:center;padding:8px 12px;border:1px solid #0F5C6E;border-radius:10px;background:#0F5C6E;color:#FFFFFF;font:inherit;font-size:12px;font-weight:650;cursor:pointer}
.ui-agent-action:hover{background:#0D4C5B}
.ui-agent-empty{padding:18px;border:1px dashed #CBD5E1;border-radius:16px;color:#64748B;font-size:13px;text-align:center}
@media(prefers-reduced-motion:reduce){.ui-agent-filter{transition:none}}
`;

const toneByStatus = { live: 'success', online: 'info', paused: 'neutral' } as const;

export function AgentGallery({ items, categories, className = '' }: AgentGalleryProps) {
  const options = useMemo(() => categories?.length ? categories : [...new Set(items.map(item => item.category))], [categories, items]);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const visible = selectedCategory === 'All' ? items : items.filter(item => item.category === selectedCategory);
  return <section className={`ui-agent-gallery${className ? ` ${className}` : ''}`}>
    <style href="ui-agent-gallery" precedence="default">{styles}</style>
    <div className="ui-agent-filters" role="group" aria-label="Filter intake pipelines">
      {['All', ...options].map(category => <button key={category} type="button" className="ui-agent-filter" aria-pressed={selectedCategory === category} onClick={() => setSelectedCategory(category)}>{category}</button>)}
    </div>
    {visible.length ? <div className="ui-agent-grid">{visible.map(item => <article className="ui-agent-card" key={item.id}>
      <header className="ui-agent-head"><Avatar name={item.name} seed={item.id} size="lg" shape="rounded" kind="agent" working={item.status === 'live'} status={item.status === 'paused' ? 'offline' : 'online'} /><div className="ui-agent-title-wrap"><h3 className="ui-agent-name">{item.name}</h3><p className="ui-agent-category">{item.category}</p></div><Badge tone={toneByStatus[item.status]} live={item.status === 'live'}>{item.status === 'live' ? 'Live' : item.status === 'online' ? 'Online' : 'Paused'}</Badge></header>
      <p className="ui-agent-card-body">{item.description}</p>
      {(item.metricLabel || item.metricValue !== undefined) && <div className="ui-agent-metric"><span>{item.metricLabel || 'Current metric'}</span><strong>{item.metricValue ?? '—'}</strong></div>}
      {item.actionLabel && item.onAction && <footer className="ui-agent-footer"><span aria-hidden="true" /> <button type="button" className="ui-agent-action" onClick={item.onAction}>{item.actionLabel}</button></footer>}
    </article>)}</div> : <p className="ui-agent-empty">No intake pipelines match this category.</p>}
  </section>;
}
