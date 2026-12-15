import React from 'react';
import type { SonicVector } from '../../utils/musicTaxonomy';

interface SonicRadarProps {
  vector: SonicVector;
}

const AXES: { key: keyof SonicVector; label: string }[] = [
  { key: 'energy', label: 'Energy' },
  { key: 'warmth', label: 'Warmth' },
  { key: 'tempoFeel', label: 'Tempo Feel' },
  { key: 'acousticness', label: 'Acoustic' },
  { key: 'depth', label: 'Depth' },
  { key: 'eclecticism', label: 'Eclecticism' },
];

export const SonicRadar: React.FC<SonicRadarProps> = ({ vector }) => {
  const cx = 160;
  const cy = 148;
  const maxR = 96;

  const pointFor = (idx: number, val: number): [number, number] => {
    const angle = (idx / AXES.length) * Math.PI * 2 - Math.PI / 2;
    const r = (val / 100) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const polyPoints = AXES.map((a, i) => pointFor(i, vector[a.key]).join(',')).join(' ');

  return (
    <div className="chart-box">
      <svg viewBox="0 0 320 296" className="chart-svg" style={{ maxWidth: 320, margin: '0 auto' }} role="img" aria-label="6-axis resilient sonic profile radar">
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
          const [lx, ly] = pointFor(i, 122);
          return (
            <g key={axis.key}>
              <line x1={cx} y1={cy} x2={x} y2={y} stroke="var(--border-subtle)" />
              <text
                x={lx}
                y={ly + 3}
                textAnchor="middle"
                fontFamily="var(--font-mono)"
                fontSize="9.5"
                fill="var(--ink-secondary)"
              >
                {axis.label} ({vector[axis.key]})
              </text>
            </g>
          );
        })}

        <polygon
          points={polyPoints}
          fill="var(--accent-music)"
          fillOpacity={0.22}
          stroke="var(--accent-music)"
          strokeWidth={2}
        />

        {AXES.map((axis, i) => {
          const [x, y] = pointFor(i, vector[axis.key]);
          return <circle key={axis.key} cx={x} cy={y} r={3.5} fill="var(--accent-music)" />;
        })}
      </svg>
    </div>
  );
};
