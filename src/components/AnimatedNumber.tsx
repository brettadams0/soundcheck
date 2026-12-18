import React, { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  value: number;
  durationMs?: number;
  format?: (n: number) => string;
  className?: string;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Smoothly counts up/transitions numeric KPIs on mount or filter changes,
 * snapping immediately when `prefers-reduced-motion: reduce` is active.
 */
export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  durationMs = 240,
  format = (n) => Math.round(n).toLocaleString(),
  className,
}) => {
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    if (prefersReducedMotion()) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }

    const startVal = prevRef.current;
    const delta = value - startVal;
    if (Math.abs(delta) < 0.01) {
      setDisplay(value);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      // Ease out cubic
      const eased = 1 - Math.pow(1 - t, 3);
      const current = startVal + delta * eased;
      prevRef.current = current;
      setDisplay(current);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
        setDisplay(value);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [value, durationMs]);

  return <span className={className}>{format(display)}</span>;
};
