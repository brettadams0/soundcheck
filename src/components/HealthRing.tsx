import React, { useEffect, useState } from 'react';

interface HealthRingProps {
  score: number;
  size?: number;
}

/**
 * Tactile SVG progress ring for Playlist Health Scores (0–100).
 * Animates stroke-dashoffset smoothly on mount and respects prefers-reduced-motion.
 */
export const HealthRing: React.FC<HealthRingProps> = ({ score, size = 50 }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const strokeWidth = 3.5;
  const r = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * r;
  const targetOffset = circumference * (1 - clamped / 100);

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const tone = clamped >= 82 ? 'good' : clamped >= 62 ? 'mid' : 'low';
  const strokeColor =
    tone === 'good'
      ? 'var(--status-ok)'
      : tone === 'mid'
        ? 'var(--accent-brass)'
        : 'var(--status-danger)';

  return (
    <span
      className={`health-ring ${tone}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Playlist health score ${clamped} out of 100`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--border-subtle)"
          strokeWidth={strokeWidth}
        />
        <circle
          className="health-ring-progress"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={mounted ? targetOffset : circumference}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="health-ring-value">{clamped}</span>
    </span>
  );
};
