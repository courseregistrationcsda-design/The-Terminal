"use client";

import { Children, type HTMLAttributes, type ReactNode } from 'react';

type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'purple';
type BadgeSize = 'sm' | 'md' | 'lg';
type BadgeIcon = ReactNode | readonly [ReactNode, ReactNode?];

type BadgeProps = Omit<HTMLAttributes<HTMLSpanElement>, 'color'> & {
  tone?: BadgeTone;
  size?: BadgeSize;
  dot?: boolean;
  live?: boolean;
  icon?: BadgeIcon;
  count?: number;
  max?: number;
  truncate?: boolean;
  maxLabelWidth?: number | string;
  children?: ReactNode;
};

const badgeStyles = `
.ui-badge{display:inline-flex;align-items:center;justify-content:center;gap:6px;max-width:100%;min-height:24px;padding:3px 9px;border:1px solid transparent;border-radius:999px;font-family:inherit;font-size:11px;font-weight:600;line-height:1.25;white-space:nowrap;vertical-align:middle;color-scheme:light}
.ui-badge-sm{min-height:20px;padding:2px 7px;font-size:10px}
.ui-badge-md{min-height:24px;padding:3px 9px;font-size:11px}
.ui-badge-lg{min-height:28px;padding:4px 11px;font-size:12px}
.ui-badge-neutral{border-color:#e4e7ec;background:#f2f4f7;color:#344054}
.ui-badge-info{border-color:#bfdbfe;background:#eff6ff;color:#1d4ed8}
.ui-badge-success{border-color:#bbf7d0;background:#f0fdf4;color:#15803d}
.ui-badge-warning{border-color:#fde68a;background:#fffbeb;color:#b45309}
.ui-badge-danger{border-color:#fecaca;background:#fef2f2;color:#b91c1c}
.ui-badge-purple{border-color:#ddd6fe;background:#f5f3ff;color:#6d28d9}
.ui-badge-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:14px;height:14px}
.ui-badge-icon>svg{display:block;width:100%;height:100%}
.ui-badge-dot{position:relative;display:inline-block;flex:0 0 7px;width:7px;height:7px;border-radius:50%;background:currentColor}
.ui-badge-dot.ui-badge-pulse::after{position:absolute;inset:-3px;border:1px solid currentColor;border-radius:50%;content:"";animation:ui-badge-pulse 1.8s ease-out infinite}
.ui-badge-count{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:rgba(255,255,255,.75);font-size:10px;font-variant-numeric:tabular-nums}
.ui-badge-sm .ui-badge-count{height:16px;min-width:16px;padding:0 4px;font-size:9px}
.ui-badge-lg .ui-badge-count{height:20px;min-width:20px;font-size:11px}
.ui-badge-label{min-width:0}
.ui-badge-label-truncate{max-width:8rem;overflow:hidden;text-overflow:ellipsis}
@keyframes ui-badge-pulse{0%{transform:scale(.65);opacity:.7}100%{transform:scale(1.65);opacity:0}}
@media(prefers-reduced-motion:reduce){.ui-badge-dot.ui-badge-pulse::after{animation:none}}
`;

function hasVisibleContent(children: ReactNode): boolean {
  return Children.toArray(children).some(child => typeof child !== 'string' || child.trim() !== '');
}

export function Badge({ tone = 'neutral', size = 'md', dot = false, live = false, icon, count, max = 99, truncate = false, maxLabelWidth, children, className = '', ...props }: BadgeProps) {
  const safeMax = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 99;
  const safeCount = count !== undefined && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : null;
  const countFormatter = new Intl.NumberFormat('en-US');
  const countLabel = safeCount === null ? null : safeCount > safeMax ? `${countFormatter.format(safeMax)}+` : countFormatter.format(safeCount);
  const iconItems = Array.isArray(icon) ? icon : icon == null ? [] : [icon];
  const showDot = dot || live;
  if (!hasVisibleContent(children) && countLabel === null && !showDot && iconItems.length === 0) return null;
  return (
    <>
      <style href="terminal-badge" precedence="default">{badgeStyles}</style>
      <span
        {...props}
        className={`ui-badge ui-badge-${tone} ui-badge-${size}${className ? ` ${className}` : ''}`}
        role={live ? 'status' : props.role}
        aria-live={live ? 'polite' : props['aria-live']}
      >
        {showDot && <span className={`ui-badge-dot${live ? ' ui-badge-pulse' : ''}`} aria-hidden="true" />}
        {iconItems.length > 0 && <span className="ui-badge-icon" aria-hidden="true">{iconItems.map((node, index) => <span key={index}>{node}</span>)}</span>}
        {hasVisibleContent(children) && <span className={`ui-badge-label${truncate ? ' ui-badge-label-truncate' : ''}`} style={truncate && maxLabelWidth !== undefined ? { maxWidth: maxLabelWidth } : undefined} title={truncate && typeof children === 'string' ? children : undefined}>{children}</span>}
        {countLabel !== null && <span className="ui-badge-count" aria-label={`${safeCount} items`}>{countLabel}</span>}
      </span>
    </>
  );
}

export type { BadgeIcon, BadgeProps, BadgeSize, BadgeTone };
