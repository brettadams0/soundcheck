import React from 'react';
import type { GenreSeriesPoint } from '../../engines/analyticsEngine';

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

export const GenreStreamgraph: React.FC<GenreStreamgraphProps> = ({ genres, series }) => {
  if (series.length < 2 || genres.length === 0) {
    return <p className="text-sm muted">Not enough historical periods in this window to render a streamgraph.</p>;
  }

  const width = 560;
  const height = 210;
  const padX = 20;
  const padY = 18;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2 - 22;

  const maxStack = Math.max(
    1,
    ...series.map((pt) => genres.reduce((acc, g) => acc + (pt.totals[g] ?? 0), 0)),
  );

  const stepX = innerW / Math.max(1, series.length - 1);

  const layers = genres.map((genre, gIdx) => {
    const topPts: [number, number][] = [];
    const botPts: [number, number][] = [];

    series.forEach((pt, i) => {
      const totalAtI = genres.reduce((acc, g) => acc + (pt.totals[g] ?? 0), 0);
      let below = 0;
      for (let k = 0; k < gIdx; k++) below += pt.totals[genres[k]!] ?? 0;
      const val = pt.totals[genre] ?? 0;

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

    return { genre, d, color: STREAM_COLORS[gIdx % STREAM_COLORS.length]! };
  });

  return (
    <div className="chart-box">
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img" aria-label="Genre evolution streamgraph over time">
        {layers.map((layer) => (
          <path key={layer.genre} d={layer.d} fill={layer.color} opacity={0.86}>
            <title>{layer.genre}</title>
          </path>
        ))}
        {series.map((pt, i) => {
          if (series.length > 6 && i % 2 !== 0 && i !== series.length - 1) return null;
          return (
            <text
              key={pt.period}
              x={padX + i * stepX}
              y={height - 4}
              textAnchor="middle"
              fontFamily="var(--font-mono)"
              fontSize="9"
              fill="var(--ink-muted)"
            >
              {pt.period}
            </text>
          );
        })}
      </svg>

      <div className="chart-legend">
        {layers.map((l) => (
          <span key={l.genre}>
            <span className="legend-swatch" style={{ background: l.color }} />
            {l.genre.replace(/\b\w/g, (c) => c.toUpperCase())}
          </span>
        ))}
      </div>
    </div>
  );
};
