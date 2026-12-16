import React, { useMemo } from 'react';
import { ExternalLink, Play, X } from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { computeEntityStats } from '../engines/analyticsEngine';
import { SleeveArt } from './SleeveArt';
import { formatMinutesHuman, formatShortDate } from '../utils/format';
import { useEscapeKey } from '../utils/useEscapeKey';

export const EntityDetailDrawer: React.FC = () => {
  const { activeEntity, closeEntity, streams, library, startAudition, openEntity } = useSoundcheck();
  useEscapeKey(Boolean(activeEntity), closeEntity);

  const stats = useMemo(() => {
    if (!activeEntity) return null;
    return computeEntityStats(activeEntity, streams, library);
  }, [activeEntity, streams, library]);

  if (!activeEntity || !stats) return null;

  const maxMonth = Math.max(1, ...stats.monthlySparkline.map((m) => m.minutes));

  return (
    <div
      className="overlay-backdrop drawer-align"
      role="dialog"
      aria-modal="true"
      aria-labelledby="entity-drawer-title"
      data-testid="entity-detail-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeEntity();
      }}
    >
      <div className="drawer-panel">
        <div className="drawer-header">
          <div className="row min-w-0">
            <SleeveArt seed={stats.seed} label={stats.title} kind={stats.kind} size={54} />
            <div className="min-w-0">
              <div className="section-label">{stats.type}</div>
              <h2 id="entity-drawer-title" className="card-title truncate" style={{ marginTop: 2 }}>
                {stats.title}
              </h2>
              <p className="card-subtitle truncate">{stats.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={closeEntity}
            aria-label="Close entity detail"
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body stack-md">
          <div className="row-wrap">
            {stats.metadataBadges.map((b, i) => (
              <span key={i} className={`badge ${stats.kind === 'podcast' ? 'badge-podcast' : 'badge-music'}`}>
                {b}
              </span>
            ))}
          </div>

          {stats.description && <p className="text-sm muted">{stats.description}</p>}

          <div className="grid-2" style={{ gap: 10 }}>
            <div className="card card-compact">
              <div className="section-label">Listening Time</div>
              <div className="kpi-value" style={{ fontSize: '1.35rem', marginTop: 4 }}>
                {formatMinutesHuman(stats.totalMinutes)}
              </div>
              <div className="text-xs muted">{stats.totalStreams} plays logged</div>
            </div>
            <div className="card card-compact">
              <div className="section-label">Completion</div>
              <div className="kpi-value" style={{ fontSize: '1.35rem', marginTop: 4 }}>
                {100 - stats.skipRatePct}%
              </div>
              <div className="text-xs muted">{stats.skipRatePct}% skip rate</div>
            </div>
          </div>

          <div className="card card-compact stack-sm">
            <div className="row-between">
              <span className="section-label">Personal Timeline</span>
              <span className="font-mono text-xs muted">
                {stats.firstPlayed ? formatShortDate(stats.firstPlayed) : '—'} →{' '}
                {stats.lastPlayed ? formatShortDate(stats.lastPlayed) : '—'}
              </span>
            </div>
            {stats.monthlySparkline.length > 0 ? (
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 68, paddingTop: 8 }}>
                {stats.monthlySparkline.map((pt) => (
                  <div
                    key={pt.month}
                    title={`${pt.month}: ${pt.minutes} min`}
                    style={{
                      flex: 1,
                      height: `${Math.max(8, Math.round((pt.minutes / maxMonth) * 100))}%`,
                      background: stats.kind === 'podcast' ? 'var(--accent-podcast)' : 'var(--accent-music)',
                      borderRadius: 2,
                      opacity: 0.85,
                    }}
                  />
                ))}
              </div>
            ) : (
              <p className="text-xs muted">No direct streaming events matched in this window.</p>
            )}
          </div>

          {stats.playlistsContaining.length > 0 && (
            <div className="stack-sm">
              <div className="section-label">Appears In Playlists</div>
              <div className="row-wrap">
                {stats.playlistsContaining.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => openEntity({ type: 'playlist', id: pl.id })}
                  >
                    {pl.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="drawer-footer">
          {(activeEntity.type === 'track' || activeEntity.type === 'episode') && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                startAudition({
                  id: activeEntity.id,
                  uri: activeEntity.id,
                  title: stats.title,
                  subtitle: stats.subtitle,
                  type: activeEntity.type === 'episode' ? 'episode' : 'track',
                  durationMs: 210_000,
                  spotifyUrl: stats.spotifyUrl,
                  seed: stats.seed,
                })
              }
            >
              <Play size={14} />
              Audition
            </button>
          )}
          <a
            href={stats.spotifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-ink"
          >
            Open in Spotify
            <ExternalLink size={13} />
          </a>
        </div>
      </div>
    </div>
  );
};
