import React, { useState } from 'react';

interface PolarClockProps {
  data: { hour: number; musicMin: number; podcastMin: number; totalMin: number }[];
  peakHour: number;
  label: string;
}

export const PolarClock: React.FC<PolarClockProps> = ({ data, peakHour, label }) => {
  const [hoverHour, setHoverHour] = useState<number | null>(null);
  const maxMin = Math.max(1, ...data.map((d) => d.totalMin));
  const cx = 150;
  const cy = 150;
  const innerR = 42;
  const maxR = 114;

  const active = data[hoverHour ?? peakHour] ?? data[0]!;

  return (
    <div className="chart-box">
      <svg
        viewBox="0 0 300 300"
        className="chart-svg"
        style={{ maxWidth: 300, margin: '0 auto' }}
        role="group"
        aria-label={`24-hour polar listening clock, peak at ${peakHour}:00`}
      >
        {[0.33, 0.66, 1].map((ring) => (
          <circle
            key={ring}
            cx={cx}
            cy={cy}
            r={innerR + (maxR - innerR) * ring}
            fill="none"
            stroke="var(--border-subtle)"
            strokeDasharray={ring === 1 ? undefined : '2 3'}
          />
        ))}

        {data.map((slot) => {
          const a0 = ((slot.hour - 6) / 24) * Math.PI * 2;
          const a1 = ((slot.hour - 5.2) / 24) * Math.PI * 2;
          const rMusic = innerR + (slot.musicMin / maxMin) * (maxR - innerR);
          const rTotal = innerR + (slot.totalMin / maxMin) * (maxR - innerR);

          const arc = (rIn: number, rOut: number) => {
            if (rOut <= rIn + 0.5) return '';
            const x1 = cx + rIn * Math.cos(a0);
            const y1 = cy + rIn * Math.sin(a0);
            const x2 = cx + rOut * Math.cos(a0);
            const y2 = cy + rOut * Math.sin(a0);
            const x3 = cx + rOut * Math.cos(a1);
            const y3 = cy + rOut * Math.sin(a1);
            const x4 = cx + rIn * Math.cos(a1);
            const y4 = cy + rIn * Math.sin(a1);
            return `M ${x1} ${y1} L ${x2} ${y2} A ${rOut} ${rOut} 0 0 1 ${x3} ${y3} L ${x4} ${y4} A ${rIn} ${rIn} 0 0 0 ${x1} ${y1} Z`;
          };

          const isHighlighted = hoverHour === slot.hour || (hoverHour === null && slot.hour === peakHour);
          const dimmed = hoverHour !== null && hoverHour !== slot.hour;

          return (
            <g
              key={slot.hour}
              tabIndex={0}
              role="img"
              aria-label={`${String(slot.hour).padStart(2, '0')}:00 — ${slot.musicMin}m music, ${slot.podcastMin}m podcasts`}
              className="chart-interactive-wedge"
              onClick={() => setHoverHour(slot.hour)}
              onMouseEnter={() => setHoverHour(slot.hour)}
              onMouseLeave={() => setHoverHour(null)}
              onFocus={() => setHoverHour(slot.hour)}
              onBlur={() => setHoverHour(null)}
              style={{ cursor: 'pointer', outlineOffset: 3 }}
            >
              {slot.musicMin > 0 && (
                <path
                  d={arc(innerR, rMusic)}
                  fill="var(--accent-music)"
                  opacity={isHighlighted ? 1 : dimmed ? 0.35 : 0.78}
                  stroke={isHighlighted ? 'var(--ink-primary)' : 'none'}
                  strokeWidth={isHighlighted ? 1.1 : 0}
                />
              )}
              {slot.podcastMin > 0 && (
                <path
                  d={arc(rMusic, rTotal)}
                  fill="var(--accent-podcast)"
                  opacity={isHighlighted ? 1 : dimmed ? 0.35 : 0.82}
                  stroke={isHighlighted ? 'var(--ink-primary)' : 'none'}
                  strokeWidth={isHighlighted ? 1.1 : 0}
                />
              )}
              <title>{`${String(slot.hour).padStart(2, '0')}:00 — Music ${slot.musicMin}m, Podcasts ${slot.podcastMin}m`}</title>
            </g>
          );
        })}

        {[
          { hr: '00', x: cx, y: 20 },
          { hr: '06', x: 282, y: cy + 4 },
          { hr: '12', x: cx, y: 290 },
          { hr: '18', x: 18, y: cy + 4 },
        ].map((tick) => (
          <text
            key={tick.hr}
            x={tick.x}
            y={tick.y}
            textAnchor="middle"
            fontFamily="var(--font-mono)"
            fontSize="10"
            fill="var(--ink-muted)"
          >
            {tick.hr}:00
          </text>
        ))}

        <circle cx={cx} cy={cy} r={innerR - 3} fill="var(--bg-surface)" stroke="var(--border-subtle)" />
        <text x={cx} y={cy - 4} textAnchor="middle" fontFamily="var(--font-mono)" fontSize="13" fontWeight="600" fill="var(--ink-primary)">
          {String(active.hour).padStart(2, '0')}:00
        </text>
        <text x={cx} y={cy + 13} textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink-muted)">
          {active.totalMin}m total
        </text>
      </svg>

      <div className="row-between row-wrap" style={{ marginTop: 10 }}>
        <div className="chart-legend" style={{ marginTop: 0 }}>
          <span><span className="legend-swatch" style={{ background: 'var(--accent-music)' }} />Music ({active.musicMin}m)</span>
          <span><span className="legend-swatch" style={{ background: 'var(--accent-podcast)' }} />Podcasts ({active.podcastMin}m)</span>
        </div>
        <span className="badge badge-brass">{label}</span>
      </div>
    </div>
  );
};
