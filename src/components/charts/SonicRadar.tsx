import React, { useEffect, useRef, useState } from 'react';
import type { SonicVector } from '../../utils/musicTaxonomy';

interface SonicRadarProps {
  vector: SonicVector;
}

const AXES: { key: keyof SonicVector; label: string; explain: string }[] = [
  { key: 'energy', label: 'Energy', explain: 'Momentum and drive across your most-played genres and tracks.' },
  { key: 'warmth', label: 'Warmth', explain: 'Analog, organic, soul, jazz, and mid-range textures.' },
  { key: 'tempoFeel', label: 'Tempo', explain: 'Perceived rhythmic pulse derived from genre and track cadence.' },
  { key: 'acousticness', label: 'Acoustic', explain: 'Unplugged, live-room, and instrument-forward recordings.' },
  { key: 'depth', label: 'Depth', explain: 'Longer tracks, late-night listening, and full-album sessions.' },
  { key: 'eclecticism', label: 'Variety', explain: 'Breadth across distinct genres, decades, and moods.' },
];

export const SonicRadar: React.FC<SonicRadarProps> = ({ vector }) => {
  const [activeAxis, setActiveAxis] = useState<keyof SonicVector | null>(null);
  const [displayVec, setDisplayVec] = useState<SonicVector>(vector);
  const currentVecRef = useRef<SonicVector>(vector);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced) {
      currentVecRef.current = vector;
      setDisplayVec(vector);
      return;
    }

    const from = { ...currentVecRef.current };
    const to = vector;
    const duration = 260;
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // cubic-bezier(0.22, 1, 0.36, 1) approximation (smooth ease-out)
      const eased = 1 - Math.pow(1 - t, 3);
      const next: SonicVector = {
        energy: from.energy + (to.energy - from.energy) * eased,
        warmth: from.warmth + (to.warmth - from.warmth) * eased,
        tempoFeel: from.tempoFeel + (to.tempoFeel - from.tempoFeel) * eased,
        acousticness: from.acousticness + (to.acousticness - from.acousticness) * eased,
        depth: from.depth + (to.depth - from.depth) * eased,
        eclecticism: from.eclecticism + (to.eclecticism - from.eclecticism) * eased,
      };
      currentVecRef.current = next;
      setDisplayVec(next);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [vector]);

  const cx = 165;
  const cy = 148;
  const maxR = 92;

  const pointFor = (idx: number, val: number): [number, number] => {
    const angle = (idx / AXES.length) * Math.PI * 2 - Math.PI / 2;
    const r = (val / 100) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const polyPoints = AXES.map((a, i) => pointFor(i, displayVec[a.key]).join(',')).join(' ');
  const activeMeta = activeAxis ? AXES.find((a) => a.key === activeAxis) : null;

  const topAxis = [...AXES].sort((a, b) => vector[b.key] - vector[a.key])[0]!;
  const secondAxis = [...AXES].sort((a, b) => vector[b.key] - vector[a.key])[1]!;

  return (
    <div className="chart-box stack-sm">
      <svg
        viewBox="0 0 330 296"
        className="chart-svg"
        style={{ maxWidth: 330, margin: '0 auto' }}
        role="group"
        aria-label="6-axis sonic profile radar"
      >
        {[25, 50, 75, 100].map((lvl) => (
          <polygon
            key={lvl}
            points={AXES.map((_, i) => pointFor(i, lvl).join(',')).join(' ')}
            fill="none"
            stroke="var(--border-subtle)"
            strokeDasharray={lvl === 100 ? undefined : '2 3'}
          />
        ))}

        {AXES.map((axis, i) => {
          const [x, y] = pointFor(i, 100);
          const [lx, ly] = pointFor(i, 124);
          const isActive = activeAxis === axis.key;
          return (
            <g
              key={axis.key}
              tabIndex={0}
              role="img"
              aria-label={`${axis.label}: ${vector[axis.key]} out of 100. ${axis.explain}`}
              onClick={() => setActiveAxis(axis.key)}
              onMouseEnter={() => setActiveAxis(axis.key)}
              onMouseLeave={() => setActiveAxis(null)}
              onFocus={() => setActiveAxis(axis.key)}
              onBlur={() => setActiveAxis(null)}
              style={{ cursor: 'pointer', outlineOffset: 3 }}
            >
              <line
                x1={cx}
                y1={cy}
                x2={x}
                y2={y}
                stroke={isActive ? 'var(--accent-music)' : 'var(--border-subtle)'}
                strokeWidth={isActive ? 1.5 : 1}
              />
              <text
                x={lx}
                y={ly + 3}
                textAnchor="middle"
                fontFamily="var(--font-mono)"
                fontSize={isActive ? '10.5' : '9.5'}
                fontWeight={isActive ? '600' : '500'}
                fill={isActive ? 'var(--accent-music)' : 'var(--ink-secondary)'}
              >
                {axis.label} ({Math.round(displayVec[axis.key])})
              </text>
            </g>
          );
        })}

        <polygon
          className="radar-polygon"
          points={polyPoints}
          fill="var(--accent-music)"
          fillOpacity={0.2}
          stroke="var(--accent-music)"
          strokeWidth={2}
        />

        {AXES.map((axis, i) => {
          const [x, y] = pointFor(i, displayVec[axis.key]);
          const isActive = activeAxis === axis.key;
          return (
            <circle
              key={axis.key}
              cx={x}
              cy={y}
              r={isActive ? 5.5 : 3.6}
              fill={isActive ? 'var(--ink-primary)' : 'var(--accent-music)'}
              stroke="var(--bg-surface)"
              strokeWidth={1.5}
              onClick={() => setActiveAxis(axis.key)}
              onMouseEnter={() => setActiveAxis(axis.key)}
              onMouseLeave={() => setActiveAxis(null)}
              style={{ cursor: 'pointer', transition: 'r 120ms var(--ease-out)' }}
            >
              <title>{`${axis.label}: ${vector[axis.key]}/100`}</title>
            </circle>
          );
        })}
      </svg>

      <div className="editorial-caption">
        {activeMeta ? (
          <>
            <strong className="font-mono">{activeMeta.label} {vector[activeMeta.key]}/100</strong> — {activeMeta.explain}
          </>
        ) : (
          <>
            Strongest traits: <strong>{topAxis.label} ({vector[topAxis.key]})</strong> and{' '}
            <strong>{secondAxis.label} ({vector[secondAxis.key]})</strong>. Hover any axis for details.
          </>
        )}
      </div>
    </div>
  );
};
