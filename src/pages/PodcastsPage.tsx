import { SpotifyLink } from '../components/SpotifyLink';
import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Headphones,
  Info,
  ListPlus,
  Trash2,
  UserMinus,
} from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import {
  auditDormantShows,
  categorizeSavedEpisodes,
  groupBacklogByShow,
  packCommuteQueue,
  recommendPerfectFitPodcasts,
  playlistSource,
} from '../engines/managementEngine';
import { SleeveArt } from '../components/SleeveArt';
import { PodcastCharts } from '../components/charts/PodcastCharts';
import { formatDurationMs, formatMinutesHuman, formatNumber, formatRelativeDays } from '../utils/format';

type PodcastTab = 'sweeper' | 'backlog' | 'commute' | 'shows' | 'recommend';

export const PodcastsPage: React.FC = () => {
  const { uxMode,
    library,
    streams,
    analytics,
    dataMode,
    hasExportVault,
    liveAnalyticsScope,
    setLiveAnalyticsScope,
    liveAnalyticsData,
    requestMutation,
    openEntity,
  } = useSoundcheck();

  const sourceTracks = playlistSource(library);
  const isLiveApiOnly = dataMode === 'live' && liveAnalyticsScope === 'live_api';
  const podcastPlaysCount = analytics.podcastAnalytics.completionFunnel[0]?.count ?? 0;
  const missingResumeScope = isLiveApiOnly && liveAnalyticsData?.resumePointsAvailable === false;
  const livePodcastNote = isLiveApiOnly
    ? podcastPlaysCount > 0
      ? 'Time estimates use saved episode progress. Spotify doesn’t report when or how often you listened.'
      : missingResumeScope
        ? 'No episode progress was returned. Episodes with unknown progress stay out of automatic cleanup.'
        : 'Browse saved episodes and followed shows. Progress appears when Spotify supplies it.'
    : undefined;

  const [tab, setTab] = useState<PodcastTab>('sweeper');
  const [bucketFilter, setBucketFilter] = useState<'all' | 'finished' | 'abandoned' | 'stale' | 'inProgress' | 'unplayed' | 'unknown'>('all');
  const [selectedUris, setSelectedUris] = useState<Set<string>>(new Set());

  const [commuteMinutes, setCommuteMinutes] = useState(45);
  const [commuteMode, setCommuteMode] = useState<'podcast' | 'mixed' | 'music'>('mixed');
  const listeningHistory = tab === 'sweeper' ? analytics.topEpisodes : tab === 'shows' ? analytics.topShows : [];

  const showById = useMemo(
    () => new Map(library.followedShows.map((s) => [s.id, s])),
    [library.followedShows],
  );

  const buckets = useMemo(() => categorizeSavedEpisodes(library.savedEpisodes), [library.savedEpisodes]);
  const backlogByShow = useMemo(
    () => groupBacklogByShow(library.savedEpisodes, library.followedShows),
    [library.savedEpisodes, library.followedShows],
  );
  const showAudits = useMemo(
    () => auditDormantShows(library.followedShows, streams, 180),
    [library.followedShows, streams],
  );
  const commutePack = useMemo(
    () =>
      packCommuteQueue({
        targetMinutes: commuteMinutes,
        mode: commuteMode,
        episodes: library.savedEpisodes,
        tracks: sourceTracks,
      }),
    [commuteMinutes, commuteMode, library.savedEpisodes, sourceTracks],
  );
  const fitPodcasts = useMemo(
    () => recommendPerfectFitPodcasts(library, streams),
    [library, streams],
  );

  const visibleEpisodes = useMemo(() => {
    if (bucketFilter === 'finished') return buckets.finished;
    if (bucketFilter === 'abandoned') return buckets.abandoned;
    if (bucketFilter === 'stale') return buckets.staleOver6Mo;
    if (bucketFilter === 'inProgress') return buckets.inProgress;
    if (bucketFilter === 'unknown') return buckets.unknown;
    if (bucketFilter === 'unplayed') return buckets.unplayed;
    return library.savedEpisodes;
  }, [bucketFilter, buckets, library.savedEpisodes]);

  const sweepEpisodes = (label: string, uris: string[]) => {
    if (uris.length === 0) return;
    const epLookup = new Map(library.savedEpisodes.map((e) => [e.uri, e]));
    requestMutation(
      {
        title: `Sweep ${label} (${uris.length} episodes)`,
        summary: `Remove ${uris.length} episodes from Your Episodes.`,
        targetName: 'Your Episodes',
        warnings: [],
        actionType: 'sweep_episodes',
        diffs: uris.map((u) => {
          const ep = epLookup.get(u);
          return {
            op: 'remove',
            label: ep?.name ?? u,
            detail: ep ? `${ep.showName} · ${Math.round(ep.durationMs / 60_000)}m` : '',
            uri: u,
          };
        }),
      },
      async (backend) => {
        await backend.removeSavedEpisodes(uris);
        setSelectedUris(new Set());
      },
    );
  };

  const savedUriSet = useMemo(
    () => new Set(library.savedEpisodes.map((e) => e.uri)),
    [library.savedEpisodes],
  );
  const validSelectedUris = useMemo(
    () => Array.from(selectedUris).filter((u) => savedUriSet.has(u)),
    [selectedUris, savedUriSet],
  );
  const allVisibleSelected =
    visibleEpisodes.length > 0 && visibleEpisodes.every((e) => selectedUris.has(e.uri));

  const toggleSelectAllVisible = () => {
    setSelectedUris((prev) => {
      const next = new Set(Array.from(prev).filter((u) => savedUriSet.has(u)));
      if (allVisibleSelected) {
        for (const ep of visibleEpisodes) next.delete(ep.uri);
      } else {
        for (const ep of visibleEpisodes) next.add(ep.uri);
      }
      return next;
    });
  };

  const toggleSelect = (uri: string) => {
    setSelectedUris((prev) => {
      const next = new Set(Array.from(prev).filter((u) => savedUriSet.has(u)));
      if (next.has(uri)) next.delete(uri);
      else next.add(uri);
      return next;
    });
  };

  const dormantShows = showAudits.filter((s) => s.isDormant);

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div>
          <h1 className="page-title">Podcast Studio</h1>
          {uxMode === 'guided' ? (
            <p className="page-subtitle" data-testid="guided-hint">Start with finished episodes, or choose Commute to build a queue from the time you have left.</p>
          ) : (
            <div className="power-tools" data-testid="power-tools">
              <strong>Power</strong>
              <button type="button" className="btn btn-sm" onClick={() => { setTab('sweeper'); setBucketFilter('finished') }}>{'Finished'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { setTab('sweeper'); setBucketFilter('inProgress') }}>{'In progress'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { setTab('commute'); setCommuteMinutes(30) }}>{'30 min queue'}</button>
            </div>
          )}
        </div>

        <div className="page-actions">
          <div className="tabs" role="tablist" aria-label="Podcast studio tools">
            <button type="button" role="tab" aria-selected={tab === 'sweeper'} className={`tab-btn ${tab === 'sweeper' ? 'active' : ''}`} onClick={() => setTab('sweeper')} data-testid="pod-tab-sweeper">
              Sweeper ({library.savedEpisodes.length})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'backlog'} className={`tab-btn ${tab === 'backlog' ? 'active' : ''}`} onClick={() => setTab('backlog')} data-testid="pod-tab-backlog">
              By Show
            </button>
            <button type="button" role="tab" aria-selected={tab === 'commute'} className={`tab-btn ${tab === 'commute' ? 'active' : ''}`} onClick={() => setTab('commute')} data-testid="pod-tab-commute">
              Commute Packer
            </button>
            <button type="button" role="tab" aria-selected={tab === 'shows'} className={`tab-btn ${tab === 'shows' ? 'active' : ''}`} onClick={() => setTab('shows')} data-testid="pod-tab-shows">
              Dormant Shows ({dormantShows.length})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'recommend'} className={`tab-btn ${tab === 'recommend' ? 'active' : ''}`} onClick={() => setTab('recommend')} data-testid="pod-tab-recommend">
              Up Next
            </button>
          </div>
        </div>
      </header>

      {dataMode === 'export' && (
        <p className="callout">Listening history shows what you played. Your library export lists saved episodes and followed shows.</p>
      )}

      {isLiveApiOnly && (
        <div className="callout row-between row-wrap" data-testid="live-podcast-notice">
          <div className="row min-w-0" style={{ flex: '1 1 260px', alignItems: 'flex-start', gap: 10 }}>
            <Info size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent-podcast)' }} />
            <div className="stack-sm" style={{ gap: 2 }}>
              <strong className="text-sm">
                {podcastPlaysCount > 0
                  ? 'Live Spotify mode: podcast stats come from episode resume progress'
                  : 'Spotify’s live Web API does not provide podcast play history'}
              </strong>
              <span className="text-xs muted">{livePodcastNote}</span>
            </div>
          </div>
          {hasExportVault && (
              <button
                type="button"
                className="btn btn-sm btn-podcast"
                onClick={() => void setLiveAnalyticsScope('hybrid_export')}
              >
                Use Export History
              </button>
          )}
        </div>
      )}

      <section className="grid-4" aria-label="Podcast overview metrics" data-testid="podcast-kpi-strip">
        <div className="kpi-tile">
          <span className="section-label">{isLiveApiOnly ? 'Estimated progress' : 'Podcast listening'}</span>
          <span className="kpi-value" style={{ color: 'var(--accent-podcast)' }}>
            {isLiveApiOnly && podcastPlaysCount === 0 ? 'Unavailable' : formatMinutesHuman(analytics.podcastMinutes)}
          </span>
          <span className="kpi-meta">
            {isLiveApiOnly
              ? podcastPlaysCount > 0
                ? `${formatNumber(podcastPlaysCount)} episodes with resume progress`
                : 'No listening progress to display'
              : `${formatNumber(podcastPlaysCount)} plays logged`}
          </span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">{isLiveApiOnly ? 'Shows with progress' : 'Shows played'}</span>
          <span className="kpi-value">
            {formatNumber(analytics.uniqueShows)}
          </span>
          <span className="kpi-meta">
            {library.followedShows.length} {dataMode === 'export' ? 'imported' : 'followed'} · {analytics.uniqueShows} {isLiveApiOnly ? 'with progress' : 'with plays'}
          </span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Saved episodes</span>
          <span className="kpi-value">{formatNumber(library.savedEpisodes.length)}</span>
          <span className="kpi-meta">
            {buckets.finished.length} finished · {buckets.inProgress.length} in progress
          </span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">{analytics.topShows.length ? 'Top show' : 'Followed show'}</span>
          <span
            className="kpi-value truncate"
            style={{ fontSize: '1.05rem', fontFamily: 'var(--font-sans)', fontWeight: 600 }}
          >
            {analytics.topShows[0]?.name ?? (library.followedShows[0]?.name ?? '—')}
          </span>
          <span className="kpi-meta">
            {analytics.topShows[0]
              ? `${formatMinutesHuman(analytics.topShows[0].minutes)} · ${analytics.topShows[0].streams} ${isLiveApiOnly ? 'episodes' : 'plays'}`
              : library.followedShows[0]
                ? 'Followed show (no API play history)'
                : 'No podcast shows yet'}
          </span>
        </div>
      </section>

      <h2 className="sr-only">Podcast progress and backlog</h2>
      <PodcastCharts podcast={analytics.podcastAnalytics} liveApiNote={livePodcastNote} />

      {dataMode === 'export' && listeningHistory.length > 0 && (
        <section className="card stack-md" aria-labelledby="podcast-listening-heading">
          <h2 id="podcast-listening-heading" className="card-title">{tab === 'sweeper' ? 'Episodes played' : 'Shows played'}</h2>
          <div className="data-list">
            {listeningHistory.slice(0, 10).map(item => (
              <div key={item.id} className="data-row">
                <button type="button" className="entity-link" onClick={() => openEntity({ type: item.entityType, id: item.id })}>
                  {item.name}
                </button>
                <span className="text-xs muted">{formatMinutesHuman(item.minutes)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'sweeper' && (
        <section className="card stack-md">
          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="card-title">Batch Episode Sweeper</h2>
              <p className="card-subtitle">Finished uses the completion flag. Review entries under 10% or over 90% separately. Age refers to release date. Unknown progress is excluded from automatic sweeps.</p>
            </div>

            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-sm btn-podcast"
                disabled={buckets.finished.length === 0}
                onClick={() => sweepEpisodes('Finished Episodes', buckets.finished.map((e) => e.uri))}
                data-testid="sweep-finished-btn"
              >
                <CheckCircle2 size={14} />
                Sweep Finished ({buckets.finished.length})
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={buckets.abandoned.length === 0}
                onClick={() => sweepEpisodes('Partial episodes (<10% / >90%)', buckets.abandoned.map((e) => e.uri))}
              >
                Review partial ({buckets.abandoned.length})
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={buckets.staleOver6Mo.length === 0}
                onClick={() => sweepEpisodes('Stale >6mo Episodes', buckets.staleOver6Mo.map((e) => e.uri))}
              >
                Sweep &gt;6mo ({buckets.staleOver6Mo.length})
              </button>
              {validSelectedUris.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => sweepEpisodes('Selected Episodes', validSelectedUris)}
                  data-testid="remove-selected-episodes-btn"
                >
                  <Trash2 size={13} />
                  Remove Selected ({validSelectedUris.length})
                </button>
              )}
            </div>
          </div>

          <div className="row-between row-wrap">
            <div className="tabs">
              {(
                [
                  ['all', `All (${library.savedEpisodes.length})`],
                  ['finished', `Finished (${buckets.finished.length})`],
                  ['abandoned', `Partial (${buckets.abandoned.length})`],
                  ['stale', `>6 Months (${buckets.staleOver6Mo.length})`],
                  ['inProgress', `In Progress (${buckets.inProgress.length})`],
                  ['unknown', `Unknown (${buckets.unknown.length})`],
                  ['unplayed', `Unplayed (${buckets.unplayed.length})`],
                ] as const
              ).map(([key, lbl]) => (
                <button
                  key={key}
                  type="button"
                  className={`tab-btn ${bucketFilter === key ? 'active' : ''}`}
                  onClick={() => setBucketFilter(key)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            {visibleEpisodes.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={toggleSelectAllVisible}
                data-testid="toggle-select-visible-episodes"
              >
                {allVisibleSelected ? 'Clear selection' : `Select visible (${visibleEpisodes.length})`}
              </button>
            )}
          </div>

          <div className="data-list">
            {visibleEpisodes.map((ep) => {
              const pct = ep.resumePoint.fullyPlayed
                ? 100
                : Math.round((ep.resumePoint.resumePositionMs / Math.max(1, ep.durationMs)) * 100);
              const remMs = Math.max(0, ep.durationMs - ep.resumePoint.resumePositionMs);
              const artUrl = ep.imageUrl ?? showById.get(ep.showId)?.imageUrl;
              return (
                <div key={ep.id} className="data-row">
                  <div className="row min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={selectedUris.has(ep.uri)}
                      onChange={() => toggleSelect(ep.uri)}
                      aria-label={`Select ${ep.name}`}
                    />
                    <SleeveArt seed={ep.showId} label={ep.showName} imageUrl={artUrl} kind="podcast" size={40} />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        className="entity-link truncate"
                        style={{ maxWidth: '100%' }}
                        onClick={() => openEntity({ type: 'episode', id: ep.id })}
                      >
                        {ep.name}
                      </button>
                      <div className="text-xs muted">
                        {ep.showName} · {formatRelativeDays(ep.releaseDate)} ·{' '}
                        {ep.hasResumePoint === false ? 'Progress unavailable' : ep.resumePoint.fullyPlayed ? 'Completed' : `${Math.round(remMs / 60_000)}m left`}
                      </div>
                      <div className="progress-track" style={{ maxWidth: 220, height: 5, marginTop: 5 }}>
                        <div className="progress-fill podcast" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </div>

                  <div className="row">
                    <span
                      className={`badge ${
                        ep.resumePoint.fullyPlayed
                          ? 'badge-ok'
                          : pct > 0 && (pct < 10 || pct > 90)
                            ? 'badge-warn'
                            : 'badge-podcast'
                      }`}
                    >
                      {ep.hasResumePoint === false ? '—' : ep.resumePoint.fullyPlayed ? '100% Done' : `${pct}%`}
                    </span>
                    <SpotifyLink uri={ep.uri} title={`${ep.name} by ${ep.showName}`} />
                  </div>
                </div>
              );
            })}
            {visibleEpisodes.length === 0 && (
              <p className="text-sm muted">No saved episodes match this filter.</p>
            )}
          </div>
        </section>
      )}

      {tab === 'backlog' && (
        <section className="stack-md">
          <div className="grid-2">
            {backlogByShow.map((grp) => (
              <article key={grp.showId} className="card stack-sm">
                <div className="row-between">
                  <div className="row min-w-0">
                    <SleeveArt
                      seed={grp.showId}
                      label={grp.showName}
                      imageUrl={showById.get(grp.showId)?.imageUrl ?? grp.episodes[0]?.imageUrl}
                      kind="podcast"
                      size={44}
                    />
                    <div className="min-w-0">
                      <button
                        type="button"
                        className="entity-link truncate"
                        onClick={() => openEntity({ type: 'show', id: grp.showId })}
                      >
                        {grp.showName}
                      </button>
                      <div className="text-xs muted">
                        {grp.episodes.length} queued · {grp.remainingMinutes} min remaining
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => sweepEpisodes(`${grp.showName} Backlog`, grp.episodes.map((e) => e.uri))}
                  >
                    Clear show queue
                  </button>
                </div>
                <div className="data-list">
                  {grp.episodes.map((ep) => (
                    <div key={ep.id} className="data-row" style={{ padding: '7px 4px' }}>
                      <span className="truncate text-sm">{ep.name}</span>
                      <span className="font-mono text-xs muted">
                        {Math.round((ep.durationMs - ep.resumePoint.resumePositionMs) / 60_000)}m left
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
          {backlogByShow.length === 0 && (
            <div className="card">
              <p className="text-sm muted">Zero unplayed episodes left in your podcast backlog.</p>
            </div>
          )}
        </section>
      )}

      {tab === 'commute' && (
        <section className="card stack-md">
          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="card-title">Commute Duration Packer</h2>
              <p className="card-subtitle">
                Partly played episodes count only the time left. Unknown progress counts the full duration.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-podcast"
              disabled={commutePack.items.length === 0}
              data-testid="save-commute-btn"
              onClick={() => {
                const name = `Commute Queue (${commuteMinutes}m ${commuteMode})`;
                requestMutation(
                  {
                    title: `Save "${name}"`,
                    summary: `Create ${commutePack.totalMinutes}-minute playlist with ${commutePack.items.length} items.`,
                    targetName: name,
                    warnings: [],
                    actionType: 'save_commute',
                    diffs: commutePack.items.map((item) => ({
                      op: 'add',
                      label: item.title,
                      detail: `${item.subtitle} · ${formatDurationMs(item.remainingMs)} remaining`,
                      uri: item.uri,
                    })),
                  },
                  async (backend) => {
                    const pl = await backend.createPlaylist({
                      name,
                      description: `Packed to ${commutePack.totalMinutes} min in Soundcheck.`,
                    });
                    await backend.addPlaylistItems(pl.id, commutePack.items.map((i) => i.uri));
                  },
                );
              }}
            >
              <ListPlus size={15} />
              Save as playlist ({commutePack.totalMinutes}m)
            </button>
          </div>

          <div className="grid-2">
            <div className="field">
              <label className="field-label" htmlFor="commute-slider">
                <Clock size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
                Target duration: <span className="font-mono">{commuteMinutes} minutes</span>
              </label>
              <input
                id="commute-slider"
                type="range"
                min={15}
                max={120}
                step={5}
                value={commuteMinutes}
                onChange={(e) => setCommuteMinutes(Number(e.target.value))}
                className="range-input"
              />
            </div>

            <div className="field">
              <span className="field-label">Audio mix</span>
              <div className="tabs">
                {(['podcast', 'mixed', 'music'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`tab-btn ${commuteMode === m ? 'active' : ''}`}
                    onClick={() => setCommuteMode(m)}
                  >
                    {m === 'podcast' ? 'Podcasts only' : m === 'mixed' ? 'Mixed' : 'Music only'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="callout callout-ok">
            <Headphones size={18} />
            <p className="text-sm">
              Packed <strong className="font-mono">{commutePack.totalMinutes} min</strong> across{' '}
              <strong>{commutePack.items.length}</strong> items (
              <span className="font-mono">
                {commutePack.deltaMinutes >= 0 ? `+${commutePack.deltaMinutes}` : commutePack.deltaMinutes}m
              </span>{' '}
              from target).
            </p>
          </div>

          <div className="data-list">
            {commutePack.items.map((item, idx) => (
              <div key={item.uri} className="data-row">
                <div className="row min-w-0">
                  <span className="rank-num">{idx + 1}</span>
                  <span className={`badge ${item.type === 'episode' ? 'badge-podcast' : 'badge-music'}`}>
                    {item.type === 'episode' ? 'POD' : 'MUS'}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate" style={{ fontWeight: 600 }}>{item.title}</div>
                    <div className="text-xs muted">{item.subtitle}</div>
                  </div>
                </div>
                <span className="font-mono text-xs">{formatDurationMs(item.remainingMs)}</span>
              </div>
            ))}
            {commutePack.items.length === 0 && (
              <p className="text-sm muted">No unplayed episodes or tracks fit this duration right now.</p>
            )}
          </div>
        </section>
      )}

      {tab === 'shows' && (
        <section className="card stack-md">
          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="card-title">Followed Shows &amp; Dormancy Manager</h2>
              <p className="card-subtitle">Dormant shows have a known release at least 180 days old and no newer play in your history. Live progress has no listening date.</p>
            </div>
            {dormantShows.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() =>
                  requestMutation(
                    {
                      title: `Unfollow ${dormantShows.length} dormant shows`,
                      summary: 'Review shows whose latest known release is at least 180 days old.',
                      targetName: 'Followed Shows',
                      warnings: [],
                      actionType: 'unfollow_dormant_shows',
                      diffs: dormantShows.map((s) => ({
                        op: 'remove',
                        label: s.show.name,
                        detail: `Last release ${s.daysSinceRelease}d ago`,
                        uri: s.show.uri,
                      })),
                    },
                    async (backend) => {
                      await backend.unfollowShows(dormantShows.map((s) => s.show.uri));
                    },
                  )
                }
              >
                <UserMinus size={14} />
                Unfollow dormant ({dormantShows.length})
              </button>
            )}
          </div>

          <div className="data-list">
            {showAudits.map((row) => (
              <div key={row.show.id} className="data-row">
                <div className="row min-w-0 flex-1">
                  <SleeveArt seed={row.show.id} label={row.show.name} imageUrl={row.show.imageUrl} kind="podcast" size={42} />
                  <div className="min-w-0">
                    <button
                      type="button"
                      className="entity-link truncate"
                      onClick={() => openEntity({ type: 'show', id: row.show.id })}
                    >
                      {row.show.name}
                    </button>
                    <div className="text-xs muted">
                      {row.show.publisher} · {row.show.category} · {row.daysSinceRelease === null ? 'Release date unavailable' : `Last episode ${row.daysSinceRelease}d ago`}
                    </div>
                  </div>
                </div>
                <div className="row">
                  <span className={`badge ${row.isDormant ? 'badge-warn' : 'badge-ok'}`}>
                    {row.daysSinceRelease === null ? 'Unknown' : row.isDormant ? 'Dormant' : 'Active'}
                  </span>
                </div>
              </div>
            ))}
            {showAudits.length === 0 && (
              <p className="text-sm muted">No followed podcast shows in this library.</p>
            )}
          </div>
        </section>
      )}

      {tab === 'recommend' && (
        <section className="card stack-md">
          <div>
            <h2 className="card-title">Recommended next episodes</h2>
            <p className="card-subtitle">
              Suggested from your saved episodes using length, position, release date and available history.
            </p>
          </div>
          <div className="data-list">
            {fitPodcasts.map((rec) => {
              const artUrl = rec.item.imageUrl ?? showById.get(rec.item.showId)?.imageUrl;
              return (
                <div key={rec.item.id} className="data-row">
                  <div className="row min-w-0 flex-1">
                    <span className="badge badge-podcast">{rec.fitScore}% fit</span>
                    <SleeveArt seed={rec.item.showId} label={rec.item.showName} imageUrl={artUrl} kind="podcast" size={42} />
                    <div className="min-w-0">
                      <div className="truncate" style={{ fontWeight: 600 }}>{rec.item.name}</div>
                      <div className="text-xs muted">{rec.item.showName}</div>
                      <div className="row-wrap" style={{ marginTop: 4 }}>
                        {rec.reasons.map((r, i) => (
                          <span key={i} className="badge">{r}</span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <SpotifyLink uri={rec.item.uri} title={`${rec.item.name} by ${rec.item.showName}`} />
                </div>
              );
            })}
            {fitPodcasts.length === 0 && (
              <p className="text-sm muted">All saved episodes are finished — nothing waiting in Up Next.</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
