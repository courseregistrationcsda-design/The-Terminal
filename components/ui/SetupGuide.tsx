'use client';

import { useMemo, useState } from 'react';

export type SetupGuideTask = { id: string; title: string; description?: string };
export type SetupGuideGroup = { id: string; title: string; description?: string; tasks: SetupGuideTask[] };
export type SetupGuideProps = {
  title?: string;
  description?: string;
  groups: SetupGuideGroup[];
  completedIds?: string[];
  defaultCompletedIds?: string[];
  onToggleTask?: (id: string, completed: boolean) => void;
  onDismiss?: () => void;
  className?: string;
};

const styles = `
.ui-setup-guide{min-width:0;padding:16px;border:1px solid #E2E8F0;border-radius:16px;background:#FFFFFF;color:#0D2B3E;color-scheme:light;font-family:inherit;box-shadow:0 6px 18px rgba(15,43,62,.05)}
.ui-setup-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.ui-setup-title{margin:0;color:#0D2B3E;font-size:16px;font-weight:750;line-height:1.35}
.ui-setup-description{margin:5px 0 0;color:#64748B;font-size:12px;line-height:1.55}
.ui-setup-dismiss,.ui-setup-group-button,.ui-setup-task{border-radius:10px}
.ui-setup-dismiss{display:inline-flex;min-height:44px;align-items:center;justify-content:center;padding:8px 12px;border:1px solid #CBD5E1;background:#FFFFFF;color:#475569;font:inherit;font-size:12px;font-weight:650;cursor:pointer}
.ui-setup-dismiss:hover{border-color:#0F5C6E;color:#0F5C6E}
.ui-setup-progress{margin-top:14px}
.ui-setup-progress-line{display:flex;align-items:center;justify-content:space-between;gap:8px;color:#475569;font-size:11px;font-weight:650}
.ui-setup-progress-track{height:8px;margin-top:7px;overflow:hidden;border-radius:999px;background:#E2E8F0}
.ui-setup-progress-fill{height:100%;border-radius:inherit;background:#0F5C6E;transition:width .3s ease}
.ui-setup-groups{display:grid;gap:9px;margin-top:14px}
.ui-setup-group{overflow:hidden;border:1px solid #E2E8F0;border-radius:12px;background:#FFFFFF}
.ui-setup-group-button{display:flex;width:100%;min-height:44px;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border:0;background:#F8FAFC;color:#0D2B3E;text-align:left;font:inherit;cursor:pointer}
.ui-setup-group-button:hover{background:#F1F5F9}
.ui-setup-group-title{font-size:12px;font-weight:700}
.ui-setup-group-count{flex:0 0 auto;color:#64748B;font-size:10px;font-variant-numeric:tabular-nums}
.ui-setup-group-description{margin:0;padding:10px 12px 0;color:#64748B;font-size:11px;line-height:1.5}
.ui-setup-task-list{display:grid;gap:2px;padding:6px}
.ui-setup-task{display:flex;width:100%;min-height:44px;align-items:flex-start;gap:10px;padding:9px;border:0;background:#FFFFFF;color:#334155;text-align:left;font:inherit;cursor:pointer}
.ui-setup-task:hover{background:#F8FAFC}
.ui-setup-checkbox{display:grid;width:16px;height:16px;flex:0 0 16px;place-items:center;margin-top:1px;border:1px solid #94A3B8;border-radius:6px;background:#FFFFFF;color:#FFFFFF;font-size:10px;font-weight:800;line-height:1}
.ui-setup-task[aria-checked="true"] .ui-setup-checkbox{border-color:#0F5C6E;background:#0F5C6E}
.ui-setup-task-copy{min-width:0;flex:1}
.ui-setup-task-title{position:relative;display:inline;color:#0D2B3E;font-size:12px;font-weight:650;line-height:1.5}
.ui-setup-task-title::after{position:absolute;top:50%;right:0;left:0;height:1px;background:#64748B;content:"";transform:scaleX(0);transform-origin:left;transition:transform .25s ease}
.ui-setup-task[aria-checked="true"] .ui-setup-task-title{color:#64748B}
.ui-setup-task[aria-checked="true"] .ui-setup-task-title::after{transform:scaleX(1)}
.ui-setup-task-description{display:block;margin-top:2px;color:#64748B;font-size:11px;line-height:1.45}
.ui-setup-complete{margin:12px 0 0;color:#0F5C6E;font-size:12px;font-weight:700}
.ui-setup-dismiss:focus-visible,.ui-setup-group-button:focus-visible,.ui-setup-task:focus-visible{outline:3px solid rgba(15,92,110,.23);outline-offset:2px}
@media(prefers-reduced-motion:reduce){.ui-setup-progress-fill,.ui-setup-task-title::after{transition:none}}
`;

