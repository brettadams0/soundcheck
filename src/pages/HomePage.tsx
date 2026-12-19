import { SpotifyLink } from '../components/SpotifyLink';
import { SpotifyRankings } from '../components/SpotifyRankings';
import { SavedSongs } from '../components/SavedSongs';
import React from 'react';
import {
  ArrowRight,
  Clock,
  CopyCheck,
  Headphones,
  ListMusic,
  LogIn,
  Pin,
  RefreshCw,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { SleeveArt } from '../components/SleeveArt';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { formatMinutesHuman, formatNumber } from '../utils/format';
import { onKeyboardActivate } from '../utils/keyboard';

const QUICK_ACTIONS = [
  {
    id: 'deduplicate',
    title: 'Deduplicate playlists',
    desc: 'Find repeated tracks and episodes. Choose whether to include remasters.',
    accent: 'music' as const,
    icon: CopyCheck,
  },
  {
    id: 'sweep-podcasts',
    title: 'Clear podcast backlog',
    desc: 'Review finished or older episodes before removing them.',
    accent: 'podcast' as const,
    icon: Headphones,
  },
  {
    id: 'pack-commute',
    title: 'Pack a commute queue',
    desc: 'Fit episodes and songs into the time you have.',
    accent: 'podcast' as const,
    icon: Clock,
  },
  {
    id: 'smart-playlist',
    title: 'Build a rule playlist',
    desc: 'Generate playlists from play counts, skip rates, release years, or genres.',
    accent: 'music' as const,
    icon: ListMusic,
  },
  {
    id: 'share-card',
    title: 'Export a share card',
    desc: 'Turn your listening stats into a poster or a playlist receipt.',
    accent: 'brass' as const,
    icon: Share2,
  },
  {
    id: 'clean-stale',
    title: 'Clean stale likes',
    desc: 'Find old likes using saved dates and imported play history.',
    accent: 'music' as const,
    icon: Trash2,
  },
];

export const HomePage: React.FC = () => {
  const { uxMode,
    analytics,
    dateRange,
    contentFilter,
    persona,
    library,
    pinnedPlaylistIds,
    openWizard,
    openEntity,
    navigate,
    dataMode,
    hasConfiguredClientId,
    signInWithSpotify,
    refreshLiveSync,
    isSyncingLive,
    livePlayback,
    liveAnalyticsScope,
    liveAnalyticsData,
  } = useSoundcheck();

  const isLiveApiOnly = dataMode === 'live' && liveAnalyticsScope === 'live_api';
  const missingSample = isLiveApiOnly && !analytics.totalStreams;

  const avgHealth =
    analytics.playlistHealth.length > 0
      ? Math.round(
          analytics.playlistHealth.reduce((acc, p) => acc + p.score, 0) / analytics.playlistHealth.length,
        )
      : 100;

  const lead = analytics.topTracks[0] ?? analytics.topEpisodes[0];
  const pinnedPlaylists = library.playlists.filter((p) => pinnedPlaylistIds.includes(p.id));
  const showById = new Map(library.followedShows.map((s) => [s.id, s]));

  return (
    <div className="stack-lg">
      <header className="studio-hero">
        {lead ? (
          <button className="record" type="button" data-testid="featured-record"
            aria-label={`SC #1 · ${lead.name} — view ${lead.entityType} details`}
            title={`#1 · ${lead.name} · View details`}
            onClick={() => openEntity({ type: lead.entityType, id: lead.id })}>
            <span className="record-label" aria-hidden="true"><span>SC</span></span>
            <span className="record-caption" aria-hidden="true">#1 · {lead.name}</span>
          </button>
        ) : <div className="record" aria-hidden="true"><div className="record-label"><span>SC</span></div></div>}
        <div>
          <h1 className="page-title">Soundcheck<span>.</span></h1>
          {uxMode === 'guided' ? (
            <p className="page-subtitle" data-testid="guided-hint">{dataMode === 'sample'
              ? 'Try the tools on a sample library. Changes disappear when you exit or reload.'
              : isLiveApiOnly ? 'Explore your Spotify favourites, revisit old likes and organize playlists.'
              : 'Explore your listening history, organize playlists and catch up on podcasts.'}</p>
          ) : (
            <div className="power-tools" data-testid="power-tools">
              <strong>Power</strong>
              <button type="button" className="btn btn-sm" onClick={() => openWizard('deduplicate')}>Find duplicates</button>
              <button type="button" className="btn btn-sm" onClick={() => { navigate('/workbench') }}>{'Edit playlists'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { navigate('/podcasts') }}>{'Sort episodes'}</button>
            </div>
          )}
        </div>
        <div className="page-actions">
          {dataMode === 'sample' ? (
            <>
              <button className="btn btn-ink" onClick={() => navigate('/analytics')}>Explore analytics <ArrowRight size={15} /></button>
              <button className="btn" onClick={() => navigate('/data')}>Exit practice</button>
            </>
          ) : dataMode === 'live' ? (
            <>
              <button
                type="button"
                className="btn btn-ink"
                onClick={() => navigate('/analytics')}
              >
                Open analytics
                <ArrowRight size={15} />
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void refreshLiveSync()}
                disabled={isSyncingLive}
              >
                <RefreshCw size={14} />
                {isSyncingLive ? 'Syncing…' : 'Refresh library'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-spotify"
                onClick={() => {
                  if (hasConfiguredClientId) void signInWithSpotify();
                  else navigate('/data');
                }}
                data-testid="home-signin-spotify-btn"
              >
                <LogIn size={15} />
                Sign in with Spotify
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => navigate('/analytics')}
              >
                Open analytics
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => navigate('/data')}
              >
                <Upload size={14} />
                Upload Spotify export
              </button>
            </>
          )}
        </div>
      </header>

      {/* Live Currently Playing Strip (shown only when connected live and Spotify reports playback) */}
      {dataMode === 'live' && livePlayback?.itemTitle && (
        <section className="now-playing-strip" aria-label="Currently playing on Spotify" data-testid="live-now-playing">
          <div className="row min-w-0">
            <SleeveArt
              seed={livePlayback.itemId ?? livePlayback.itemTitle}
              label={livePlayback.itemTitle}
              imageUrl={livePlayback.imageUrl}
              kind={livePlayback.itemType === 'episode' ? 'podcast' : 'music'}
              size={40}
            />
            <div className="min-w-0">
              <div className="row" style={{ gap: 8 }}>
                <span
                  className={`eq-bars ${livePlayback.isPlaying ? 'is-playing' : ''}`}
                  style={{ color: 'var(--status-ok)' }}
                  aria-hidden="true"
                >
                  <span />
                  <span />
                  <span />
                </span>
                <span className="section-label" style={{ color: 'var(--status-ok)' }}>
                  {livePlayback.isPlaying ? 'Playing on Spotify' : 'Paused on Spotify'}
                </span>
              </div>
              <div className="truncate text-sm" style={{ fontWeight: 600 }}>
                {livePlayback.itemTitle}
                {livePlayback.itemSubtitle ? (
                  <span className="muted" style={{ fontWeight: 400 }}> — {livePlayback.itemSubtitle}</span>
                ) : null}
              </div>
            </div>
          </div>
          {livePlayback.itemUri && (
            <SpotifyLink uri={livePlayback.itemUri} title={livePlayback.itemTitle} />
          )}
        </section>
      )}

      {isLiveApiOnly && liveAnalyticsData && <SpotifyRankings rankings={liveAnalyticsData} />}
      {isLiveApiOnly && <SavedSongs tracks={library.likedTracks} />}

      {/* KPI Strip */}
      <section className="stack-sm">
        <div className="row-between row-wrap">
          <h2 className="card-title">{isLiveApiOnly ? 'Recent listening estimates' : 'Your listening'}</h2>
          <button type="button" className="range-link" onClick={() => navigate('/analytics')}>
            {isLiveApiOnly ? 'Spotify' : dataMode === 'sample' ? 'Practice' : 'Export'} · {isLiveApiOnly ? 'Up to 50 tracks + episode progress' : ({ '30d': '30 days', '6m': '6 months', '1y': '1 year', all: 'All time' })[dateRange]}{contentFilter !== 'all' && ' · ' + contentFilter} <ArrowRight size={15} />
          </button>
        </div>
        {missingSample ? (
          <p className="callout text-sm" data-testid="home-podcast-api-note">
            Recent listening is unavailable for this selection. Spotify rankings are separate from play history.
            {library.followedShows.length > 0 && ' The Spotify API has no play history for podcasts.'}
          </p>
        ) : <div className="grid-4 overview" aria-label="Listening overview metrics">
        <div className="kpi-tile">
          <span className="section-label">{isLiveApiOnly ? 'Estimated time' : 'Total listening'}</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.totalMinutes} format={(n) => formatMinutesHuman(Math.round(n))} />
          </span>
          <span className="kpi-meta">{isLiveApiOnly ? 'Based on track length and episode progress' : `${formatNumber(analytics.totalStreams)} plays · ${analytics.streaks.currentDays}d streak`}</span>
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
          <div className="split-bar" role="img" aria-label={`Music ${analytics.musicSharePct} percent, Podcasts ${analytics.podcastSharePct} percent`}>
            <div className="split-bar-music" style={{ width: `${analytics.musicSharePct}%` }} />
            <div className="split-bar-podcast" style={{ width: `${analytics.podcastSharePct}%` }} />
          </div>
          {isLiveApiOnly && (
            <span className="kpi-meta" data-testid="home-podcast-api-note">
              {analytics.podcastMinutes === 0
                ? library.followedShows.length > 0
                  ? `${library.followedShows.length} followed shows · Spotify API has no play history`
                  : 'Spotify provides recent music plays only'
                : 'Podcast time from episode resume progress'}
            </span>
          )}
        </div>
        <div className="kpi-tile">
          <span className="section-label">Playlist health · {analytics.playlistHealth.length} loaded</span>
          <span className="kpi-value">
            {analytics.playlistHealth.length
              ? <AnimatedNumber value={avgHealth} format={(n) => `${Math.round(n)}/100`} />
              : library.playlists.length ? 'Load a playlist' : 'No playlists'}
          </span>
          <span className="kpi-meta">
            {library.likedTracks.length} likes · {library.playlists.length} playlists · {library.savedEpisodes.length} episodes
          </span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Listening profile</span>
          <span className="kpi-value" style={{ fontSize: '1.05rem', fontFamily: 'var(--font-sans)', fontWeight: 600 }}>
            {analytics.totalStreams ? persona.archetype : 'No plays in this period'}
          </span>
          {analytics.musicMinutes > 0 && <span className="kpi-meta">{analytics.obscurityIndex}% of music beyond your top five artists</span>}
        </div>
        </div>}
      </section>

      {/* Six Quick Actions */}
      <section className="stack-md" aria-labelledby="wizards-heading">
        <div className="row-between row-wrap">
          <div>
            <h2 id="wizards-heading" className="card-title">
              Library tools
            </h2>
            <p className="card-subtitle">
              Preview every edit before applying it. Undo changes in History.
            </p>
          </div>
        </div>

        <div className="grid-3">
          {QUICK_ACTIONS.map((w) => {
            const Icon = w.icon;
            const needsHistory = isLiveApiOnly && w.id === 'clean-stale';
            const title = needsHistory ? 'Stale likes requirements' : w.title;
            return (
              <article key={w.id} className="wizard-card">
                <div className="stack-sm">
                  <div className="row" style={{ gap: 10 }}>
                    <span className={`wizard-card-icon ${w.accent}`} aria-hidden="true">
                      <Icon size={15} />
                    </span>
                    <h3 className="card-title" style={{ fontSize: '1rem' }}>{title}</h3>
                  </div>
                  <p className="text-sm muted">{needsHistory ? 'Recent plays alone can’t establish inactivity.'
                    : isLiveApiOnly && w.id === 'smart-playlist' ? 'Choose songs by length, release year or genre.' : w.desc}</p>
                </div>
                <div>
                  <button
                    type="button"
                    className={`btn btn-sm ${w.accent === 'podcast' ? 'btn-podcast' : 'btn-ink'}`}
                    aria-label={`Open ${title}`}
                    onClick={() => openWizard(w.id)}
                    data-testid={`wizard-launch-${w.id}`}
                  >
                    <ArrowRight size={18} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Top Music + Top Podcasts */}
      <section className="grid-2">
        {!isLiveApiOnly && <div className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">Top tracks</h2>
              <p className="card-subtitle">Most played in this period</p>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/analytics')}>
              All rankings
            </button>
          </div>
          <div className="data-list">
            {analytics.topTracks.slice(0, 5).map((item, idx) => (
              <div
                key={item.uri}
                className="data-row interactive"
                role="button"
                tabIndex={0}
                onClick={() => openEntity({ type: 'track', id: item.id })}
                onKeyDown={onKeyboardActivate(() => openEntity({ type: 'track', id: item.id }))}
              >
                <div className="row min-w-0">
                  <span className="rank-num">{idx + 1}</span>
                  <SleeveArt
                    seed={item.seed}
                    label={item.name}
                    imageUrl={item.imageUrl}
                    kind="music"
                    size={40}
                  />
                  <div className="min-w-0">
                    <div className="truncate" style={{ fontWeight: 600 }}>{item.name}</div>
                    <div className="truncate text-xs muted">{item.subtitle}</div>
                  </div>
                </div>
                <span className="font-mono text-xs muted" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {formatMinutesHuman(item.minutes)}
                </span>
              </div>
            ))}
            {analytics.topTracks.length === 0 && (
              <p className="text-sm muted">No track listening events in this window yet.</p>
            )}
          </div>
        </div>}

        <div className="card stack-md" style={isLiveApiOnly ? { gridColumn: '1 / -1' } : undefined} data-testid="home-top-podcasts-card">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">Top podcasts</h2>
              <p className="card-subtitle">
                {isLiveApiOnly
                  ? analytics.topShows.length > 0
                    ? 'Tracked from episode resume progress (Spotify API has no play history)'
                    : 'Spotify’s live API does not expose podcast play history'
                  : 'Shows logged alongside your music'}
              </p>
            </div>
            <button type="button" className="btn btn-sm btn-podcast" onClick={() => navigate('/podcasts')}>
              Podcast tools
            </button>
          </div>
          <div className="data-list">
            {analytics.topShows.slice(0, 5).map((show, idx) => (
              <div
                key={show.id}
                className="data-row interactive"
                role="button"
                tabIndex={0}
                onClick={() => openEntity({ type: 'show', id: show.id })}
                onKeyDown={onKeyboardActivate(() => openEntity({ type: 'show', id: show.id }))}
              >
                <div className="row min-w-0">
                  <span className="rank-num">{idx + 1}</span>
                  <SleeveArt
                    seed={show.seed}
                    label={show.name}
                    imageUrl={show.imageUrl ?? showById.get(show.id)?.imageUrl}
                    kind="podcast"
                    size={40}
                  />
                  <div className="min-w-0">
                    <div className="truncate" style={{ fontWeight: 600 }}>{show.name}</div>
                    <div className="truncate text-xs muted">{show.streams} episodes</div>
                  </div>
                </div>
                <span className="font-mono text-xs" style={{ color: 'var(--accent-podcast)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {formatMinutesHuman(show.minutes)}
                </span>
              </div>
            ))}
            {analytics.topShows.length === 0 && isLiveApiOnly && library.followedShows.length > 0 && (
              <>
                {library.followedShows.slice(0, 5).map((show, idx) => (
                  <div
                    key={show.id}
                    className="data-row interactive"
                    role="button"
                    tabIndex={0}
                    onClick={() => openEntity({ type: 'show', id: show.id })}
                    onKeyDown={onKeyboardActivate(() => openEntity({ type: 'show', id: show.id }))}
                  >
                    <div className="row min-w-0">
                      <span className="rank-num">{idx + 1}</span>
                      <SleeveArt
                        seed={show.id}
                        label={show.name}
                        imageUrl={show.imageUrl}
                        kind="podcast"
                        size={40}
                      />
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontWeight: 600 }}>{show.name}</div>
                        <div className="truncate text-xs muted">{show.publisher}</div>
                      </div>
                    </div>
                    <span className="badge badge-podcast" style={{ flexShrink: 0 }}>Followed</span>
                  </div>
                ))}
                <p className="text-xs muted" data-testid="home-top-podcasts-live-note">
                  Spotify’s Web API returned no episode progress. Browse your followed shows in Podcast tools.
                </p>
              </>
            )}
            {analytics.topShows.length === 0 && (!isLiveApiOnly || library.followedShows.length === 0) && (
              <p className="text-sm muted" data-testid="home-top-podcasts-empty">
                {isLiveApiOnly
                  ? 'No followed shows or episode progress available from Spotify.'
                  : 'No podcast listening logged yet. Upload a Spotify Export ZIP with podcast history to see your top shows here.'}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Pinned Playlists & Listening Profile */}
      <section className={missingSample ? 'stack-md' : 'grid-2'}>
        <div className="card stack-md">
          <div className="row-between row-wrap">
            <div>
              <h2 className="card-title">Pinned playlists</h2>
              <p className="card-subtitle">Quick access to playlists you curate often</p>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/workbench')}>
              All playlists ({library.playlists.length})
            </button>
          </div>
          <div className="stack-sm">
            {pinnedPlaylists.map((pl) => {
              const health = analytics.playlistHealth.find((h) => h.playlistId === pl.id);
              return (
                <div
                  key={pl.id}
                  className="data-row interactive"
                  role="button"
                  tabIndex={0}
                  onClick={() => openEntity({ type: 'playlist', id: pl.id })}
                  onKeyDown={onKeyboardActivate(() => openEntity({ type: 'playlist', id: pl.id }))}
                >
                  <div className="row min-w-0 flex-1">
                    <Pin size={14} style={{ color: 'var(--accent-brass)', flexShrink: 0 }} />
                    <SleeveArt seed={pl.id} label={pl.name} imageUrl={pl.coverDataUrl} size={34} />
                    <div className="min-w-0">
                      <div className="truncate" style={{ fontWeight: 600 }}>{pl.name}</div>
                      <div className="text-xs muted">{pl.items.length} items · {formatMinutesHuman(health?.durationMin ?? 0)}</div>
                    </div>
                  </div>
                  <span
                    className={`badge ${(health?.score ?? 80) >= 80 ? 'badge-ok' : 'badge-warn'}`}
                    style={{ flexShrink: 0 }}
                  >
                    {health ? `${health.score}/100` : 'Load to score'}
                  </span>
                </div>
              );
            })}
            {pinnedPlaylists.length === 0 && (
              <p className="text-sm muted">Pin any playlist in Workbench to keep it handy here.</p>
            )}
          </div>
        </div>

        {!missingSample && <div className="card stack-md">
          <div className="row-between">
            <div>
              <h2 className="card-title">{persona.archetype}</h2>
              <p className="card-subtitle">{persona.tagline}</p>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/share')}>
              <Share2 size={14} />
              Share cards
            </button>
          </div>
          <div className="row-wrap">
            {persona.dnaTraits.map((trait) => (
              <span key={trait} className="badge">{trait}</span>
            ))}
          </div>
          <div className="callout">
            <p className="text-sm">
              <strong>Top stat:</strong> {persona.receipts[0]?.value} — {persona.receipts[0]?.note}
            </p>
          </div>
        </div>}
      </section>
    </div>
  );
};
