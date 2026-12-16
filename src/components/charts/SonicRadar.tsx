import React, { useState } from 'react';
import type { SonicVector } from '../../utils/musicTaxonomy';

interface SonicRadarProps {
  vector: SonicVector;
}

const AXES: { key: keyof SonicVector; label: string; explain: string }[] = [
  { key: 'energy', label: 'Energy', explain: 'Momentum and drive across your most-spun genres and tracks.' },
  { key: 'warmth', label: 'Warmth', explain: 'Analog, organic, soul, jazz, and rich mid-range textures.' },
  { key: 'tempoFeel', label: 'Tempo Feel', explain: 'Perceived rhythmic pulse derived from genre and track cadence.' },
  { key: 'acousticness', label: 'Acoustic', explain: 'Unplugged, live-room, and instrument-forward recordings.' },
  { key: 'depth', label: 'Depth', explain: 'Patient track lengths, late-night rotation, and immersive albums.' },
  { key: 'eclecticism', label: 'Eclecticism', explain: 'Breadth across distinct genres, eras, and sonic moods.' },
];

export const SonicRadar: React.FC<SonicRadarProps> = ({ vector }) => {
  const [activeAxis, setActiveAxis] = useState<keyof SonicVector | null>(null);
  const cx = 165;
  const cy = 148;
  const maxR = 92;

  const pointFor = (idx: number, val: number): [number, number] => {
    const angle = (idx / AXES.length) * Math.PI * 2 - Math.PI / 2;
    const r = (val / 100) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const polyPoints = AXES.map((a, i) => pointFor(i, vector[a.key]).join(',')).join(' ');
  const activeMeta = activeAxis ? AXES.find((a) => a.key === activeAxis) : null;

  // Dynamic plain-English editorial interpretation
  const topAxis = [...AXES].sort((a, b) => vector[b.key] - vector[a.key])[0]!;
  const secondAxis = [...AXES].sort((a, b) => vector[b.key] - vector[a.key])[1]!;

  return (
    <div className="chart-box stack-sm">
      <svg
        viewBox="0 0 330 296"
        className="chart-svg"
        style={{ maxWidth: 330, margin: '0 auto' }}
        role="img"
        aria-label="6-axis resilient sonic profile radar"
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
              role="button"
              aria-label={`${axis.label}: ${vector[axis.key]} out of 100. ${axis.explain}`}
              onMouseEnter={() => setActiveAxis(axis.key)}
              onMouseLeave={() => setActiveAxis(null)}
              onFocus={() => setActiveAxis(axis.key)}
              onBlur={() => setActiveAxis(null)}
              style={{ cursor: 'pointer', outline: 'none' }}
            >
              <line
                x1={cx}
                y1={cy}
                x2={x}
                y2={y}
                stroke={isActive ? 'var(--accent-music)' : 'var(--border-subtle)'}
                strokeWidth={isActive ? 1.6 : 1}
              />
              <text
                x={lx}
                y={ly + 3}
                textAnchor="middle"
                fontFamily="var(--font-mono)"
                fontSize={isActive ? '10.5' : '9.5'}
                fontWeight={isActive ? '700' : '500'}
                fill={isActive ? 'var(--accent-music)' : 'var(--ink-secondary)'}
              >
                {axis.label} ({vector[axis.key]})
              </text>
            </g>
          );
        })}

        <polygon
          className="radar-polygon"
          points={polyPoints}
          fill="var(--accent-music)"
          fillOpacity={0.22}
          stroke="var(--accent-music)"
          strokeWidth={2}
        />

        {AXES.map((axis, i) => {
          const [x, y] = pointFor(i, vector[axis.key]);
          const isActive = activeAxis === axis.key;
          return (
            <circle
              key={axis.key}
              cx={x}
              cy={y}
              r={isActive ? 6 : 3.8}
              fill={isActive ? 'var(--ink-primary)' : 'var(--accent-music)'}
              stroke="var(--bg-surface)"
              strokeWidth={1.5}
              onMouseEnter={() => setActiveAxis(axis.key)}
              onMouseLeave={() => setActiveAxis(null)}
              style={{ cursor: 'pointer', transition: 'r 150ms var(--ease-out)' }}
            >
              <title>{`${axis.label}: ${vector[axis.key]}/100`}</title>
            </circle>
          );
        })}
      </svg>

      <div className="editorial-caption">
        <strong>What this means for you:</strong>{' '}
        {activeMeta ? (
          <>
            <span className="font-mono">{activeMeta.label} {vector[activeMeta.key]}/100</span> — {activeMeta.explain}
          </>
        ) : (
          <>
            Your strongest sonic traits are <strong>{topAxis.label} ({vector[topAxis.key]})</strong> and{' '}
            <strong>{secondAxis.label} ({vector[secondAxis.key]})</strong>. Hover or tap any axis to decode it.
          </>
        )}
      </div>
    </div>
  );
};