export function SetupGuide({ title = 'Setup guide', description, groups, completedIds, defaultCompletedIds = [], onToggleTask, onDismiss, className = '' }: SetupGuideProps) {
  const controlled = completedIds !== undefined;
  const [internalCompleted, setInternalCompleted] = useState(() => new Set(defaultCompletedIds));
  const [expandedGroups, setExpandedGroups] = useState(() => new Set(groups.map(group => group.id)));
  const completed = useMemo(() => controlled ? new Set(completedIds) : internalCompleted, [completedIds, controlled, internalCompleted]);
  const tasks = groups.flatMap(group => group.tasks);
  const doneCount = tasks.filter(task => completed.has(task.id)).length;
  const progress = tasks.length ? Math.round(doneCount / tasks.length * 100) : 0;

  function toggleTask(id: string) {
    const next = !completed.has(id);
    if (!controlled) setInternalCompleted(current => { const updated = new Set(current); next ? updated.add(id) : updated.delete(id); return updated; });
    onToggleTask?.(id, next);
  }

  function toggleGroup(id: string) {
    setExpandedGroups(current => { const updated = new Set(current); updated.has(id) ? updated.delete(id) : updated.add(id); return updated; });
  }

  return <section className={`ui-setup-guide${className ? ` ${className}` : ''}`}>
    <style href="ui-setup-guide" precedence="default">{styles}</style>
    <header className="ui-setup-head"><div><h2 className="ui-setup-title">{title}</h2>{description && <p className="ui-setup-description">{description}</p>}</div>{onDismiss && <button type="button" className="ui-setup-dismiss" onClick={onDismiss}>Dismiss</button>}</header>
    <div className="ui-setup-progress" role="group" aria-label="Setup progress"><div className="ui-setup-progress-line"><span>Overall progress</span><span>{doneCount} of {tasks.length} tasks · {progress}%</span></div><div className="ui-setup-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Setup tasks completed"><div className="ui-setup-progress-fill" style={{ width: `${progress}%` }} /></div></div>
    <div className="ui-setup-groups">{groups.map(group => {
      const expanded = expandedGroups.has(group.id);
      const groupDone = group.tasks.filter(task => completed.has(task.id)).length;
      return <section className="ui-setup-group" key={group.id}><button type="button" className="ui-setup-group-button" aria-expanded={expanded} onClick={() => toggleGroup(group.id)}><span className="ui-setup-group-title">{group.title}</span><span className="ui-setup-group-count">{groupDone}/{group.tasks.length} <span aria-hidden="true">{expanded ? '−' : '+'}</span></span></button>{expanded && <>{group.description && <p className="ui-setup-group-description">{group.description}</p>}<div className="ui-setup-task-list">{group.tasks.map(task => <button key={task.id} type="button" className="ui-setup-task" role="checkbox" aria-checked={completed.has(task.id)} onClick={() => toggleTask(task.id)}><span aria-hidden="true" className="ui-setup-checkbox">✓</span><span className="ui-setup-task-copy"><span className="ui-setup-task-title">{task.title}</span>{task.description && <span className="ui-setup-task-description">{task.description}</span>}</span></button>)}</div></>}</section>;
    })}</div>
    {progress === 100 && tasks.length > 0 && <p className="ui-setup-complete" role="status">All setup tasks are complete.</p>}
  </section>;
}
