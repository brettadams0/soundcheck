import React from 'react';
import type { AnalyticsSummary } from '../../engines/analyticsEngine';
import { AnimatedNumber } from '../AnimatedNumber';

interface PodcastChartsProps {
  podcast: AnalyticsSummary['podcastAnalytics'];
  liveApiNote?: string;
}

export const PodcastCharts: React.FC<PodcastChartsProps> = ({ podcast, liveApiNote }) => {
  const totalPodcastPlays = podcast.completionFunnel[0]?.count ?? 0;
  const nonEmptyBuckets = podcast.lengthHistogram.filter((b) => b.count > 0);
  const sweetSpot = [...nonEmptyBuckets].sort((a, b) => b.avgCompletionPct - a.avgCompletionPct)[0];

  const backlogCaption = liveApiNote ?? (
    totalPodcastPlays === 0
      ? liveApiNote ?? 'No podcast listening events logged in this window yet.'
      : podcast.weeksToClearBacklog > 6
        ? `Your queue is growing faster than your commute — sweeping finished or abandoned episodes can drop ${podcast.backlogHours} hrs into a breezy weekend list.`
        : sweetSpot
          ? `Healthy queue pace! You finish ${sweetSpot.bucket} episodes best (${sweetSpot.avgCompletionPct}% completion).`
          : 'Podcast progress tracked from your current listening window.');

  return (
    <div className="stack-md">
      <div className="grid-3">
        <div className="card stack-md">
          <div>
            <div className="section-label">Completion Funnel</div>
            <h3 className="card-title" style={{ marginTop: 4 }}>Episode Follow-Through</h3>
          </div>
          {totalPodcastPlays > 0 ? (
            <div className="stack-sm">
              {podcast.completionFunnel.map((stage) => (
                <div key={stage.stage} className="stack-sm" style={{ gap: 4 }}>
                  <div className="row-between text-xs">
                    <strong>{stage.stage}</strong>
                    <span className="font-mono muted" style={{ whiteSpace: 'nowrap' }}>
                      {stage.pct}% ({stage.count})
                    </span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill podcast" style={{ width: `${stage.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm muted" data-testid="podcast-funnel-empty">
              {liveApiNote ?? 'No podcast listening events in the current window.'}
            </p>
          )}
        </div>

        <div className="card stack-md">
          <div>
            <div className="section-label">Length vs Completion</div>
            <h3 className="card-title" style={{ marginTop: 4 }}>Sweet-Spot Duration</h3>
          </div>
          {totalPodcastPlays > 0 ? (
            <div className="stack-sm">
              {podcast.lengthHistogram.map((row) => (
                <div key={row.bucket} className="row" style={{ gap: 10 }}>
                  <span className="font-mono text-xs" style={{ width: 56, flexShrink: 0 }}>{row.bucket}</span>
                  <div className="progress-track flex-1" style={{ height: 9 }}>
                    <div className="progress-fill podcast" style={{ width: `${row.avgCompletionPct}%` }} />
                  </div>
                  <span
                    className="font-mono text-xs muted"
                    style={{ minWidth: 74, textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0 }}
                  >
                    {row.avgCompletionPct}% ({row.count})
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm muted">
              {liveApiNote
                ? 'Spotify’s live API does not expose podcast play history. Drop an Export ZIP to analyze episode lengths.'
                : 'No podcast episodes logged in this window.'}
            </p>
          )}
        </div>

        <div className="card stack-md">
          <div>
            <div className="section-label">Backlog Burn-Down</div>
            <h3 className="card-title" style={{ marginTop: 4 }}>Queue Projection</h3>
          </div>
          <div className="kpi-value" style={{ color: 'var(--accent-podcast)' }}>
            <AnimatedNumber value={podcast.backlogHours} format={(n) => `${Math.round(n)} hrs`} />
          </div>
          <p className="text-sm muted">
            {podcast.weeklyPodcastHours > 0 ? (
              <>
                Unplayed &amp; in-progress remaining across saved episodes. At your current pace of{' '}
                <strong className="font-mono">{podcast.weeklyPodcastHours}h/wk</strong>, you will clear your backlog in{' '}
                <strong className="font-mono">{podcast.weeksToClearBacklog} weeks</strong>.
              </>
            ) : (
              'Unplayed & in-progress remaining across saved episodes. Weekly burn-down pace requires podcast listening history.'
            )}
          </p>
          <div className="row-wrap">
            <span className="badge badge-ok">{podcast.finishedEpisodesCount} finished</span>
            <span className="badge badge-podcast">{podcast.inProgressCount} in-progress</span>
            <span className="badge badge-warn">{podcast.abandonedCount} partial</span>
          </div>
        </div>
      </div>

      <div className="editorial-caption">
        <strong>What this means for you:</strong> {backlogCaption}
        {totalPodcastPlays > 0 && liveApiNote ? ` ${liveApiNote}` : ''}
      </div>
    </div>
  );
};
