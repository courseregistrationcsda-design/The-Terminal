"use client";

import type { HTMLAttributes } from 'react';

type SeparatorProps = {
  orientation?: 'horizontal' | 'vertical';
  decorative?: boolean;
  className?: string;
} & Omit<HTMLAttributes<HTMLDivElement>, 'role' | 'aria-orientation'>;

const separatorStyles = `
.separator-line{flex:0 0 auto;border:0;background:#e4e7ec}
.separator-line.separator-horizontal{width:100%;height:1px;min-height:1px}
.separator-line.separator-vertical{display:inline-block;align-self:stretch;width:1px;min-width:1px;min-height:16px}
`;

export function Separator({ orientation = 'horizontal', decorative = true, className = '', ...props }: SeparatorProps) {
  return (
    <>
      <style href="terminal-separator" precedence="default">{separatorStyles}</style>
      <div
        className={`separator-line separator-${orientation}${className ? ` ${className}` : ''}`}
        role={decorative ? undefined : 'separator'}
        aria-orientation={decorative ? undefined : orientation}
        aria-hidden={decorative ? true : undefined}
        {...props}
      />
    </>
  );
}

export type { SeparatorProps };
