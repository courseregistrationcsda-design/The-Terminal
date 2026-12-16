'use client';

import { useEffect } from 'react';

declare global {
  interface Window {
    __tactileBound?: boolean;
  }
}

const TACTILE_SELECTOR = '.tactile-btn, .tactile-trigger, .tactile-nav-item, .tactile-pill, .tactile-check, .tactile-row';

export default function TactileFeedbackProvider() {
  useEffect(() => {
    if (window.__tactileBound) return;
    window.__tactileBound = true;

    const prefersReducedMotion = () =>
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const isEnabled = () => window.innerWidth >= 768 && !prefersReducedMotion();
    const findTarget = (eventTarget: EventTarget | null): HTMLElement | null =>
      eventTarget instanceof Element ? eventTarget.closest<HTMLElement>(TACTILE_SELECTOR) : null;

    const spawnRipple = (target: HTMLElement | null, clientX: number | null = null, clientY: number | null = null) => {
      if (!isEnabled() || !target || (target as HTMLButtonElement).disabled || target.getAttribute('aria-disabled') === 'true') return;

      target.querySelector('.tactile-ripple')?.remove();
      const rect = target.getBoundingClientRect();
      const diameter = Math.max(rect.width, rect.height) * 1.15;
      const radius = diameter / 2;
      const originX = clientX !== null ? clientX - rect.left : rect.width / 2;
      const originY = clientY !== null ? clientY - rect.top : rect.height / 2;
      const ripple = document.createElement('span');
      ripple.className = 'tactile-ripple';
      ripple.style.width = `${diameter}px`;
      ripple.style.height = `${diameter}px`;
      ripple.style.left = `${originX - radius}px`;
      ripple.style.top = `${originY - radius}px`;
      target.appendChild(ripple);
      ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
    };

    document.addEventListener('pointerdown', (event: PointerEvent) => {
      if (!isEnabled() || (event.button !== 0 && event.pointerType === 'mouse')) return;
      const target = findTarget(event.target);
      if (target) spawnRipple(target, event.clientX, event.clientY);
    });

    document.addEventListener('keydown', (event: KeyboardEvent) => {
      if (!isEnabled() || event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
      const target = findTarget(event.target);
      if (!target || (target as HTMLButtonElement).disabled || target.getAttribute('aria-disabled') === 'true') return;
      target.classList.add('is-key-pressed');
      spawnRipple(target);
    });

    const releaseKeyPress = (event?: KeyboardEvent) => {
      if (event?.key && event.key !== 'Enter' && event.key !== ' ') return;
      document.querySelectorAll('.is-key-pressed').forEach((element) => {
        element.classList.remove('is-key-pressed');
      });
    };

    document.addEventListener('keyup', releaseKeyPress);
    window.addEventListener('blur', () => releaseKeyPress());
  }, []);

  return null;
}
