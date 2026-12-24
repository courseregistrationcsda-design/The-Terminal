"use client";

import { useEffect, useState, type CSSProperties } from 'react';

type AvatarPresetSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
type AvatarSize = AvatarPresetSize | number;
type AvatarStatus = 'online' | 'offline' | 'away' | 'busy';
type AvatarShape = 'circle' | 'square' | 'rounded';
type AvatarKind = 'person' | 'agent';
type AvatarProps = {
  name: string;
  src?: string;
  size?: AvatarSize;
  shape?: AvatarShape;
  status?: AvatarStatus;
  seed?: string;
  kind?: AvatarKind;
  working?: boolean;
  agent?: boolean;
  className?: string;
};
type AvatarGroupItem = Pick<AvatarProps, 'name' | 'src' | 'status' | 'seed' | 'kind' | 'working' | 'agent'>;
type AvatarGroupProps = {
  avatars: readonly AvatarGroupItem[];
  max?: number;
  size?: AvatarSize;
  shape?: AvatarShape;
  total?: number;
  label?: string;
  'aria-label'?: string;
  className?: string;
};

const avatarStyles = `
.ui-avatar{position:relative;display:inline-flex;flex:0 0 auto;align-items:center;justify-content:center;overflow:hidden;box-sizing:border-box;border:1px solid rgba(15,23,42,.08);border-radius:50%;background:var(--avatar-bg,#eaf0f6);color:var(--avatar-fg,#344054);font-family:inherit;font-weight:650;letter-spacing:.01em;vertical-align:middle;color-scheme:light}
.ui-avatar-square{border-radius:8px}
.ui-avatar-rounded{border-radius:8px}
.ui-avatar-xs{width:24px;height:24px;font-size:9px}
.ui-avatar-sm{width:30px;height:30px;font-size:10px}
.ui-avatar-md{width:38px;height:38px;font-size:12px}
.ui-avatar-lg{width:48px;height:48px;font-size:15px}
.ui-avatar-xl{width:64px;height:64px;font-size:19px}
.ui-avatar-image{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.ui-avatar-fallback{position:relative;z-index:1;line-height:1}
.ui-avatar-status{position:absolute;right:0;bottom:0;z-index:2;width:10px;height:10px;border:2px solid #fff;border-radius:50%;background:#98a2b3}
.ui-avatar-status-online{background:#12b76a}
.ui-avatar-status-away{background:#f59e0b}
.ui-avatar-status-busy{background:#ef4444}
.ui-avatar-xs .ui-avatar-status,.ui-avatar-sm .ui-avatar-status{width:8px;height:8px}
.ui-avatar-xl .ui-avatar-status{width:13px;height:13px}
.ui-avatar-agent-mark{position:absolute;right:2px;top:2px;z-index:3;display:grid;width:9px;height:9px;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr);gap:1px;opacity:.9}
.ui-avatar-agent-mark i{display:block;border-radius:1px;background:var(--avatar-fg,#344054)}
.ui-avatar-working .ui-avatar-agent-mark{animation:ui-avatar-twinkle 1.8s ease-in-out infinite alternate}
.ui-avatar-group{display:inline-flex;align-items:center;isolation:isolate}
.ui-avatar-group .ui-avatar{margin-left:-8px;border:2px solid #fff}
.ui-avatar-group .ui-avatar:first-child{margin-left:0}
.ui-avatar-group-count{display:inline-flex;flex:0 0 auto;align-items:center;justify-content:center;box-sizing:border-box;margin-left:-8px;border:2px solid #fff;border-radius:50%;background:#f2f4f7;color:#344054;font-size:10px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1}
@keyframes ui-avatar-twinkle{from{opacity:.5}to{opacity:1}}
@media(prefers-reduced-motion:reduce){.ui-avatar-working .ui-avatar-agent-mark{animation:none}}
`;

const avatarColors = [
  ['#E0F2FE', '#075985'], ['#FCE7F3', '#9D174D'], ['#DCFCE7', '#166534'], ['#FEF3C7', '#92400E'],
  ['#EDE9FE', '#5B21B6'], ['#FFEDD5', '#9A3412'], ['#CFFAFE', '#155E75'], ['#F3E8FF', '#7E22CE'],
] as const;

function graphemes(value: string): string[] {
  if (typeof Intl.Segmenter === 'function') {
    return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value), part => part.segment);
  }
  const segments: string[] = [];
  let regionalCount = 0;
  for (const point of Array.from(value)) {
    const code = point.codePointAt(0) ?? 0;
    const isRegional = code >= 0x1f1e6 && code <= 0x1f1ff;
    const isExtend = /\p{M}/u.test(point) || (code >= 0xfe00 && code <= 0xfe0f) || (code >= 0x1f3fb && code <= 0x1f3ff);
    const previous = segments.length ? segments[segments.length - 1] : '';
    if (segments.length && (isExtend || point === '\u200d' || previous.endsWith('\u200d') || (isRegional && regionalCount % 2 === 1))) {
      segments[segments.length - 1] += point;
    } else {
      segments.push(point);
    }
    regionalCount = isRegional ? regionalCount + 1 : 0;
  }
  return segments;
}

