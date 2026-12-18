import React, { useState } from 'react';
import type { GenreSeriesPoint } from '../../engines/analyticsEngine';
import { formatMinutesHuman } from '../../utils/format';

interface GenreStreamgraphProps {
  genres: string[];
  series: GenreSeriesPoint[];
}

const STREAM_COLORS = [
  'var(--accent-music)',
  'var(--accent-podcast)',
  'var(--accent-brass)',
  '#6E7F6A',
  '#8C624A',
];

function titleCase(str: string): string {
  return str.replace(/\b\w/g, (c) => c.toUpperCase());
}

export const GenreStreamgraph: React.FC<GenreStreamgraphProps> = ({ genres, series }) => {
  const [activeGenre, setActiveGenre] = useState<string | null>(null);

  if (series.length < 2 || genres.length === 0) {
    return <p className="text-sm muted">Not enough historical periods in this window to render a streamgraph.</p>;
  }

  const width = 560;
  const height = 214;
  const padX = 28;
  const padY = 16;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2 - 24;

  const maxStack = Math.max(
    1,
    ...series.map((pt) => genres.reduce((acc, g) => acc + (pt.totals[g] ?? 0), 0)),
  );

  const stepX = innerW / Math.max(1, series.length - 1);

  const layers = genres.map((genre, gIdx) => {
    const topPts: [number, number][] = [];
    const botPts: [number, number][] = [];
    let totalMinutes = 0;
    let peakPeriod = series[0]!.period;
    let peakVal = -1;

    series.forEach((pt, i) => {
      const totalAtI = genres.reduce((acc, g) => acc + (pt.totals[g] ?? 0), 0);
      let below = 0;
      for (let k = 0; k < gIdx; k++) below += pt.totals[genres[k]!] ?? 0;
      const val = pt.totals[genre] ?? 0;
      totalMinutes += val;
      if (val > peakVal) {
        peakVal = val;
        peakPeriod = pt.period;
      }

      // Center baseline for organic streamgraph silhouette
      const baseOffset = (maxStack - totalAtI) / 2;
      const yBot = padY + innerH - ((baseOffset + below) / maxStack) * innerH;
      const yTop = padY + innerH - ((baseOffset + below + val) / maxStack) * innerH;
      const x = padX + i * stepX;

      topPts.push([x, yTop]);
      botPts.push([x, yBot]);
    });

    const d = [
      `M ${topPts[0]![0]} ${topPts[0]![1]}`,
      ...topPts.slice(1).map(([x, y]) => `L ${x} ${y}`),
      ...botPts.reverse().map(([x, y]) => `L ${x} ${y}`),
      'Z',
    ].join(' ');

    return {
      genre,
      d,
      color: STREAM_COLORS[gIdx % STREAM_COLORS.length]!,
      totalMinutes: Math.round(totalMinutes),
      peakPeriod,
      peakVal: Math.round(peakVal),
    };
  });

  // Compute non-colliding tick indices (at most ~5 evenly spaced ticks including first & last)
  const tickIndices = new Set<number>([0, series.length - 1]);
  const desiredTicks = Math.min(5, series.length);
  if (desiredTicks > 2) {
    const stride = (series.length - 1) / (desiredTicks - 1);
    for (let k = 1; k < desiredTicks - 1; k++) {
      const idx = Math.round(k * stride);
      if (idx > 0 && idx < series.length - 1) {
        tickIndices.add(idx);
      }
    }
  }

  const focused = activeGenre ? layers.find((l) => l.genre === activeGenre) : null;

  return (
    <div className="chart-box">
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img" aria-label="Genre evolution streamgraph over time">
        {layers.map((layer) => {
          const isSelected = activeGenre === layer.genre;
          const isDimmed = activeGenre !== null && !isSelected;
          return (
            <path
              key={layer.genre}
              d={layer.d}
              fill={layer.color}
              opacity={isSelected ? 1 : isDimmed ? 0.25 : 0.86}
              stroke={isSelected ? 'var(--ink-primary)' : 'none'}
              strokeWidth={isSelected ? 1.2 : 0}
              tabIndex={0}
              role="button"
              aria-label={`${titleCase(layer.genre)}: ${layer.totalMinutes} minutes logged, peak in ${layer.peakPeriod}`}
              className="chart-interactive-band"
              onMouseEnter={() => setActiveGenre(layer.genre)}
              onMouseLeave={() => setActiveGenre(null)}
              onFocus={() => setActiveGenre(layer.genre)}
              onBlur={() => setActiveGenre(null)}
              style={{ cursor: 'pointer', outline: 'none' }}
            >
              <title>{`${titleCase(layer.genre)} — ${formatMinutesHuman(layer.totalMinutes)} total (peak ${layer.peakPeriod}: ${formatMinutesHuman(layer.peakVal)})`}</title>
            </path>
          );
        })}
        {series.map((pt, i) => {
          if (!tickIndices.has(i)) return null;
          return (
            <text
              key={pt.period}
              x={padX + i * stepX}
              y={height - 4}
              textAnchor={i === 0 ? 'start' : i === series.length - 1 ? 'end' : 'middle'}
              fontFamily="var(--font-mono)"
              fontSize="9.5"
              fill="var(--ink-muted)"
            >
              {pt.period}
            </text>
          );
        })}
      </svg>

      <div className="row-between row-wrap" style={{ marginTop: 10 }}>
        <div className="chart-legend" style={{ marginTop: 0 }}>
          {layers.map((l) => {
            const isActive = activeGenre === l.genre;
            return (
              <button
                key={l.genre}
                type="button"
                className={`legend-pill ${isActive ? 'active' : ''}`}
                onMouseEnter={() => setActiveGenre(l.genre)}
                onMouseLeave={() => setActiveGenre(null)}
                onClick={() => setActiveGenre((cur) => (cur === l.genre ? null : l.genre))}
              >
                <span className="legend-swatch" style={{ background: l.color }} />
                {titleCase(l.genre)}
              </button>
            );
          })}
        </div>
        <span className="font-mono text-xs muted">
          {focused
            ? `${titleCase(focused.genre)}: ${formatMinutesHuman(focused.totalMinutes)} · peak ${focused.peakPeriod} (${formatMinutesHuman(focused.peakVal)})`
            : 'Hover or click a genre band to isolate'}
        </span>
      </div>
    </div>
  );
};
