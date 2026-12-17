import React from 'react';
import {
  ArrowRight,
  Clock,
  CopyCheck,
  Headphones,
  ListMusic,
  LogIn,
  Pin,
  Play,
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
    id: 'clean-stale',
    title: 'Clean stale likes',
    desc: 'Find liked songs you have not played in over a year and prune them safely.',
    accent: 'music' as const,
    icon: Trash2,
  },
  {
    id: 'deduplicate',
    title: 'Deduplicate playlists',
    desc: 'Spot exact duplicates, matching ISRC recordings, and remastered re-uploads.',
    accent: 'music' as const,
    icon: CopyCheck,
  },
  {
    id: 'sweep-podcasts',
    title: 'Clear podcast backlog',
    desc: 'Remove finished, abandoned, or 6-month-old episodes from Your Episodes.',
    accent: 'podcast' as const,
    icon: Headphones,
  },
  {
    id: 'pack-commute',
    title: 'Pack a commute queue',
    desc: 'Fill an exact minute target using remaining episode resume times and tracks.',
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
    desc: 'Render receipts, icebergs, cover grids, or posters as crisp PNG or SVG.',
    accent: 'brass' as const,
    icon: Share2,
  },
];

export const HomePage: React.FC = () => {
  const {
    analytics,
    persona,
    library,
    profile,
    pinnedPlaylistIds,
    openWizard,
    openEntity,
    navigate,
    dataMode,
    switchDataMode,
    hasConfiguredClientId,
    signInWithSpotify,
    refreshLiveSync,
    isSyncingLive,
    livePlayback,
    liveAnalyticsScope,
    liveAnalyticsData,
    startAudition,
  } = useSoundcheck();

  const isLiveApiOnly = dataMode === 'live' && liveAnalyticsScope === 'live_api';

  const avgHealth =
    analytics.playlistHealth.length > 0
      ? Math.round(
          analytics.playlistHealth.reduce((acc, p) => acc + p.score, 0) / analytics.playlistHealth.length,
        )
      : 100;

  const pinnedPlaylists = library.playlists.filter((p) => pinnedPlaylistIds.includes(p.id));
  const showById = new Map(library.followedShows.map((s) => [s.id, s]));

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div>
          <h1 className="page-title">Soundcheck</h1>
          <p className="page-subtitle">
            See what you actually listen to on Spotify, clean up stale tracks and podcast backlogs, and preview every edit before it touches your library.
          </p>
        </div>
        <div className="page-actions">
          {dataMode === 'live' ? (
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
                onClick={() => {
                  if (dataMode === 'demo') navigate('/analytics');
                  else void switchDataMode('demo');
                }}
              >
                {dataMode === 'demo' ? 'Explore sample data' : 'Try sample data'}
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
            <button
              type="button"
              className="btn btn-sm"
              aria-label={
                livePlayback.itemSubtitle
                  ? `Audition ${livePlayback.itemTitle} by ${livePlayback.itemSubtitle}`
                  : `Audition ${livePlayback.itemTitle}`
              }
              onClick={() =>
                startAudition({
                  id: livePlayback.itemId ?? livePlayback.itemUri!,
                  uri: livePlayback.itemUri!,
                  title: livePlayback.itemTitle!,
                  subtitle: livePlayback.itemSubtitle ?? profile.displayName,
                  type: livePlayback.itemType ?? 'track',
                  durationMs: livePlayback.durationMs ?? 210_000,
                  spotifyUrl: livePlayback.spotifyUrl ?? 'https://open.spotify.com/',
                  seed: livePlayback.itemId ?? livePlayback.itemTitle!,
                  imageUrl: livePlayback.imageUrl,
                })
              }
            >
              <Play size={13} />
              Open deck
            </button>
          )}
        </section>
      )}

      {/* KPI Strip */}
      <section className="grid-4" aria-label="Listening overview metrics">
        <div className="kpi-tile">
          <span className="section-label">Total listening</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.totalMinutes} format={(n) => formatMinutesHuman(Math.round(n))} />
          </span>
          <span className="kpi-meta">{formatNumber(analytics.totalStreams)} plays · {analytics.streaks.currentDays}d streak</span>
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
          <div className="split-bar" aria-label={`Music ${analytics.musicSharePct} percent, Podcasts ${analytics.podcastSharePct} percent`}>
            <div className="split-bar-music" style={{ width: `${analytics.musicSharePct}%` }} />
            <div className="split-bar-podcast" style={{ width: `${analytics.podcastSharePct}%` }} />
          </div>
          {isLiveApiOnly && (
            <span className="kpi-meta" data-testid="home-podcast-api-note">
              {analytics.podcastMinutes === 0
                ? library.followedShows.length > 0
                  ? `${library.followedShows.length} followed shows · Spotify API has no play history`
                  : 'Spotify API returns music history only · export ZIP for podcasts'
                : 'Podcast time from episode resume progress'}
            </span>
          )}
        </div>
        <div className="kpi-tile">
          <span className="section-label">Library health</span>
          <span className="kpi-value">
            <AnimatedNumber value={avgHealth} format={(n) => `${Math.round(n)}/100`} />
          </span>
          <span className="kpi-meta">
            {library.likedTracks.length} likes · {library.playlists.length} playlists · {library.savedEpisodes.length} episodes
          </span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Listening profile</span>
          <span className="kpi-value" style={{ fontSize: '1.05rem', fontFamily: 'var(--font-sans)', fontWeight: 600 }}>
            {persona.archetype}
          </span>
          <span className="kpi-meta">Obscurity {analytics.obscurityIndex}/100 · Era age {analytics.listeningAge}</span>
        </div>
      </section>

      {/* Six Quick Actions */}
      <section className="stack-md" aria-labelledby="wizards-heading">
        <div className="row-between row-wrap">
          <div>
            <h2 id="wizards-heading" className="card-title">
              Library cleanup &amp; curation
            </h2>
            <p className="card-subtitle">
              Every write shows a dry-run diff first and keeps a one-click undo snapshot.
            </p>
          </div>
        </div>

        <div className="grid-3">
          {QUICK_ACTIONS.map((w) => {
            const Icon = w.icon;
            return (
              <article key={w.id} className="wizard-card">
                <div className="stack-sm">
                  <div className="row" style={{ gap: 10 }}>
                    <span className={`wizard-card-icon ${w.accent}`} aria-hidden="true">
                      <Icon size={15} />
                    </span>
                    <h3 className="card-title" style={{ fontSize: '1rem' }}>{w.title}</h3>
                  </div>
                  <p className="text-sm muted">{w.desc}</p>
                </div>
                <div>
                  <button
                    type="button"
                    className={`btn btn-sm ${w.accent === 'podcast' ? 'btn-podcast' : 'btn-ink'}`}
                    aria-label={`Open ${w.title}`}
                    onClick={() => openWizard(w.id)}
                    data-testid={`wizard-launch-${w.id}`}
                  >
                    Open
                    <ArrowRight size={14} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Top Music + Top Podcasts */}
      <section className="grid-2">
        <div className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="card-title">Top tracks</h2>
              <p className="card-subtitle">Most played in the current window</p>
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
        </div>

        <div className="card stack-md" data-testid="home-top-podcasts-card">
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
                    <div className="truncate text-xs muted">{show.streams} episodes logged</div>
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
                  Spotify’s Web API only returns music plays in recently-played and top charts.{' '}
                  {liveAnalyticsData?.resumePointsAvailable === false
                    ? 'Sign out and sign in again to read episode resume progress, or upload a Spotify Export ZIP for full podcast history.'
                    : 'Upload a Spotify Export ZIP for full podcast play counts and minutes.'}
                </p>
              </>
            )}
            {analytics.topShows.length === 0 && (!isLiveApiOnly || library.followedShows.length === 0) && (
              <p className="text-sm muted" data-testid="home-top-podcasts-empty">
                {isLiveApiOnly
                  ? 'Spotify’s live Web API does not expose podcast play history (/me/player/recently-played only returns music tracks). Saved or followed-show episodes with resume progress appear here automatically — or upload a Spotify Export ZIP for full podcast history.'
                  : 'No podcast listening logged yet. Upload a Spotify Export ZIP with podcast history to see your top shows here.'}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Pinned Playlists & Listening Profile */}
      <section className="grid-2">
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
                    {health?.score ?? 100}/100
                  </span>
                </div>
              );
            })}
            {pinnedPlaylists.length === 0 && (
              <p className="text-sm muted">Pin any playlist in Workbench to keep it handy here.</p>
            )}
          </div>
        </div>

        <div className="card stack-md">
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
        </div>
      </section>
    </div>
  );
};
