import React from 'react';
import type { IcebergTier } from '../../engines/analyticsEngine';

interface IcebergChartProps {
  tiers: IcebergTier[];
  obscurityIndex: number;
  onSelectArtist: (artistId: string) => void;
}

const TIER_BG = [
  'color-mix(in srgb, var(--accent-podcast) 8%, var(--bg-surface))',
  'color-mix(in srgb, var(--accent-podcast) 14%, var(--bg-surface))',
  'color-mix(in srgb, var(--accent-podcast) 20%, var(--bg-surface))',
  'color-mix(in srgb, var(--accent-podcast) 27%, var(--bg-surface))',
  'color-mix(in srgb, var(--accent-podcast) 35%, var(--bg-surface))',
  'color-mix(in srgb, var(--accent-podcast) 44%, var(--bg-surface))',
];

export const IcebergChart: React.FC<IcebergChartProps> = ({ tiers, obscurityIndex, onSelectArtist }) => {
  const obscurityCaption = 'Each shelf shows four or five artists in your ranking. The percentage measures music time outside your five most played artists in the available history.';

  return (
    <div className="stack-sm">
      <div className="row-between row-wrap">
        <span className="text-sm muted">Select an artist to see your listening stats</span>
        <span className="badge badge-podcast" style={{ flexShrink: 0 }}>
          {obscurityIndex}% beyond top five
        </span>
      </div>
      <div className="iceberg-stack">
        {tiers.map((tier, idx) => (
          <div
            key={tier.id}
            className="iceberg-tier"
            style={{ background: TIER_BG[idx] }}
          >
            <div className="iceberg-tier-header">
              <span>{tier.label}</span>
              <span className="muted">{tier.depthRange}</span>
            </div>
            <div className="iceberg-artists">
              {tier.artists.length > 0 ? (
                tier.artists.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    className="iceberg-artist-btn"
                    onClick={() => onSelectArtist(art.id)}
                  >
                    {art.name} <span className="font-mono text-xs muted">#{art.obscurity}</span>
                  </button>
                ))
              ) : (
                <span className="text-xs muted">No artists in this shelf for the selected window.</span>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="editorial-caption">
        {obscurityCaption}
      </div>
    </div>
  );
};
