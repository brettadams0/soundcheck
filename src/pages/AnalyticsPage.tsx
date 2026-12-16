import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ListPlus,
  Play,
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

type RankingTab = 'tracks' | 'artists' | 'albums' | 'genres' | 'shows' | 'episodes';

export const AnalyticsPage: React.FC = () => {
  const {
    analytics,
    streams,
    dateRange,
    setDateRange,
    contentFilter,
    setContentFilter,
    openEntity,
    startAudition,
    requestMutation,
  } = useSoundcheck();

  const [rankingTab, setRankingTab] = useState<RankingTab>('tracks');
  const [sortMetric, setSortMetric] = useState<'minutes' | 'streams'>('minutes');
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyType, setHistoryType] = useState<'all' | 'music' | 'podcast'>('all');

  const activeRankings = useMemo(() => {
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
    return [...raw].sort((a, b) =>
      sortMetric === 'minutes' ? b.minutes - a.minutes : b.streams - a.streams,
    );
  }, [analytics, rankingTab, sortMetric]);

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return streams.filter((ev) => {
      if (historyType !== 'all' && ev.contentType !== historyType) return false;
      if (!q) return true;
      const hay = `${ev.trackName ?? ''} ${ev.artistName ?? ''} ${ev.episodeName ?? ''} ${ev.showName ?? ''} ${ev.platform}`.toLowerCase();
      return hay.includes(q);
    });
  }, [streams, historyQuery, historyType]);

  const handleSaveTopAsPlaylist = () => {
    const uriItems = activeRankings.filter((r) => r.uri.startsWith('spotify:track:') || r.uri.startsWith('spotify:episode:'));
    if (uriItems.length === 0) return;
    const plName = `Top ${rankingTab === 'episodes' ? 'Episodes' : 'Tracks'} (${dateRange.toUpperCase()} · ${sortMetric})`;
    requestMutation(
      {
        title: `Save "${plName}"`,
        summary: `Create a new playlist containing your top ${uriItems.length} ${rankingTab} ranked by ${sortMetric}.`,
        targetName: plName,
        warnings: [],
        actionType: 'save_top_playlist',
        diffs: uriItems.slice(0, 20).map((r) => ({
          op: 'add',
          label: `${r.name} — ${r.subtitle}`,
          detail: `${Math.round(r.minutes)} min · ${r.streams} plays`,
          uri: r.uri,
        })),
      },
      async (backend) => {
        const pl = await backend.createPlaylist({
          name: plName,
          description: `Generated from Soundcheck Analytics (${dateRange}, ranked by ${sortMetric}).`,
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
        title: 'Remove Most Skipped Yet Liked Tracks',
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
          <div className="page-kicker">Listening Forensics · Music &amp; Podcast Analytics</div>
          <h1 className="page-title">Listening Analytics Studio</h1>
          <p className="page-subtitle">
            Rankings with period-over-period deltas, 24-hour polar clock, 52-week calendar heatmap, skip forensics, resilient 6-axis sonic radar, obscurity iceberg, and podcast burn-down.
          </p>
        </div>

        <div className="page-actions">
          <div className="tabs" role="group" aria-label="Date range">
            {(['30d', '6m', '1y', 'all'] as DateRangeKey[]).map((r) => (
              <button
                key={r}
                type="button"
                className={`tab-btn ${dateRange === r ? 'active' : ''}`}
                onClick={() => setDateRange(r)}
                data-testid={`range-${r}`}
              >
                {r === 'all' ? 'All Time' : r.toUpperCase()}
              </button>
            ))}
          </div>

          <div className="tabs" role="group" aria-label="Content type filter">
            {(['all', 'music', 'podcast'] as ContentFilter[]).map((f) => (
              <button
                key={f}
                type="button"
                className={`tab-btn ${contentFilter === f ? 'active' : ''}`}
                onClick={() => setContentFilter(f)}
                data-testid={`filter-${f}`}
              >
                {f === 'all' ? 'All Audio' : f === 'music' ? 'Music' : 'Podcasts'}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* KPI Strip + Music/Podcast Split */}
      <section className="grid-4" aria-label="Key listening metrics">
        <div className="kpi-tile">
          <span className="section-label">Total Listening</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.totalMinutes} format={(n) => formatMinutesHuman(Math.round(n))} />
          </span>
          <span className="kpi-meta">{formatNumber(analytics.totalStreams)} total streams</span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Music vs Podcasts</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.musicSharePct} format={(n) => `${Math.round(n)}%`} /> /{' '}
            <AnimatedNumber value={analytics.podcastSharePct} format={(n) => `${Math.round(n)}%`} />
          </span>
          <div className="split-bar">
            <div className="split-bar-music" style={{ width: `${analytics.musicSharePct}%` }} />
            <div className="split-bar-podcast" style={{ width: `${analytics.podcastSharePct}%` }} />
          </div>
          <span className="kpi-meta">
            {formatMinutesHuman(analytics.musicMinutes)} music · {formatMinutesHuman(analytics.podcastMinutes)} podcasts
          </span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Breadth &amp; Discovery</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.uniqueArtists} format={(n) => `${Math.round(n)} artists`} />
          </span>
          <span className="kpi-meta">
            {analytics.uniqueTracks} tracks · {analytics.uniqueShows} shows · {analytics.discovery.discoveryRatePct}% discovery
          </span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Streaks &amp; Discipline</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.streaks.longestDays} format={(n) => `${Math.round(n)}d max`} />
          </span>
          <span className="kpi-meta">
            Current {analytics.streaks.currentDays}d · {analytics.completionRatePct}% completion · {analytics.skipRatePct}% skip
          </span>
        </div>
      </section>

      {/* Top Rankings Studio */}
      <section className="card stack-md" aria-labelledby="rankings-heading">
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div>
            <div className="section-label">Ranked Rotation · Period-over-Period Deltas</div>
            <h2 id="rankings-heading" className="card-title" style={{ marginTop: 4 }}>
              Top Charts
            </h2>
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
                  onClick={() => setRankingTab(tab)}
                  data-testid={`rank-tab-${tab}`}
                >
                  {tab.charAt(0).toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>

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
                Streams
              </button>
            </div>

            {(rankingTab === 'tracks' || rankingTab === 'episodes') && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleSaveTopAsPlaylist}
                data-testid="save-top-playlist-btn"
              >
                <ListPlus size={14} />
                Save as Playlist
              </button>
            )}
          </div>
        </div>

        <div className="data-list">
          {activeRankings.slice(0, 12).map((item, idx) => (
            <div
              key={`${rankingTab}_${item.uri}_${idx}`}
              className="data-row interactive rank-row"
              onClick={() => openEntity({ type: item.entityType, id: item.id })}
            >
              <div className="row min-w-0 flex-1 rank-row-main">
                <span className="rank-num">{idx + 1}</span>
                <span className="rank-delta-col">
                  {item.rankDelta === null ? (
                    <span className="badge badge-brass">NEW</span>
                  ) : item.rankDelta > 0 ? (
                    <span className="delta-up"><ArrowUp size={11} />{item.rankDelta}</span>
                  ) : item.rankDelta < 0 ? (
                    <span className="delta-down"><ArrowDown size={11} />{Math.abs(item.rankDelta)}</span>
                  ) : (
                    <span className="delta-flat">—</span>
                  )}
                </span>
                <SleeveArt seed={item.seed} label={item.name} kind={item.kind} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="truncate" style={{ fontWeight: 600 }}>{item.name}</div>
                  <div className="truncate text-xs muted">{item.subtitle}</div>
                </div>
              </div>

              <div className="row rank-row-meta">
                {(rankingTab === 'tracks' || rankingTab === 'episodes') && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={`Audition ${item.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      startAudition({
                        id: item.id,
                        uri: item.uri,
                        title: item.name,
                        subtitle: item.subtitle,
                        type: rankingTab === 'episodes' ? 'episode' : 'track',
                        durationMs: 210_000,
                        spotifyUrl: `https://open.spotify.com/`,
                        seed: item.seed,
                      });
                    }}
                  >
                    <Play size={14} />
                  </button>
                )}
                <div className="rank-stat-col">
                  <div className="font-mono text-sm" style={{ fontWeight: 600 }}>
                    {sortMetric === 'minutes' ? `${Math.round(item.minutes)}m` : `${item.streams}×`}
                  </div>
                  <div className="font-mono text-xs muted">
                    {sortMetric === 'minutes' ? `${item.streams} plays` : `${Math.round(item.minutes)} min`}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 24h Polar Clock + Streaks/Binge/Intro + Devices */}
      <section className="grid-2">
        <div className="card stack-md">
          <div>
            <div className="section-label">Diurnal Rhythm · Chronotype</div>
            <h2 className="card-title" style={{ marginTop: 4 }}>24-Hour Polar Listening Clock</h2>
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
            <div className="section-label">Rituals &amp; Playback Hardware</div>
            <h2 className="card-title" style={{ marginTop: 4 }}>Streaks, Binge Peak &amp; Devices</h2>
          </div>

          <div className="grid-2" style={{ gap: 10 }}>
            <div className="callout" style={{ flexDirection: 'column', gap: 4 }}>
              <span className="section-label">Biggest Binge Day</span>
              <strong className="font-mono">{analytics.streaks.bingeDay.minutes} min</strong>
              <span className="text-xs muted">
                {analytics.streaks.bingeDay.date} · {analytics.streaks.bingeDay.streams} streams
              </span>
            </div>
            <div className="callout" style={{ flexDirection: 'column', gap: 4 }}>
              <span className="section-label">Intro Track of the Day</span>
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

          <div className="stack-sm">
            <div className="section-label">Device &amp; Platform Split</div>
            {analytics.devices.map((dev) => (
              <div key={dev.platform} className="row" style={{ gap: 10 }}>
                <span className="font-mono text-xs" style={{ width: 64, flexShrink: 0 }}>{dev.platform}</span>
                <div className="progress-track flex-1">
                  <div className="progress-fill" style={{ width: `${dev.sharePct}%` }} />
                </div>
                <span
                  className="font-mono text-xs muted"
                  style={{ minWidth: 104, textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0 }}
                >
                  {dev.sharePct}% ({dev.minutes}m)
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 52-Week Activity Calendar Heatmap */}
      <section className="card stack-md">
        <div>
          <div className="section-label">Consistency Cadence</div>
          <h2 className="card-title" style={{ marginTop: 4 }}>52-Week Listening Calendar</h2>
        </div>
        <ActivityHeatmap cells={analytics.heatmap} />
      </section>

      {/* Skip Forensics ("Most Skipped Yet Liked") + Forgotten Obsessions */}
      <section className="grid-2">
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <div className="section-label">Skip Forensics · Actionable Cleanup</div>
              <h2 className="card-title" style={{ marginTop: 4 }}>Most Skipped Yet Liked</h2>
              <p className="card-subtitle">Saved to Liked Songs, yet skipped more than 35% of the time.</p>
            </div>
            {analytics.mostSkippedYetLiked.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={handleUnlikeMostSkipped}
                data-testid="clean-most-skipped-btn"
              >
                <Trash2 size={13} />
                Unlike All ({analytics.mostSkippedYetLiked.length})
              </button>
            )}
          </div>
          <div className="data-list">
            {analytics.mostSkippedYetLiked.slice(0, 6).map((row) => (
              <div
                key={row.track.id}
                className="data-row interactive"
                onClick={() => openEntity({ type: 'track', id: row.track.id })}
              >
                <div className="min-w-0">
                  <div className="truncate" style={{ fontWeight: 600 }}>{row.track.name}</div>
                  <div className="text-xs muted">
                    {row.track.artistNames.join(', ')} · avg {row.avgSecPlayed}s before skip
                  </div>
                </div>
                <span className="badge badge-danger">
                  {Math.round(row.skipRate * 100)}% ({row.skips}/{row.plays})
                </span>
              </div>
            ))}
            {analytics.mostSkippedYetLiked.length === 0 && (
              <p className="text-sm muted">No chronic skips detected in Liked Songs — crisp curation!</p>
            )}
          </div>
        </div>

        <div className="card stack-md">
          <div>
            <div className="section-label">Archive Rediscovery</div>
            <h2 className="card-title" style={{ marginTop: 4 }}>Forgotten Obsessions</h2>
            <p className="card-subtitle">Artists you binged in earlier years that went nearly silent in 2026.</p>
          </div>
          <div className="data-list">
            {analytics.discovery.forgottenObsessions.map((fo) => (
              <div
                key={fo.artistName}
                className="data-row interactive"
                onClick={() => openEntity({ type: 'artist', id: fo.artistId })}
              >
                <div className="min-w-0">
                  <div className="truncate" style={{ fontWeight: 600 }}>{fo.artistName}</div>
                  <div className="text-xs muted">Signature cut: {fo.signatureTrack}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className="badge badge-brass">{fo.peakYear}: {fo.peakMinutes}m</span>
                  <div className="text-xs muted font-mono" style={{ marginTop: 2 }}>
                    Now: {fo.recentMinutes}m
                  </div>
                </div>
              </div>
            ))}
            {analytics.discovery.forgottenObsessions.length === 0 && (
              <p className="text-sm muted">No dormant obsessions detected in this window.</p>
            )}
          </div>
        </div>
      </section>

      {/* Genre Streamgraph + Era Timeline + Resilient Sonic Radar */}
      <section className="grid-2">
        <div className="card stack-md">
          <div>
            <div className="section-label">Taste Evolution</div>
            <h2 className="card-title" style={{ marginTop: 4 }}>Genre Streamgraph</h2>
            <p className="card-subtitle">Quarterly listening volume across your top 5 genres.</p>
          </div>
          <GenreStreamgraph
            genres={analytics.discovery.topGenresList}
            series={analytics.discovery.genreEvolution}
          />
        </div>

        <div className="card stack-md">
          <div>
            <div className="section-label">Time Machine</div>
            <h2 className="card-title" style={{ marginTop: 4 }}>Decade Timeline &amp; Listening Age</h2>
          </div>
          <EraTimeline decades={analytics.eraTimeline} listeningAge={analytics.listeningAge} />
        </div>
      </section>

      {/* Resilient 6-Axis Sonic Radar + 6-Tier Obscurity Iceberg */}
      <section className="grid-2">
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <div className="section-label">Resilient 2026 Signal Model</div>
              <h2 className="card-title" style={{ marginTop: 4 }}>6-Axis Sonic Profile</h2>
              <p className="card-subtitle">
                Derived from taxonomy, era, duration, and diurnal listening signals — zero deprecated /audio-features calls.
              </p>
            </div>
          </div>
          <SonicRadar vector={analytics.sonicRadar} />
        </div>

        <div className="card stack-md">
          <div>
            <div className="section-label">Mainstream to Abyss</div>
            <h2 className="card-title" style={{ marginTop: 4 }}>6-Tier Obscurity Iceberg</h2>
          </div>
          <IcebergChart
            tiers={analytics.iceberg}
            obscurityIndex={analytics.obscurityIndex}
            onSelectArtist={(id) => openEntity({ type: 'artist', id })}
          />
        </div>
      </section>

      {/* Compare Two Years + On This Day Time Capsule */}
      <EraCompareCard streams={streams} />

      {/* Dedicated Podcast Analytics */}
      <section className="stack-md" aria-labelledby="podcast-analytics-heading">
        <div>
          <div className="section-label" style={{ color: 'var(--accent-podcast)' }}>
            Dedicated Podcast Forensics
          </div>
          <h2 id="podcast-analytics-heading" className="card-title" style={{ marginTop: 4 }}>
            Podcast Completion, Length &amp; Backlog Burn-Down
          </h2>
        </div>
        <PodcastCharts podcast={analytics.podcastAnalytics} />
      </section>

      {/* Playlist DNA & Health Score */}
      <section className="card stack-md" aria-labelledby="playlist-health-heading">
        <div>
          <div className="section-label">Library Diagnostics</div>
          <h2 id="playlist-health-heading" className="card-title" style={{ marginTop: 4 }}>
            Playlist DNA &amp; Health Scores (0–100)
          </h2>
        </div>
        <div className="grid-3">
          {analytics.playlistHealth.map((pl) => (
            <div
              key={pl.playlistId}
              className="card card-compact stack-sm"
              style={{ cursor: 'pointer' }}
              onClick={() => openEntity({ type: 'playlist', id: pl.playlistId })}
            >
              <div className="row-between">
                <div className="min-w-0">
                  <div className="truncate" style={{ fontWeight: 600 }}>{pl.name}</div>
                  <div className="text-xs muted">
                    {pl.itemCount} items · {pl.durationMin}m · {pl.artistDiversityPct}% diversity
                  </div>
                </div>
                <HealthRing score={pl.score} />
              </div>
              <div className="row-wrap">
                {pl.duplicateCount > 0 && <span className="badge badge-warn">{pl.duplicateCount} dupes</span>}
                {pl.unavailableCount > 0 && <span className="badge badge-danger">{pl.unavailableCount} unavailable</span>}
                {pl.podcastCount > 0 && <span className="badge badge-podcast">{pl.podcastCount} podcasts</span>}
                {pl.localCount > 0 && <span className="badge">{pl.localCount} local</span>}
                {pl.readOnly && <span className="badge">Read-Only</span>}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Virtualized Listening History Explorer */}
      <section className="card stack-md" aria-labelledby="history-explorer-heading">
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div>
            <div className="section-label">Full Tape Log · Virtualized Scroller</div>
            <h2 id="history-explorer-heading" className="card-title" style={{ marginTop: 4 }}>
              Listening History Explorer ({formatNumber(filteredHistory.length)} events)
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
          getKey={(ev) => ev.id}
          renderRow={(ev) => (
            <div className="data-row" style={{ height: 52 }}>
              <div className="row min-w-0 flex-1">
                <span className={`badge ${ev.contentType === 'podcast' ? 'badge-podcast' : 'badge-music'}`}>
                  {ev.contentType === 'podcast' ? 'POD' : 'MUS'}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm" style={{ fontWeight: 600 }}>
                    {ev.contentType === 'podcast' ? ev.episodeName : ev.trackName}
                  </div>
                  <div className="truncate text-xs muted">
                    {ev.contentType === 'podcast' ? ev.showName : ev.artistName} · {ev.platform}
                  </div>
                </div>
              </div>
              <div className="row">
                {ev.skipped && <span className="badge badge-danger">Skipped</span>}
                <span className="font-mono text-xs muted">{formatDurationMs(ev.msPlayed)}</span>
                <span className="font-mono text-xs muted">{formatShortDate(ev.ts)}</span>
              </div>
            </div>
          )}
        />
      </section>
    </div>
  );
};