function initialsFor(name: string) {
  const stripEdgePunctuation = (part: string) => part.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '');
  const parts = name.normalize('NFKC').trim().split(/\s+/u).map(stripEdgePunctuation).filter(Boolean);
  const isSuffix = (part: string) => /^(?:jr|sr|ii|iii|iv)\.?$/iu.test(part);
  while (parts.length > 1 && isSuffix(parts[parts.length - 1])) parts.pop();
  if (!parts.length) return '?';
  const firstPart = graphemes(parts[0]);
  const first = firstPart[0] ?? '?';
  const last = parts.length > 1 ? graphemes(parts[parts.length - 1])[0] ?? '' : firstPart[1] ?? '';
  return `${first}${last}`.toLocaleUpperCase();
}

function colorFor(seed: string) {
  let hash = 2166136261;
  for (const character of seed) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return avatarColors[(hash >>> 0) % avatarColors.length];
}

function sizeStyle(size: AvatarSize): CSSProperties | undefined {
  if (typeof size !== 'number' || !Number.isFinite(size)) return undefined;
  const pixels = Math.max(16, Math.min(160, Math.round(size)));
  return { width: pixels, height: pixels, fontSize: Math.max(8, Math.round(pixels * 0.32)) };
}

function sizeClass(size: AvatarSize) {
  return typeof size === 'number' ? 'ui-avatar-custom-size' : `ui-avatar-${size}`;
}

function AgentMark() {
  return <span className="ui-avatar-agent-mark" aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <i key={index}/>)}</span>;
}

export function Avatar({ name, src, size = 32, shape = 'circle', status, seed, kind = 'person', working = false, agent = false, className = '' }: AvatarProps) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [src]);
  const safeName = typeof name === 'string' ? name : String(name ?? '');
  const accessibleName = safeName.trim() || 'User';
  const initials = initialsFor(safeName);
  const isAgent = kind === 'agent' || agent;
  const [background, foreground] = colorFor((seed ?? safeName) || 'user');
  return (
    <>
      <style href="ui-avatar" precedence="default">{avatarStyles}</style>
      <span
        className={`ui-avatar ${sizeClass(size)} ui-avatar-${shape}${isAgent ? ` ui-avatar-agent${working ? ' ui-avatar-working' : ''}` : ''}${className ? ` ${className}` : ''}`}
        style={{ ...sizeStyle(size), '--avatar-bg': background, '--avatar-fg': foreground } as CSSProperties}
        role="img"
        aria-label={`${accessibleName}${status ? `, ${status}` : ''}${isAgent ? ', agent' : ''}${working && isAgent ? ', working' : ''}`}
      >
        {src && !imageFailed ? <img className="ui-avatar-image" src={src} alt="" onError={() => setImageFailed(true)} /> : <span className="ui-avatar-fallback" aria-hidden="true">{initials}</span>}
        {isAgent && <AgentMark/>}
        {status && <span className={`ui-avatar-status ui-avatar-status-${status}`} aria-hidden="true" />}
      </span>
    </>
  );
}

export function AvatarGroup({ avatars, max = 4, size = 32, shape = 'circle', total, label = 'People', 'aria-label': ariaLabel, className = '' }: AvatarGroupProps) {
  const visibleMax = Math.max(0, Math.floor(Number.isFinite(max) ? max : 4));
  const availableTotal = Math.max(avatars.length, Number.isFinite(total) ? Math.floor(total as number) : avatars.length);
  const shown = avatars.slice(0, visibleMax);
  const overflow = Math.max(0, availableTotal - shown.length);
  const groupLabel = ariaLabel ?? `${label}: ${availableTotal}`;
  const pixels = typeof size === 'number' ? Math.max(16, Math.min(160, Math.round(size))) : ({ xs: 24, sm: 30, md: 38, lg: 48, xl: 64 } as const)[size];
  const overflowLabel = overflow > 99 ? '99+' : `+${new Intl.NumberFormat('en-US').format(overflow)}`;
  return (
    <>
      <style href="ui-avatar" precedence="default">{avatarStyles}</style>
      <div className={`ui-avatar-group${className ? ` ${className}` : ''}`} role="group" aria-label={groupLabel}>
        {shown.map((avatar, index) => <Avatar key={`${avatar.seed ?? avatar.name}-${index}`} {...avatar} size={size} shape={shape} />)}
        {overflow > 0 && <span className="ui-avatar-group-count" style={{ width: pixels, height: pixels, fontSize: Math.max(9, Math.round(pixels * .32)) }} aria-label={`${overflow} more`}>{overflowLabel}</span>}
      </div>
    </>
  );
}

export type { AvatarGroupItem, AvatarGroupProps, AvatarKind, AvatarProps, AvatarPresetSize, AvatarShape, AvatarSize, AvatarStatus };
