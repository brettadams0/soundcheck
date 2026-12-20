import React, { useMemo, useRef } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { computeEntityStats } from '../engines/analyticsEngine';
import { SleeveArt } from './SleeveArt';
import { formatDurationMs, formatMinutesHuman, formatShortDate } from '../utils/format';
import { dateRangeToSpotifyTimeRange, getLiveRangeLabel } from '../data/liveAnalytics';
import { useEscapeKey } from '../utils/useEscapeKey';
import { useDialogFocus } from '../utils/useDialogFocus';

export const EntityDetailDrawer: React.FC = () => {
  const {
    dataMode, liveAnalyticsScope,
    activeEntity,
    closeEntity,
    streams,
    library,
    liveAnalyticsData,
    openEntity,
    pendingMutation,
    activeWizardId,
    historyOpen,
  } = useSoundcheck();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const isTopOverlay = Boolean(activeEntity) && !pendingMutation && !activeWizardId && !historyOpen;
  useEscapeKey(isTopOverlay, closeEntity);
  useDialogFocus(isTopOverlay, panelRef);

  const stats = useMemo(() => {
    if (!activeEntity) return null;
    return computeEntityStats(activeEntity, streams, library, liveAnalyticsData);
  }, [activeEntity, streams, library, liveAnalyticsData]);

  const resolvedUri = useMemo(() => {
    if (!activeEntity) return '';
    if (activeEntity.id.startsWith('spotify:')) return activeEntity.id;
    if (activeEntity.type === 'track') {
      const tr =
        library.likedTracks.find((t) => t.id === activeEntity.id) ??
        library.playlists.flatMap((p) => p.items).find((i) => i.track?.id === activeEntity.id)?.track;
      return tr?.uri ?? `spotify:track:${activeEntity.id}`;
    }
    if (activeEntity.type === 'episode') {
      const ep = library.savedEpisodes.find((e) => e.id === activeEntity.id);
      return ep?.uri ?? `spotify:episode:${activeEntity.id}`;
    }
    return activeEntity.id;
  }, [activeEntity, library]);

  if (!activeEntity || !stats) return null;

  const estimated = dataMode === 'live' && liveAnalyticsScope === 'live_api';
  const liveSong = estimated && activeEntity.type === 'track';
  const recentMusic = liveSong ? streams.filter(event => event.contentType === 'music') : [];
  const positions = liveSong ? (['30d', '6m', 'all'] as const).map(period => ({
    period: getLiveRangeLabel(period),
    rank: (liveAnalyticsData?.topTracks[dateRangeToSpotifyTimeRange(period)].findIndex(track =>
      track.uri === resolvedUri || track.id === activeEntity.id) ?? -1) + 1,
  })) : [];
  const item = /^spotify:(track|episode):([a-zA-Z0-9]{22})$/.exec(resolvedUri);
  const url = item ? `https://open.spotify.com/${item[1]}/${item[2]}`
    : /^https:\/\/open\.spotify\.com\/(album|artist|show|playlist)\/[a-zA-Z0-9]{22}/.test(stats.spotifyUrl) ? stats.spotifyUrl
    : `https://open.spotify.com/search/${encodeURIComponent(stats.title + ' ' + stats.subtitle)}`;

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
      <div ref={panelRef} tabIndex={-1} className="drawer-panel">
        <div className="drawer-header">
          <div className="row min-w-0">
            <SleeveArt
              seed={stats.seed}
              label={stats.title}
              imageUrl={stats.imageUrl}
              kind={stats.kind}
              size={54}
            />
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

          {liveSong ? (
            <section className="card card-compact stack-md" aria-label="Song statistics" data-testid="song-stats">
              {positions.some(position => position.rank > 0) && <div className="stack-sm">
                <h3 className="section-label">Spotify rank</h3>
                {positions.map(({ period, rank }) => (
                  <div key={period} className="row-between">
                    <span className="text-sm">{period}</span>
                    {rank ? <strong className="font-mono">#{rank}</strong> : <span className="text-xs muted">Unranked</span>}
                  </div>
                ))}
              </div>}
              <div className="stack-sm">
                <h3 className="section-label">Recent plays</h3>
                {stats.totalStreams > 0 ? <>
                  <strong className="kpi-value">{stats.totalStreams} {stats.totalStreams === 1 ? 'play' : 'plays'}</strong>
                  <span className="text-sm muted">Based on {recentMusic.length} recent music {recentMusic.length === 1 ? 'play' : 'plays'} returned by Spotify.</span>
                  {stats.lastPlayed && <span className="text-sm">Last played {new Date(stats.lastPlayed).toLocaleString()}</span>}
                </> : <p className="text-sm">{liveAnalyticsData?.recentReadFailed
                  ? 'Spotify couldn’t load recent plays. Refresh your library to try again.'
                  : recentMusic.length ? 'This song is outside the recent plays Spotify returned. You may have played it earlier.'
                    : 'Spotify returned no recent music plays for this account.'}</p>}
                {stats.durationMs != null && stats.durationMs > 0 && <span className="text-sm muted">Track length · {formatDurationMs(stats.durationMs)}</span>}
                <p className="text-xs muted">Spotify doesn’t supply lifetime or period play counts.</p>
              </div>
            </section>
          ) : estimated && !stats.totalStreams ? (
            <p className="callout text-sm">No matching recent activity is available from Spotify.</p>
          ) : <div className="grid-2" style={{ gap: 10 }}>
            <div className="card card-compact">
              <div className="section-label">{estimated ? 'Estimated time' : 'Listening time'}</div>
              <div className="kpi-value" style={{ fontSize: '1.3rem', marginTop: 4 }}>
                {formatMinutesHuman(stats.totalMinutes)}
              </div>
              <div className="text-xs muted">{stats.totalStreams} {estimated ? 'recent or progress entries' : 'plays logged'}</div>
            </div>
            <div className="card card-compact">
              <div className="section-label">{estimated ? 'Listening history' : 'Not skipped'}</div>
              <div className="kpi-value" style={{ fontSize: '1.3rem', marginTop: 4 }}>
                {estimated || !stats.totalStreams ? '—' : `${100 - stats.skipRatePct}%`}
              </div>
              <div className="text-xs muted">{estimated ? 'Spotify doesn’t supply skip rates.' : `${stats.skipRatePct}% skip rate`}</div>
            </div>
          </div>}

          {!(estimated && (liveSong || !stats.totalStreams || stats.kind === 'podcast')) && <div className="card card-compact stack-sm">
            <div className="row-between">
              <span className="section-label">Timeline</span>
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
                      transition: 'height 220ms var(--ease-out)',
                    }}
                  />
                ))}
              </div>
            ) : (
              <p className="text-xs muted">No direct streaming events matched in this window.</p>
            )}
          </div>}

          {stats.playlistsContaining.length > 0 && (
            <div className="stack-sm">
              <div className="section-label">In playlists</div>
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
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-ink"
            aria-label={`Open in Spotify · ${stats.title}`}
          >
            Open in Spotify
            <ExternalLink size={13} />
          </a>
        </div>
      </div>
    </div>
  );
};
