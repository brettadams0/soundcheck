import React from 'react';
import { AnimatedNumber } from '../AnimatedNumber';
import { formatMinutesHuman } from '../../utils/format';

interface EraTimelineProps {
  decades: { decade: string; minutes: number; sharePct: number }[];
  listeningAge: number;
}

export const EraTimeline: React.FC<EraTimelineProps> = ({ decades, listeningAge }) => {
  const maxPct = Math.max(10, ...decades.map((d) => d.sharePct));
  const peakDecade = [...decades].sort((a, b) => b.minutes - a.minutes)[0];

  const ageCaption =
    listeningAge >= 42
      ? `Your ears live in the crate room — deep catalog pressings pull your Listening Age up to ${listeningAge}.`
      : listeningAge <= 26
        ? `Fresh-pressed rotation: you lean strongly toward current-decade releases (${peakDecade?.decade ?? '2020s'}).`
        : `A balanced vinyl shelf: anchored in the ${peakDecade?.decade ?? '2020s'} with steady classics pulling your Listening Age to ${listeningAge}.`;

  return (
    <div className="stack-md">
      <div className="row-between row-wrap">
        <div>
          <div className="section-label">Estimated Listening Age</div>
          <div className="kpi-value" style={{ marginTop: 4 }}>
            <AnimatedNumber value={listeningAge} format={(n) => `${Math.round(n)} yrs`} />
          </div>
        </div>
        <span className="badge badge-brass">Weighted by Release Era</span>
      </div>

      <div className="stack-sm" data-testid="analytics-decades-list">
        {decades.map((d) => (
          <div key={d.decade} className="row" style={{ gap: 10 }}>
            <span className="font-mono text-xs" style={{ width: 44, flexShrink: 0 }}>{d.decade}</span>
            <div className="progress-track flex-1" style={{ height: 10 }}>
              <div
                className="progress-fill brass"
                style={{ width: `${Math.round((d.sharePct / maxPct) * 100)}%` }}
              />
            </div>
            <span
              className="font-mono text-xs muted"
              style={{ minWidth: 108, textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              {d.sharePct}% ({formatMinutesHuman(d.minutes)})
            </span>
          </div>
        ))}
      </div>

      <div className="editorial-caption">
        <strong>What this means for you:</strong> {ageCaption}
      </div>
    </div>
  );
};
