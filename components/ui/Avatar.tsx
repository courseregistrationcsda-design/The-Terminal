"use client";

import { useEffect, useState, type CSSProperties } from 'react';

type AvatarPresetSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
type AvatarSize = AvatarPresetSize | number;
type AvatarStatus = 'online' | 'offline' | 'away' | 'busy';
type AvatarShape = 'circle' | 'square' | 'rounded';
type AvatarProps = {
  name: string;
  src?: string;
  size?: AvatarSize;
  shape?: AvatarShape;
  status?: AvatarStatus;
  seed?: string;
  agent?: boolean;
  className?: string;
};
type AvatarGroupItem = Pick<AvatarProps, 'name' | 'src' | 'status' | 'seed' | 'agent'>;
type AvatarGroupProps = {
  avatars: readonly AvatarGroupItem[];
  max?: number;
  size?: AvatarSize;
  shape?: AvatarShape;
  label?: string;
  className?: string;
};

const avatarStyles = `
.ui-avatar{position:relative;display:inline-flex;flex:0 0 auto;align-items:center;justify-content:center;overflow:hidden;border-radius:50%;background:var(--avatar-bg,#eaf0f6);color:var(--avatar-fg,#344054);font-family:inherit;font-weight:650;letter-spacing:.01em;vertical-align:middle}
.ui-avatar-square{border-radius:0}
.ui-avatar-rounded{border-radius:25%}
.ui-avatar-xs{width:24px;height:24px;font-size:9px}
.ui-avatar-sm{width:30px;height:30px;font-size:10px}
.ui-avatar-md{width:38px;height:38px;font-size:12px}
.ui-avatar-lg{width:48px;height:48px;font-size:15px}
.ui-avatar-xl{width:64px;height:64px;font-size:19px}
.ui-avatar-image{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.ui-avatar-fallback{position:relative;z-index:1}
.ui-avatar-status{position:absolute;right:0;bottom:0;z-index:2;width:10px;height:10px;border:2px solid #fff;border-radius:50%;background:#98a2b3}
.ui-avatar-status-online{background:#12b76a}
.ui-avatar-status-away{background:#f59e0b}
.ui-avatar-status-busy{background:#ef4444}
.ui-avatar-xs .ui-avatar-status,.ui-avatar-sm .ui-avatar-status{width:8px;height:8px}
.ui-avatar-xl .ui-avatar-status{width:13px;height:13px}
.ui-avatar-agent{position:absolute;right:-1px;top:-1px;z-index:3;display:grid;width:16px;height:16px;place-items:center;border:1.5px solid #fff;border-radius:50%;background:#12303c;color:#fff;font-size:9px;line-height:1}
.ui-avatar-group{display:inline-flex;align-items:center;isolation:isolate}
.ui-avatar-group .ui-avatar{margin-left:-8px;border:2px solid #fff}
.ui-avatar-group .ui-avatar:first-child{margin-left:0}
.ui-avatar-group-count{display:inline-flex;flex:0 0 auto;align-items:center;justify-content:center;width:30px;height:30px;margin-left:-8px;border:2px solid #fff;border-radius:50%;background:#f2f4f7;color:#344054;font-size:10px;font-weight:700;font-variant-numeric:tabular-nums}
`;

const avatarColors = [
  ['#E0F2FE', '#075985'], ['#FCE7F3', '#9D174D'], ['#DCFCE7', '#166534'], ['#FEF3C7', '#92400E'],
  ['#EDE9FE', '#5B21B6'], ['#FFEDD5', '#9A3412'], ['#CFFAFE', '#155E75'], ['#F3E8FF', '#7E22CE'],
] as const;

function initialsFor(name: string) {
  const parts = name.normalize('NFKC').trim().split(/\s+/u).filter(Boolean);
  if (!parts.length) return '?';
  const first = Array.from(parts[0])[0] ?? '?';
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] ?? '' : Array.from(parts[0]).slice(1, 2)[0] ?? '';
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

export function Avatar({ name, src, size = 'md', shape = 'circle', status, seed, agent = false, className = '' }: AvatarProps) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [src]);
  const safeName = typeof name === 'string' ? name : String(name ?? '');
  const accessibleName = safeName.trim() || 'User';
  const initials = initialsFor(safeName);
  const [background, foreground] = colorFor((seed ?? safeName) || 'user');
  return (
    <>
      <style href="terminal-avatar" precedence="default">{avatarStyles}</style>
      <span
        className={`ui-avatar ${sizeClass(size)} ui-avatar-${shape}${className ? ` ${className}` : ''}`}
        style={{ ...sizeStyle(size), '--avatar-bg': background, '--avatar-fg': foreground } as CSSProperties}
        role="img"
        aria-label={`${accessibleName}${status ? `, ${status}` : ''}${agent ? ', agent' : ''}`}
      >
        {src && !imageFailed ? <img className="ui-avatar-image" src={src} alt="" onError={() => setImageFailed(true)} /> : <span className="ui-avatar-fallback" aria-hidden="true">{initials}</span>}
        {agent && <span className="ui-avatar-agent" aria-hidden="true">✦</span>}
        {status && <span className={`ui-avatar-status ui-avatar-status-${status}`} aria-hidden="true" />}
      </span>
    </>
  );
}

export function AvatarGroup({ avatars, max = 4, size = 'sm', shape = 'circle', label = 'People', className = '' }: AvatarGroupProps) {
  const visibleMax = Math.max(1, Math.floor(Number.isFinite(max) ? max : 4));
  const shown = avatars.slice(0, visibleMax);
  const overflow = Math.max(0, avatars.length - shown.length);
  return (
    <>
      <style href="terminal-avatar" precedence="default">{avatarStyles}</style>
      <div className={`ui-avatar-group${className ? ` ${className}` : ''}`} role="group" aria-label={`${label}: ${avatars.length}`}>
        {shown.map((avatar, index) => <Avatar key={`${avatar.seed ?? avatar.name}-${index}`} {...avatar} size={size} shape={shape} />)}
        {overflow > 0 && <span className="ui-avatar-group-count" aria-label={`${overflow} more`}>+{overflow}</span>}
      </div>
    </>
  );
}

export type { AvatarGroupItem, AvatarGroupProps, AvatarProps, AvatarPresetSize, AvatarShape, AvatarSize, AvatarStatus };
