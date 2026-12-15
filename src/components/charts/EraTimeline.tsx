import React from 'react';

interface EraTimelineProps {
  decades: { decade: string; minutes: number; sharePct: number }[];
  listeningAge: number;
}

export const EraTimeline: React.FC<EraTimelineProps> = ({ decades, listeningAge }) => {
  const maxPct = Math.max(10, ...decades.map((d) => d.sharePct));
  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <div className="section-label">Estimated Listening Age</div>
          <div className="kpi-value" style={{ marginTop: 4 }}>{listeningAge} yrs</div>
        </div>
        <span className="badge badge-brass">Weighted by Release Era</span>
      </div>

      <div className="stack-sm">
        {decades.map((d) => (
          <div key={d.decade} className="row" style={{ gap: 10 }}>
            <span className="font-mono text-xs" style={{ width: 44 }}>{d.decade}</span>
            <div className="progress-track flex-1" style={{ height: 10 }}>
              <div
                className="progress-fill brass"
                style={{ width: `${Math.round((d.sharePct / maxPct) * 100)}%` }}
              />
            </div>
            <span className="font-mono text-xs muted" style={{ width: 64, textAlign: 'right' }}>
              {d.sharePct}% ({d.minutes}m)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
