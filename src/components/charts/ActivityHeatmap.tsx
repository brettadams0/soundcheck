import React, { useState } from 'react';
import type { HeatmapCell } from '../../engines/analyticsEngine';

interface ActivityHeatmapProps {
  cells: HeatmapCell[];
}

export const ActivityHeatmap: React.FC<ActivityHeatmapProps> = ({ cells }) => {
  const [date, setDate] = useState('');
  const selected = cells.find(cell => cell.date === date);
  const currentIndex = selected ? cells.indexOf(selected) : cells.length - 1;
  const cellSize = 11;
  const gap = 3;
  const step = cellSize + gap;
  const width = 53 * step + 28;
  const height = 7 * step + 18;

  const levelFill = (level: HeatmapCell['level']) => {
    if (level === 0) return 'var(--bg-surface-sunk)';
    if (level === 1) return 'color-mix(in srgb, var(--accent-music) 28%, var(--bg-surface-sunk))';
    if (level === 2) return 'color-mix(in srgb, var(--accent-music) 52%, var(--bg-surface-sunk))';
    if (level === 3) return 'color-mix(in srgb, var(--accent-music) 78%, var(--bg-surface-sunk))';
    return 'var(--accent-music)';
  };

  return (
    <div className="chart-box">
      <div style={{ overflowX: 'auto' }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="chart-svg"
          style={{ minWidth: 640 }}
          role="group"
          aria-label="52-week listening activity calendar heatmap"
        >
          {['Sun', 'Tue', 'Thu', 'Sat'].map((lbl, idx) => (
            <text
              key={lbl}
              x={0}
              y={idx * 2 * step + 14}
              fontFamily="var(--font-mono)"
              fontSize="8.5"
              fill="var(--ink-muted)"
            >
              {lbl}
            </text>
          ))}
          {cells.map((cell, index) => (
            <rect
              key={cell.date}
              x={26 + cell.week * step}
              y={4 + cell.dayOfWeek * step}
              width={cellSize}
              height={cellSize}
              rx={2}
              fill={levelFill(cell.level)}
              stroke={selected?.date === cell.date ? 'var(--ink-primary)' : 'none'}
              strokeWidth={1.2}
              tabIndex={index === currentIndex ? 0 : -1}
              role="img"
              onMouseEnter={() => setDate(cell.date)}
              onClick={() => setDate(cell.date)}
              onFocus={() => setDate(cell.date)}
              onKeyDown={event => {
                const offset = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1,
                  Home: -index, End: cells.length - index - 1 }[event.key];
                if (offset === undefined) return;
                event.preventDefault();
                const next = Math.max(0, Math.min(cells.length - 1, index + offset));
                event.currentTarget.ownerSVGElement?.querySelectorAll('rect')[next]?.focus();
              }}
              style={{ cursor: 'pointer' }}
            >
              <title>{`${cell.date}: ${cell.minutes}m across ${cell.streams} streams`}</title>
            </rect>
          ))}
        </svg>
      </div>
      <div className="row-between" style={{ marginTop: 10 }}>
        <span className="font-mono text-xs muted">
          {selected
            ? `${selected.date} · ${selected.minutes} min (${selected.streams} streams)`
            : 'Tap a day or use the arrow keys to explore'}
        </span>
        <div className="row" style={{ gap: 4 }}>
          <span className="text-xs muted">Less</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              style={{
                width: 10,
                height: 10,
                borderRadius: 2,
                background: levelFill(lvl),
                display: 'inline-block',
              }}
            />
          ))}
          <span className="text-xs muted">More</span>
        </div>
      </div>
    </div>
  );
};
