"use client";

import { useEffect, useState } from 'react';

type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';
type AvatarStatus = 'online' | 'offline';
type AvatarProps = {
  name: string;
  src?: string;
  size?: AvatarSize;
  status?: AvatarStatus;
  className?: string;
};

const avatarStyles = `
.ui-avatar{position:relative;display:inline-flex;flex:0 0 auto;align-items:center;justify-content:center;overflow:visible;border-radius:50%;background:#eaf0f6;color:#344054;font-family:inherit;font-weight:650;letter-spacing:.01em;vertical-align:middle}
.ui-avatar-sm{width:30px;height:30px;font-size:10px}
.ui-avatar-md{width:38px;height:38px;font-size:12px}
.ui-avatar-lg{width:48px;height:48px;font-size:15px}
.ui-avatar-xl{width:64px;height:64px;font-size:19px}
.ui-avatar-image{position:absolute;inset:0;width:100%;height:100%;border-radius:50%;object-fit:cover}
.ui-avatar-status{position:absolute;right:0;bottom:0;width:10px;height:10px;border:2px solid #fff;border-radius:50%;background:#98a2b3}
.ui-avatar-status-online{background:#12b76a}
.ui-avatar-sm .ui-avatar-status{width:9px;height:9px}
.ui-avatar-xl .ui-avatar-status{width:13px;height:13px}
`;

function initialsFor(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) {
    const letters = Array.from(parts[0]).slice(0, 2).join('');
    return (letters.length === 1 ? letters.repeat(2) : letters).toLocaleUpperCase();
  }
  return `${Array.from(parts[0])[0] ?? ''}${Array.from(parts[parts.length - 1])[0] ?? ''}`.toLocaleUpperCase();
}

export function Avatar({ name, src, size = 'md', status, className = '' }: AvatarProps) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [src]);
  const accessibleName = name.trim() || 'User';
  const initials = initialsFor(name);
  return (
    <>
      <style href="terminal-avatar" precedence="default">{avatarStyles}</style>
      <span
        className={`ui-avatar ui-avatar-${size}${className ? ` ${className}` : ''}`}
        role="img"
        aria-label={status ? `${accessibleName}, ${status}` : accessibleName}
      >
        {src && !imageFailed ? <img className="ui-avatar-image" src={src} alt="" onError={() => setImageFailed(true)} /> : <span aria-hidden="true">{initials}</span>}
        {status && <span className={`ui-avatar-status${status === 'online' ? ' ui-avatar-status-online' : ''}`} aria-hidden="true" />}
      </span>
    </>
  );
}

export type { AvatarProps, AvatarSize, AvatarStatus };
