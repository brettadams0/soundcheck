import { SpotifyLink } from '../components/SpotifyLink';
import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ListPlus,
  Search,
  Trash2,
} from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import type { ContentFilter, DateRangeKey } from '../types/domain';
import { SleeveArt } from '../components/SleeveArt';
import { PolarClock } from '../components/charts/PolarClock';
import { ActivityHeatmap } from '../components/charts/ActivityHeatmap';
import { GenreStreamgraph } from '../components/charts/GenreStreamgraph';
import { SonicRadar } from '../components/charts/SonicRadar';
import { IcebergChart } from '../components/charts/IcebergChart';
import { EraTimeline } from '../components/charts/EraTimeline';
import { PodcastCharts } from '../components/charts/PodcastCharts';
import { VirtualList } from '../components/VirtualList';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { HealthRing } from '../components/HealthRing';
import { EraCompareCard } from '../components/EraCompareCard';
import { formatDurationMs, formatMinutesHuman, formatNumber, formatShortDate } from '../utils/format';
import { onKeyboardActivate } from '../utils/keyboard';

type RankingTab = 'tracks' | 'artists' | 'albums' | 'genres' | 'shows' | 'episodes';

export const AnalyticsPage: React.FC = () => {
  const { uxMode,
    analytics,
    streams,
    library,
    dataMode,
    hasExportVault,
    liveAnalyticsScope,
    setLiveAnalyticsScope,
    liveAnalyticsData,
    dateRange,
    setDateRange,
    contentFilter,
    setContentFilter,
    openEntity,
    requestMutation,
    refreshLiveSync,
    isSyncingLive,
  } = useSoundcheck();

  const [rankingTab, setRankingTab] = useState<RankingTab>('tracks');
  const [showRecent, setShowRecent] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [sortMetric, setSortMetric] = useState<'minutes' | 'streams'>('minutes');
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyType, setHistoryType] = useState<'all' | 'music' | 'podcast'>('all');

  const isLiveApiOnly = dataMode === 'live' && liveAnalyticsScope === 'live_api';
  const liveTracks = isLiveApiOnly && rankingTab === 'tracks' && contentFilter !== 'podcast';
  const recentView = liveTracks && showRecent;
  const recentCount = analytics.recentTracks.reduce((sum, row) => sum + row.streams, 0);
  const missingSample = isLiveApiOnly && !analytics.totalStreams;
  const showMusicCharts = !isLiveApiOnly || analytics.musicMinutes > 0;
  const livePodcastPlayCount = analytics.podcastAnalytics.completionFunnel[0]?.count ?? 0;
  const livePodcastNote = isLiveApiOnly
    ? livePodcastPlayCount > 0
      ? 'Podcast time comes from saved progress. Spotify does not provide listening dates or repeat plays for episodes.'
      : liveAnalyticsData?.resumePointsAvailable === false
        ? 'Spotify’s live API returned no episode progress. Check your saved episodes in Podcasts.'
        : 'Spotify’s live API provides recent music plays only. See Podcasts for your saved episodes and followed shows.'
    : undefined;

  const activeRankings = useMemo(() => {
    if (recentView) return analytics.recentTracks;
    const raw =
      rankingTab === 'tracks'
        ? analytics.topTracks
        : rankingTab === 'artists'
          ? analytics.topArtists
          : rankingTab === 'albums'
            ? analytics.topAlbums
            : rankingTab === 'genres'
              ? analytics.topGenres
              : rankingTab === 'shows'
                ? analytics.topShows
                : analytics.topEpisodes;
    if (isLiveApiOnly && (rankingTab === 'tracks' || rankingTab === 'artists')) {
      return raw;
    }
    return [...raw].sort((a, b) =>
      sortMetric === 'minutes' ? b.minutes - a.minutes : b.streams - a.streams,
    );
  }, [analytics, isLiveApiOnly, rankingTab, sortMetric, recentView]);

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return streams.filter((ev) => {
      if (historyType !== 'all' && ev.contentType !== historyType) return false;
      if (!q) return true;
      const hay = `${ev.trackName ?? ''} ${ev.artistName ?? ''} ${ev.episodeName ?? ''} ${ev.showName ?? ''} ${ev.platform}`.toLowerCase();
      return hay.includes(q);
    });
  }, [streams, historyQuery, historyType]);

  const rangeOptions: { key: DateRangeKey; label: string }[] = isLiveApiOnly
    ? [
        { key: '30d', label: '4 weeks' },
        { key: '6m', label: '6 months' },
        { key: 'all', label: 'About a year' },
      ]
    : [
        { key: '30d', label: '30d' },
        { key: '6m', label: '6m' },
        { key: '1y', label: '1y' },
        { key: 'all', label: 'All time' },
      ];

  const savableRankingUris = useMemo(
    () => activeRankings.filter(r => dataMode === 'live' ? /^spotify:(track|episode):[a-zA-Z0-9]{22}$/.test(r.uri) : /^spotify:(track|episode):/.test(r.uri)),
    [activeRankings, dataMode],
  );

  const handleSaveTopAsPlaylist = () => {
    const uriItems = savableRankingUris;
    if (uriItems.length === 0) return;
    const period = recentView ? 'Recent plays' : isLiveApiOnly && rankingTab === 'episodes' ? 'Episode progress'
      : rangeOptions.find(option => option.key === dateRange)?.label ?? dateRange;
    const plName = `Top ${rankingTab === 'episodes' ? 'Episodes' : 'Tracks'} (${period})`;
    requestMutation(
      {
        title: `Save "${plName}"`,
        summary: `Create a new playlist containing your top ${Math.min(20, uriItems.length)} ${rankingTab}.`,
        targetName: plName,
        warnings: [],
        actionType: 'save_top_playlist',
        diffs: uriItems.slice(0, 20).map((r) => ({
          op: 'add',
          label: `${r.name} — ${r.subtitle}`,
          detail: isLiveApiOnly
            ? recentView ? `${r.streams} recent ${r.streams === 1 ? 'play' : 'plays'}`
              : rankingTab === 'episodes' ? `Approx. ${r.minutes} min of progress` : 'Spotify ranking'
            : `${Math.round(r.minutes)} min · ${r.streams} plays`,
          uri: r.uri,
        })),
      },
      async (backend) => {
        const pl = await backend.createPlaylist({
          name: plName,
          description: `Generated from Soundcheck Analytics (${period}).`,
        });
        await backend.addPlaylistItems(
          pl.id,
          uriItems.slice(0, 20).map((r) => r.uri),
        );
      },
    );
  };

  const handleUnlikeMostSkipped = () => {
    const targets = analytics.mostSkippedYetLiked;
    if (targets.length === 0) return;
    requestMutation(
      {
        title: 'Remove most skipped liked tracks',
        summary: `Unlike ${targets.length} tracks that you skip more than 35% of the time.`,
        targetName: 'Liked Songs',
        warnings: [],
        actionType: 'remove_skipped_likes',
        diffs: targets.map((t) => ({
          op: 'remove',
          label: `${t.track.name} — ${t.track.artistNames[0]}`,
          detail: `Skipped ${t.skips}/${t.plays} times (${Math.round(t.skipRate * 100)}%)`,
          uri: t.track.uri,
        })),
      },
      async (backend) => {
        await backend.removeTracks(targets.map((t) => t.track.uri));
      },
    );
  };

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div>
          <h1 className="page-title">Listening Analytics</h1>
          {uxMode === 'guided' ? (
            <p className="page-subtitle" data-testid="guided-hint">{isLiveApiOnly ? 'Choose a period for your top tracks and artists. Open a row to see recent activity.' : 'Choose a time range, then open a track, artist or show to see your listening history.'}</p>
          ) : (
            <div className="power-tools" data-testid="power-tools">
              <strong>Power</strong>
              <button type="button" className="btn btn-sm" onClick={() => { document.getElementById('history-explorer-heading')?.scrollIntoView() }}>{'Search plays'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { document.getElementById('playlist-health-heading')?.scrollIntoView() }}>{'Playlist scores'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { setDateRange('all'); setContentFilter('all') }}>{'Reset filters'}</button>
            </div>
          )}
        </div>

        <div className="page-actions">
          <div className="tabs" role="group" aria-label="Date range">
            {rangeOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                className={`tab-btn ${dateRange === opt.key || (isLiveApiOnly && opt.key === 'all' && dateRange === '1y') ? 'active' : ''}`}
                onClick={() => { setDateRange(opt.key); setShowRecent(false); setExpanded(false); }}
                data-testid={`range-${opt.key}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="tabs" role="group" aria-label="Content type filter">
            {(['all', 'music', 'podcast'] as ContentFilter[]).map((f) => (
              <button
                key={f}
                type="button"
                className={`tab-btn ${contentFilter === f ? 'active' : ''}`}
                onClick={() => { setContentFilter(f); setExpanded(false); }}
                data-testid={`filter-${f}`}
              >
                {f === 'all' ? 'All' : f === 'music' ? 'Music' : 'Podcasts'}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Live API vs Hybrid Archive Scope Notice */}
      {dataMode === 'live' && (
        <div className="callout row-between row-wrap" data-testid="live-scope-banner">
          <div className="stack-sm" style={{ gap: 2 }}>
            <strong className="text-sm">
              {liveAnalyticsScope === 'hybrid_export'
                ? 'Hybrid mode: live Spotify library + full export archive'
                : 'Spotify rankings and recent activity'}
            </strong>
            <span className="text-xs muted">
              {liveAnalyticsScope === 'hybrid_export'
                ? 'Using your local Extended Streaming History for exact multi-year music & podcast plays, skip rates, and calendar heatmaps.'
                : 'The period changes Spotify’s track and artist rankings only. Totals estimate time from up to 50 recent track lengths and undated episode progress. Charts use recent tracks in UTC.'}
            </span>
          </div>
          {hasExportVault && (
              <div className="tabs">
                <button
                  type="button"
                  className={`tab-btn ${liveAnalyticsScope === 'live_api' ? 'active' : ''}`}
                  onClick={() => void setLiveAnalyticsScope('live_api')}
                >
                  Live API
                </button>
                <button
                  type="button"
                  className={`tab-btn ${liveAnalyticsScope === 'hybrid_export' ? 'active' : ''}`}
                  onClick={() => void setLiveAnalyticsScope('hybrid_export')}
                >
                  Hybrid Archive
                </button>
              </div>
          )}
        </div>
      )}

      {/* KPI Strip */}
      {missingSample ? (
        <p className="callout text-sm">Recent listening is unavailable for this selection. Spotify rankings can still appear without recent plays.</p>
      ) : <section className="grid-4" aria-label="Key listening metrics">
        <div className="kpi-tile">
          <span className="section-label">{isLiveApiOnly ? 'Estimated time' : 'Total listening'}</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.totalMinutes} format={(n) => formatMinutesHuman(Math.round(n))} />
          </span>
          <span className="kpi-meta">{formatNumber(analytics.totalStreams)} {isLiveApiOnly ? 'recent tracks and progress entries' : 'plays'}</span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Music / Podcasts</span>
          <span className="kpi-value">
            {isLiveApiOnly && analytics.podcastMinutes === 0 ? (
              'Music only'
            ) : (
              <>
                <AnimatedNumber value={analytics.musicSharePct} format={(n) => `${Math.round(n)}%`} /> /{' '}
                <AnimatedNumber value={analytics.podcastSharePct} format={(n) => `${Math.round(n)}%`} />
              </>
            )}
          </span>
          <div className="split-bar">
            <div className="split-bar-music" style={{ width: `${analytics.musicSharePct}%` }} />
            <div className="split-bar-podcast" style={{ width: `${analytics.podcastSharePct}%` }} />
          </div>
          <span className="kpi-meta">
            {isLiveApiOnly && analytics.podcastMinutes === 0
              ? `${formatMinutesHuman(analytics.musicMinutes)} music · Live API has no podcast play history`
              : isLiveApiOnly
                ? `${formatMinutesHuman(analytics.musicMinutes)} music · ${formatMinutesHuman(analytics.podcastMinutes)} podcasts (resume progress)`
                : `${formatMinutesHuman(analytics.musicMinutes)} music · ${formatMinutesHuman(analytics.podcastMinutes)} podcasts`}
          </span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Breadth</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.uniqueArtists} format={(n) => `${Math.round(n)} artists`} />
          </span>
          <span className="kpi-meta">
            {analytics.uniqueTracks} tracks ·{' '}
            {isLiveApiOnly && analytics.uniqueShows === 0 && library.followedShows.length > 0
              ? `${library.followedShows.length} followed shows`
              : `${analytics.uniqueShows} shows`}
          </span>
        </div>
        <div className="kpi-tile">
          {isLiveApiOnly ? (
            <>
              <span className="section-label">Recent music</span>
              <span className="kpi-value">{contentFilter === 'podcast' ? 'Filtered out' :
                recentCount ? `${recentCount} ${recentCount === 1 ? 'play' : 'plays'}` : 'Unavailable'}</span>
              <span className="kpi-meta">Spotify returns up to 50 recent plays per request. Skips are unavailable.</span>
            </>
          ) : <>
          <span className="section-label">Streaks &amp; skips</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.streaks.longestDays} format={(n) => `${Math.round(n)}d max`} />
          </span>
          <span className="kpi-meta">
            {analytics.completionRatePct}% not skipped · {analytics.skipRatePct}% skipped
          </span>
          </>}
        </div>
      </section>}

      {/* Top Charts */}
      <section className="card stack-md" aria-labelledby="rankings-heading">
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 id="rankings-heading" className="card-title">
              Top Charts
            </h2>
            <p className="card-subtitle">
              {recentView
                ? 'Counts cover the recent music returned by Spotify, regardless of the ranking period.'
                : isLiveApiOnly && (rankingTab === 'tracks' || rankingTab === 'artists')
                ? 'Spotify ranks your favourites without period play counts. “Rank only” means there’s no match in your recent plays.'
                : 'Click any row to inspect personal listening history and playlist appearances.'}
            </p>
          </div>

          <div className="row-wrap">
            <div className="tabs" role="tablist" aria-label="Ranking entity tabs">
              {(['tracks', 'artists', 'albums', 'genres', 'shows', 'episodes'] as RankingTab[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={rankingTab === tab}
                  className={`tab-btn ${rankingTab === tab ? 'active' : ''}`}
                  onClick={() => { setRankingTab(tab); setExpanded(false); }}
                  data-testid={`rank-tab-${tab}`}
                >
                  {tab.charAt(0).toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>

            {!(isLiveApiOnly && (rankingTab === 'tracks' || rankingTab === 'artists')) && (
              <div className="tabs" role="group" aria-label="Ranking metric">
                <button
                  type="button"
                  className={`tab-btn ${sortMetric === 'minutes' ? 'active' : ''}`}
                  onClick={() => setSortMetric('minutes')}
                >
                  Minutes
                </button>
                <button
                  type="button"
                  className={`tab-btn ${sortMetric === 'streams' ? 'active' : ''}`}
                  onClick={() => setSortMetric('streams')}
                >
                  Plays
                </button>
              </div>
            )}

            {(rankingTab === 'tracks' || rankingTab === 'episodes') && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleSaveTopAsPlaylist}
                disabled={savableRankingUris.length === 0}
                data-testid="save-top-playlist-btn"
              >
                <ListPlus size={14} />
                Save as playlist
              </button>
            )}
          </div>
        </div>

        {liveTracks && <div className="row-between row-wrap">
          <div className="tabs" role="group" aria-label="Track statistics">
            <button type="button" className={recentView ? 'tab-btn' : 'tab-btn active'} aria-pressed={!recentView}
              onClick={() => { setShowRecent(false); setExpanded(false); }}>Spotify rank</button>
            <button type="button" className={recentView ? 'tab-btn active' : 'tab-btn'} aria-pressed={recentView}
              onClick={() => { setShowRecent(true); setExpanded(false); }}>Recent plays</button>
          </div>
          {recentCount > 0 && <span className="text-sm muted">
            {recentCount} recent {recentCount === 1 ? 'play' : 'plays'} across {analytics.recentTracks.length} {analytics.recentTracks.length === 1 ? 'song' : 'songs'}
          </span>}
          {liveAnalyticsData?.recentReadFailed && <div className="row-wrap">
            <span className="text-sm muted">Spotify couldn’t load recent plays.</span>
            <button className="btn btn-sm" disabled={isSyncingLive} onClick={() => void refreshLiveSync()}>
              {isSyncingLive ? 'Syncing…' : 'Retry Spotify sync'}
            </button>
          </div>}
        </div>}
        <div className={liveTracks ? 'data-list live-song-list' : 'data-list'}>
          {activeRankings.slice(0, liveTracks && expanded ? undefined : 12).map((item, idx) => (
            <div
              key={`${rankingTab}_${item.uri}_${idx}`}
              className="data-row interactive rank-row"
              onClick={() => openEntity({ type: item.entityType, id: item.id })}
            >
              <div className="row min-w-0 flex-1 rank-row-main">
                <span className="rank-num">{idx + 1}</span>
                <span className="rank-delta-col">
                  {isLiveApiOnly ? null : item.rankDelta === null ? (
                    <span className="badge badge-brass">NEW</span>
                  ) : item.rankDelta > 0 ? (
                    <span className="delta-up"><ArrowUp size={11} />{item.rankDelta}</span>
                  ) : item.rankDelta < 0 ? (
                    <span className="delta-down"><ArrowDown size={11} />{Math.abs(item.rankDelta)}</span>
                  ) : (
                    <span className="delta-flat">—</span>
                  )}
                </span>
                <SleeveArt
                  seed={item.seed}
                  label={item.name}
                  imageUrl={item.imageUrl}
                  kind={item.kind}
                  size={40}
                />
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    className="entity-link truncate"
                    style={{ maxWidth: '100%' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      openEntity({ type: item.entityType, id: item.id });
                    }}
                  >
                    {item.name}
                  </button>
                  <div className="truncate text-xs muted">{item.subtitle}</div>
                </div>
              </div>

              <div className="row rank-row-meta">
                {(rankingTab === 'tracks' || rankingTab === 'episodes') && (
                  <SpotifyLink uri={item.uri} title={`${item.name} by ${item.subtitle}`} />
                )}
                {isLiveApiOnly && (rankingTab === 'tracks' || rankingTab === 'artists') ? (
                  <span className="text-xs muted">{recentView ? `${item.streams} ${item.streams === 1 ? 'play' : 'plays'}`
                    : item.streams ? `${item.streams} recent` : 'Rank only'}</span>
                ) : <div className="rank-stat-col">
                  <div className="font-mono text-sm" style={{ fontWeight: 600 }}>
                    {sortMetric === 'minutes' ? formatMinutesHuman(item.minutes) : `${item.streams}×`}
                  </div>
                  <div className="font-mono text-xs muted">
                    {sortMetric === 'minutes' ? isLiveApiOnly ? (item.kind === 'podcast' ? 'progress' : 'recent') : `${item.streams} plays` : formatMinutesHuman(item.minutes)}
                  </div>
                </div>}
              </div>
            </div>
          ))}
          {activeRankings.length === 0 && (
            <p className="text-sm muted" style={{ padding: '12px 4px' }} data-testid="rankings-empty-state">
              {recentView ? 'No recent music plays are available. Choose Spotify rank to see your favourites.'
                : isLiveApiOnly && (rankingTab === 'tracks' || rankingTab === 'artists') && contentFilter !== 'podcast'
                ? 'Spotify returned no rankings for this period.'
                : isLiveApiOnly && (rankingTab === 'shows' || rankingTab === 'episodes') && contentFilter !== 'music' ? (
                livePodcastNote
              ) : (
                <>
                  No {rankingTab} matched the current date range and content filter ({contentFilter}).
                  {contentFilter !== 'all' ? ' Switch the content filter to All to view everything.' : ''}
                </>
              )}
            </p>
          )}
        </div>
        {liveTracks && activeRankings.length > 12 && (
          <button type="button" className="range-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show fewer songs' : `Show all ${activeRankings.length} songs`}
          </button>
        )}
      </section>

      {/* 24h Polar Clock + Streaks/Binge/Devices */}
      {showMusicCharts && <section className="grid-2">
        <div className="card stack-md">
          <div>
            <h2 className="card-title">24-hour listening clock · UTC</h2>
            <p className="card-subtitle">{analytics.chronotype.summary}</p>
          </div>
          <PolarClock
            data={analytics.polarClock}
            peakHour={analytics.chronotype.peakHour}
            label={analytics.chronotype.label}
          />
        </div>

        <div className="card stack-md">
          <div>
            <h2 className="card-title">{isLiveApiOnly ? 'Recent music highlights' : 'Streaks, peak day & devices'}</h2>
            <p className="card-subtitle">{isLiveApiOnly ? 'Based on the most recent tracks Spotify returned.' : 'When and where your listening happens'}</p>
          </div>

          <div className="grid-2" style={{ gap: 10 }}>
            <div className="callout" style={{ flexDirection: 'column', gap: 4 }}>
              <span className="section-label">Biggest day</span>
              <strong className="font-mono">{formatMinutesHuman(analytics.streaks.bingeDay.minutes)}</strong>
              <span className="text-xs muted">
                {analytics.streaks.bingeDay.date} · {analytics.streaks.bingeDay.streams} plays
              </span>
            </div>
            <div className="callout" style={{ flexDirection: 'column', gap: 4 }}>
              <span className="section-label">First track of the day</span>
              <strong className="truncate" style={{ maxWidth: '100%' }}>
                {analytics.streaks.introTrack?.name ?? '—'}
              </strong>
              <span className="text-xs muted">
                {analytics.streaks.introTrack
                  ? `${analytics.streaks.introTrack.artist} · ${analytics.streaks.introTrack.count} mornings`
                  : 'No track matched'}
              </span>
            </div>
          </div>

          {!isLiveApiOnly && <div className="stack-sm" data-testid="analytics-devices-list">
            <div className="section-label">Devices</div>
            {analytics.devices.map((dev) => (
              <div key={dev.platform} className="row" style={{ gap: 10 }}>
                <span className="font-mono text-xs" style={{ width: 64, flexShrink: 0 }}>{dev.platform}</span>
                <div className="progress-track flex-1">
                  <div className="progress-fill" style={{ width: `${dev.sharePct}%` }} />
                </div>
                <span
                  className="font-mono text-xs muted"
                  style={{ minWidth: 112, textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0 }}
                >
                  {dev.sharePct}% ({formatMinutesHuman(dev.minutes)})
                </span>
              </div>
            ))}
          </div>}
        </div>
      </section>}

      {/* 52-Week Activity Calendar */}
      {showMusicCharts && <section className="card stack-md">
        <div>
          <h2 className="card-title">52-week listening calendar</h2>
          <p className="card-subtitle">{isLiveApiOnly ? 'Recent tracks only. Blank days can be outside the sample.' : 'Daily minutes logged over the last year'}</p>
        </div>
        <ActivityHeatmap cells={analytics.heatmap} />
      </section>}

      {/* Most Skipped Yet Liked + Forgotten Obsessions */}
      {!isLiveApiOnly && <section className="grid-2">
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <h2 className="card-title">Most skipped in Liked Songs</h2>
              <p className="card-subtitle">Tracks you liked, yet skip more than 35% of the time.</p>
            </div>
            {analytics.mostSkippedYetLiked.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={handleUnlikeMostSkipped}
                data-testid="clean-most-skipped-btn"
              >
                <Trash2 size={13} />
                Unlike ({analytics.mostSkippedYetLiked.length})
              </button>
            )}
          </div>
          <div className="data-list">
            {analytics.mostSkippedYetLiked.slice(0, 6).map((row) => (
              <div
                key={row.track.id}
                className="data-row interactive"
                role="button"
                tabIndex={0}
                onClick={() => openEntity({ type: 'track', id: row.track.id })}
                onKeyDown={onKeyboardActivate(() => openEntity({ type: 'track', id: row.track.id }))}
              >
                <div className="row min-w-0">
                  <SleeveArt seed={row.track.id} label={row.track.name} imageUrl={row.track.imageUrl} size={34} />
                  <div className="min-w-0">
                    <div className="truncate" style={{ fontWeight: 600 }}>{row.track.name}</div>
                    <div className="text-xs muted">
                      {row.track.artistNames.join(', ')} · avg {row.avgSecPlayed}s before skip
                    </div>
                  </div>
                </div>
                <span className="badge badge-danger">
                  {Math.round(row.skipRate * 100)}% ({row.skips}/{row.plays})
                </span>
              </div>
            ))}
            {analytics.mostSkippedYetLiked.length === 0 && (
              <p className="text-sm muted">
                No chronic skips found in Liked Songs.
              </p>
            )}
          </div>
        </div>

        <div className="card stack-md">
          <div>
            <h2 className="card-title">Forgotten obsessions</h2>
            <p className="card-subtitle">Artists you played heavily in earlier years that dropped off recently.</p>
          </div>
          <div className="data-list">
            {analytics.discovery.forgottenObsessions.map((fo) => (
              <div
                key={fo.artistName}
                className="data-row interactive"
                role="button"
                tabIndex={0}
                onClick={() => openEntity({ type: 'artist', id: fo.artistId })}
                onKeyDown={onKeyboardActivate(() => openEntity({ type: 'artist', id: fo.artistId }))}
              >
                <div className="min-w-0">
                  <div className="truncate" style={{ fontWeight: 600 }}>{fo.artistName}</div>
                  <div className="text-xs muted">Top cut: {fo.signatureTrack}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className="badge badge-brass">{fo.peakYear}: {formatMinutesHuman(fo.peakMinutes)}</span>
                  <div className="text-xs muted font-mono" style={{ marginTop: 2 }}>
                    Now: {formatMinutesHuman(fo.recentMinutes)}
                  </div>
                </div>
              </div>
            ))}
            {analytics.discovery.forgottenObsessions.length === 0 && (
              <p className="text-sm muted">No multi-year drop-offs detected in this window.</p>
            )}
          </div>
        </div>
      </section>}

      {/* Genre Streamgraph + Decade Timeline */}
      {showMusicCharts && <section className="grid-2">
        <div className="card stack-md">
          <div>
            <h2 className="card-title">Genre evolution</h2>
            <p className="card-subtitle">Quarterly time for up to five genres. Tags are inferred from metadata where possible.</p>
          </div>
          <GenreStreamgraph
            genres={analytics.discovery.topGenresList}
            series={analytics.discovery.genreEvolution}
          />
        </div>

        <div className="card stack-md">
          <div>
            <h2 className="card-title">Decades &amp; listening age</h2>
            <p className="card-subtitle">Listening age estimates how old a fan who discovered these songs at 19 would be today.</p>
          </div>
          <EraTimeline decades={analytics.eraTimeline} listeningAge={analytics.listeningAge} />
        </div>
      </section>}

      {/* 6-Axis Sonic Profile + Obscurity Iceberg */}
      {showMusicCharts && <section className="grid-2">
        <div className="card stack-md">
          <div>
            <h2 className="card-title">6-axis sonic profile</h2>
            <p className="card-subtitle">
              Estimates from tags, release era, length and time of day. Missing traits use a neutral baseline.
            </p>
          </div>
          {analytics.musicMinutes ? <SonicRadar vector={analytics.sonicRadar} /> : <p>No music in this selection.</p>}
        </div>

        <div className="card stack-md">
          <div>
            <h2 className="card-title">Your artist iceberg</h2>
            <p className="card-subtitle">From your highest-ranked artists to the rest of your top 25.</p>
          </div>
          <IcebergChart
            tiers={analytics.iceberg}
            obscurityIndex={analytics.obscurityIndex}
            onSelectArtist={(id) => openEntity({ type: 'artist', id })}
          />
        </div>
      </section>}

      {/* Compare Two Years + On This Day Time Capsule */}
      {!isLiveApiOnly && <EraCompareCard streams={streams} />}

      {/* Podcast Analytics */}
      <section className="stack-md" aria-labelledby="podcast-analytics-heading">
        <div>
          <h2 id="podcast-analytics-heading" className="card-title">
            Podcast completion &amp; backlog pace
          </h2>
          <p className="card-subtitle">
            Follow-through funnel, sweet-spot episode length, and time to clear saved episodes.
          </p>
        </div>
        <PodcastCharts podcast={analytics.podcastAnalytics} liveApiNote={livePodcastNote} />
      </section>

      {/* Playlist Health */}
      <section className="card stack-md" aria-labelledby="playlist-health-heading">
        <div>
          <h2 id="playlist-health-heading" className="card-title">
            Playlist health scores
          </h2>
          <p className="card-subtitle">
            Scored 0–100 for loaded playlists. Checks repeats, unavailable tracks and artist variety. Inactivity counts only with a year of music history.
          </p>
        </div>
        <div className="grid-3">
          {!analytics.playlistHealth.length && <p className="muted">Load a playlist in Workbench or import a playlist file to see scores.</p>}
          {analytics.playlistHealth.map((pl) => (
            <div
              key={pl.playlistId}
              className="card card-compact stack-sm"
              style={{ cursor: 'pointer' }}
              role="button"
              tabIndex={0}
              onClick={() => openEntity({ type: 'playlist', id: pl.playlistId })}
              onKeyDown={onKeyboardActivate(() => openEntity({ type: 'playlist', id: pl.playlistId }))}
            >
              <div className="row-between">
                <div className="min-w-0">
                  <div className="truncate" style={{ fontWeight: 600 }}>{pl.name}</div>
                  <div className="text-xs muted">
                    {pl.itemCount} items · {formatMinutesHuman(pl.durationMin)} · {pl.artistDiversityPct}% variety
                  </div>
                </div>
                <HealthRing score={pl.score} />
              </div>
              <div className="row-wrap">
                {pl.duplicateCount > 0 && <span className="badge badge-warn">{pl.duplicateCount} dupes</span>}
                {pl.unavailableCount > 0 && <span className="badge badge-danger">{pl.unavailableCount} unavailable</span>}
                {pl.podcastCount > 0 && <span className="badge badge-podcast">{pl.podcastCount} podcasts</span>}
                {pl.localCount > 0 && <span className="badge">{pl.localCount} local</span>}
                {pl.readOnly && <span className="badge">Read-only</span>}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Listening History Explorer */}
      <section className="card stack-md" aria-labelledby="history-explorer-heading">
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 id="history-explorer-heading" className="card-title">
              {isLiveApiOnly ? 'Recent tracks and episode progress' : 'Listening history'} ({formatNumber(filteredHistory.length)} events)
            </h2>
          </div>
          <div className="row-wrap">
            <div className="row" style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, color: 'var(--ink-muted)' }} />
              <input
                type="search"
                className="input input-inline"
                style={{ paddingLeft: 30 }}
                placeholder="Search track, artist, show…"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                aria-label="Search listening history"
              />
            </div>
            <div className="tabs">
              {(['all', 'music', 'podcast'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`tab-btn ${historyType === t ? 'active' : ''}`}
                  onClick={() => setHistoryType(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>

        <VirtualList
          items={filteredHistory}
          rowHeight={52}
          height={340}
          emptyMessage={
            historyQuery.trim()
              ? `No listening events matched "${historyQuery.trim()}".`
              : 'No listening events in this filter.'
          }
          getKey={(ev) => ev.id}
          renderRow={(ev) => (
            <div className="data-row history-log-row" style={{ height: 52 }}>
              <div className="row min-w-0 flex-1">
                <span className={`badge ${ev.contentType === 'podcast' ? 'badge-podcast' : 'badge-music'}`}>
                  {ev.contentType === 'podcast' ? 'POD' : 'MUS'}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm" style={{ fontWeight: 600 }}>
                    {ev.contentType === 'podcast' ? ev.episodeName : ev.trackName}
                  </div>
                  <div className="truncate text-xs muted">
                    {ev.contentType === 'podcast' ? ev.showName : ev.artistName}
                    {ev.platform && ev.platform !== 'Other' ? ` · ${ev.platform}` : ''}
                  </div>
                </div>
              </div>
              <div className="row history-log-meta">
                {!isLiveApiOnly && ev.skipped && <span className="badge badge-danger history-skip-badge">Skipped</span>}
                <span className="font-mono text-xs muted">{formatDurationMs(ev.msPlayed)}</span>
                <span className="font-mono text-xs muted">{isLiveApiOnly && ev.contentType === 'podcast' ? 'Progress' : formatShortDate(ev.ts)}</span>
              </div>
            </div>
          )}
        />
      </section>
    </div>
  );
};
