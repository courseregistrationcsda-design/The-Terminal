'use client';

import { useEffect, useState } from 'react';

type NumberTickerProps = {
  value: number;
  format?: Intl.NumberFormatOptions;
  className?: string;
};

export default function NumberTicker({ value, format, className }: NumberTickerProps) {
  const target = Number.isFinite(value) ? value : 0;
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplayValue(target);
      return;
    }

    let frame = 0;
    const startTime = performance.now();
    const duration = 850;
    const update = (time: number) => {
      const progress = Math.min(1, (time - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(target * eased);
      if (progress < 1) frame = window.requestAnimationFrame(update);
    };

    frame = window.requestAnimationFrame(update);
    return () => window.cancelAnimationFrame(frame);
  }, [target]);

  return <span className={className}>{new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0, ...format }).format(displayValue)}</span>;
}
