import React from 'react';
import type { AnalyticsSummary } from '../../engines/analyticsEngine';

interface PodcastChartsProps {
  podcast: AnalyticsSummary['podcastAnalytics'];
}

export const PodcastCharts: React.FC<PodcastChartsProps> = ({ podcast }) => {
  return (
    <div className="grid-3">
      <div className="card stack-md">
        <div>
          <div className="section-label">Completion Funnel</div>
          <h3 className="card-title" style={{ marginTop: 4 }}>Episode Follow-Through</h3>
        </div>
        <div className="stack-sm">
          {podcast.completionFunnel.map((stage) => (
            <div key={stage.stage} className="stack-sm" style={{ gap: 4 }}>
              <div className="row-between text-xs">
                <strong>{stage.stage}</strong>
                <span className="font-mono muted">{stage.pct}% ({stage.count})</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill podcast" style={{ width: `${stage.pct}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card stack-md">
        <div>
          <div className="section-label">Length vs Completion</div>
          <h3 className="card-title" style={{ marginTop: 4 }}>Sweet-Spot Duration</h3>
        </div>
        <div className="stack-sm">
          {podcast.lengthHistogram.map((row) => (
            <div key={row.bucket} className="row" style={{ gap: 10 }}>
              <span className="font-mono text-xs" style={{ width: 56 }}>{row.bucket}</span>
              <div className="progress-track flex-1" style={{ height: 9 }}>
                <div className="progress-fill podcast" style={{ width: `${row.avgCompletionPct}%` }} />
              </div>
              <span className="font-mono text-xs muted" style={{ width: 68, textAlign: 'right' }}>
                {row.avgCompletionPct}% ({row.count})
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="card stack-md">
        <div>
          <div className="section-label">Backlog Burn-Down</div>
          <h3 className="card-title" style={{ marginTop: 4 }}>Queue Projection</h3>
        </div>
        <div className="kpi-value" style={{ color: 'var(--accent-podcast)' }}>
          {podcast.backlogHours} hrs
        </div>
        <p className="text-sm muted">
          Unplayed &amp; in-progress remaining across saved episodes. At your current pace of{' '}
          <strong className="font-mono">{podcast.weeklyPodcastHours}h/wk</strong>, you will clear your backlog in{' '}
          <strong className="font-mono">{podcast.weeksToClearBacklog} weeks</strong>.
        </p>
        <div className="row-wrap">
          <span className="badge badge-ok">{podcast.finishedEpisodesCount} finished</span>
          <span className="badge badge-podcast">{podcast.inProgressCount} in-progress</span>
          <span className="badge badge-warn">{podcast.abandonedCount} abandoned</span>
        </div>
      </div>
    </div>
  );
};
