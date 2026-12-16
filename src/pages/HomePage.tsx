import React from 'react';
import {
  ArrowRight,
  Clock,
  CopyCheck,
  Headphones,
  ListMusic,
  Pin,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { SleeveArt } from '../components/SleeveArt';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { formatMinutesHuman, formatNumber } from '../utils/format';

const WIZARDS = [
  {
    id: 'clean-stale',
    title: 'Clean Stale Likes',
    desc: 'Find songs sitting in Liked Songs untouched for 12+ months and prune safely.',
    accent: 'music' as const,
    icon: Trash2,
  },
  {
    id: 'deduplicate',
    title: 'Deduplicate Library & Playlists',
    desc: 'Catch exact URIs, identical ISRC recordings, and remastered fuzzy duplicates.',
    accent: 'music' as const,
    icon: CopyCheck,
  },
  {
    id: 'sweep-podcasts',
    title: 'Sweep Finished Podcasts',
    desc: 'Batch-clear completed, abandoned (<10% / >90%), or 6-month-old saved episodes.',
    accent: 'podcast' as const,
    icon: Headphones,
  },
  {
    id: 'pack-commute',
    title: 'Pack My Commute',
    desc: 'Build an exact-minute queue from remaining podcast resume times and favorite tracks.',
    accent: 'podcast' as const,
    icon: Clock,
  },
  {
    id: 'smart-playlist',
    title: 'Build a Smart Playlist',
    desc: 'Spin up Zero-Skip Favorites, Late-Night Ambient, or Pre-2000 Classics in 3 clicks.',
    accent: 'music' as const,
    icon: ListMusic,
  },
  {
    id: 'share-card',
    title: 'Generate Share Card',
    desc: 'Print crisp Thermal Receipts, 6-Tier Icebergs, Liner Notes, Cover Grids & Posters.',
    accent: 'brass' as const,
    icon: Share2,
  },
];

export const HomePage: React.FC = () => {
  const {
    analytics,
    persona,
    library,
    pinnedPlaylistIds,
    openWizard,
    openEntity,
    navigate,
    uxMode,
    dataMode,
  } = useSoundcheck();

  const avgHealth =
    analytics.playlistHealth.length > 0
      ? Math.round(
          analytics.playlistHealth.reduce((acc, p) => acc + p.score, 0) / analytics.playlistHealth.length,
        )
      : 100;

  const pinnedPlaylists = library.playlists.filter((p) => pinnedPlaylistIds.includes(p.id));

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div>
          <div className="page-kicker">
            {dataMode === 'demo'
              ? 'Interactive Demo Studio · Deterministic 2022–2026 Listening Tape'
              : dataMode === 'export'
                ? 'Local Export Analyzer · 100% Client-Side Vault'
                : 'Live Spotify Session · Dec 2026 Compliant'}
          </div>
          <h1 className="page-title">Your Spotify listening tape — decoded, curated, and cleaned.</h1>
          <p className="page-subtitle">
            Equal first-class tooling for Music and Podcasts. Every edit previews a full Dry-Run diff and saves a 1-click Undo snapshot.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={() => navigate('/analytics')}>
            Explore Analytics
            <ArrowRight size={15} />
          </button>
          <button type="button" className="btn" onClick={() => navigate('/data')}>
            Import ZIP / Connect Spotify
          </button>
        </div>
      </header>

      {/* Editorial KPI Strip */}
      <section className="grid-4" aria-label="Listening overview metrics">
        <div className="kpi-tile">
          <span className="section-label">Total Tape Logged</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.totalMinutes} format={(n) => formatMinutesHuman(Math.round(n))} />
          </span>
          <span className="kpi-meta">{formatNumber(analytics.totalStreams)} streams · {analytics.streaks.currentDays}d streak</span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Music / Podcast Split</span>
          <span className="kpi-value">
            <AnimatedNumber value={analytics.musicSharePct} format={(n) => `${Math.round(n)}%`} /> /{' '}
            <AnimatedNumber value={analytics.podcastSharePct} format={(n) => `${Math.round(n)}%`} />
          </span>
          <div className="split-bar" aria-label={`Music ${analytics.musicSharePct} percent, Podcasts ${analytics.podcastSharePct} percent`}>
            <div className="split-bar-music" style={{ width: `${analytics.musicSharePct}%` }} />
            <div className="split-bar-podcast" style={{ width: `${analytics.podcastSharePct}%` }} />
          </div>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Library Health Score</span>
          <span className="kpi-value">
            <AnimatedNumber value={avgHealth} format={(n) => `${Math.round(n)}/100`} />
          </span>
          <span className="kpi-meta">
            {library.likedTracks.length} likes · {library.playlists.length} playlists · {library.savedEpisodes.length} saved episodes
          </span>
        </div>
        <div className="kpi-tile">
          <span className="section-label">Audio Persona</span>
          <span className="kpi-value" style={{ fontSize: '1.15rem', fontFamily: 'var(--font-display)', fontWeight: 400 }}>
            {persona.archetype}
          </span>
          <span className="kpi-meta">Obscurity {analytics.obscurityIndex}/100 · Age {analytics.listeningAge}</span>
        </div>
      </section>

      {/* Guided Mode 6 Quick Action Wizards */}
      <section className="stack-md" aria-labelledby="wizards-heading">
        <div className="row-between row-wrap">
          <div>
            <div className="section-label">
              {uxMode === 'guided' ? 'Guided Mode · Plain-English 3-Step Actions' : 'Quick Launch Wizards · Power Mode Active'}
            </div>
            <h2 id="wizards-heading" className="card-title" style={{ marginTop: 4 }}>
              Six Quick Actions to Tidy &amp; Curate
            </h2>
          </div>
          <span className="badge" style={{ flexShrink: 0 }}>Dry-Run Diff + Instant Undo</span>
        </div>

        <div className="grid-3">
          {WIZARDS.map((w) => {
            const Icon = w.icon;
            return (
              <article key={w.id} className="wizard-card">
                <div className="stack-sm">
                  <div className="row-between">
                    <span
                      className={`badge ${
                        w.accent === 'podcast'
                          ? 'badge-podcast'
                          : w.accent === 'brass'
                            ? 'badge-brass'
                            : 'badge-music'
                      }`}
                    >
                      <Icon size={13} />
                      3-Step Wizard
                    </span>
                  </div>
                  <h3 className="card-title" style={{ fontSize: '1.3rem' }}>{w.title}</h3>
                  <p className="text-sm muted">{w.desc}</p>
                </div>
                <button
                  type="button"
                  className={`btn btn-sm ${w.accent === 'podcast' ? 'btn-podcast' : 'btn-ink'}`}
                  onClick={() => openWizard(w.id)}
                  data-testid={`wizard-launch-${w.id}`}
                >
                  Start Wizard
                  <ArrowRight size={14} />
                </button>
              </article>
            );
          })}
        </div>
      </section>

      {/* Dual Preview: Top Music + Top Podcasts + Pinned Playlists */}
      <section className="grid-2">
        <div className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <div className="section-label">Side A · Heavy Rotation</div>
              <h2 className="card-title">Top Artists &amp; Tracks</h2>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/analytics')}>
              Full Rankings
            </button>
          </div>
          <div className="data-list">
            {analytics.topTracks.slice(0, 5).map((item, idx) => (
              <div key={item.uri} className="data-row interactive" onClick={() => openEntity({ type: 'track', id: item.id })}>
                <div className="row min-w-0">
                  <span className="rank-num">{idx + 1}</span>
                  <SleeveArt seed={item.seed} label={item.name} kind="music" size={38} />
                  <div className="min-w-0">
                    <div className="truncate" style={{ fontWeight: 600 }}>{item.name}</div>
                    <div className="truncate text-xs muted">{item.subtitle}</div>
                  </div>
                </div>
                <span className="font-mono text-xs muted" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {Math.round(item.minutes)}m
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <div className="section-label">Side B · Podcast Parity</div>
              <h2 className="card-title">Top Shows &amp; Backlog Pulse</h2>
            </div>
            <button type="button" className="btn btn-sm btn-podcast" onClick={() => navigate('/podcasts')}>
              Open Podcast Studio
            </button>
          </div>
          <div className="data-list">
            {analytics.topShows.slice(0, 5).map((show, idx) => (
              <div key={show.id} className="data-row interactive" onClick={() => openEntity({ type: 'show', id: show.id })}>
                <div className="row min-w-0">
                  <span className="rank-num">{idx + 1}</span>
                  <SleeveArt seed={show.seed} label={show.name} kind="podcast" size={38} />
                  <div className="min-w-0">
                    <div className="truncate" style={{ fontWeight: 600 }}>{show.name}</div>
                    <div className="truncate text-xs muted">{show.streams} episodes logged</div>
                  </div>
                </div>
                <span className="font-mono text-xs" style={{ color: 'var(--accent-podcast)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {Math.round(show.minutes)}m
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pinned Playlists & Listening DNA Teaser */}
      <section className="grid-2">
        <div className="card stack-md">
          <div className="row-between row-wrap">
            <div>
              <div className="section-label">Pinned Shelf</div>
              <h2 className="card-title">Pinned Playlists</h2>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/workbench')}>
              Manage All ({library.playlists.length})
            </button>
          </div>
          <div className="stack-sm">
            {pinnedPlaylists.map((pl) => {
              const health = analytics.playlistHealth.find((h) => h.playlistId === pl.id);
              return (
                <div key={pl.id} className="data-row interactive" onClick={() => openEntity({ type: 'playlist', id: pl.id })}>
                  <div className="row min-w-0 flex-1">
                    <Pin size={14} style={{ color: 'var(--accent-brass)', flexShrink: 0 }} />
                    <div className="min-w-0">
                      <div className="truncate" style={{ fontWeight: 600 }}>{pl.name}</div>
                      <div className="text-xs muted">{pl.items.length} items · {health?.durationMin ?? 0} min</div>
                    </div>
                  </div>
                  <span
                    className={`badge ${(health?.score ?? 80) >= 80 ? 'badge-ok' : 'badge-warn'}`}
                    style={{ flexShrink: 0 }}
                  >
                    Health {health?.score ?? 100}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card stack-md">
          <div className="row-between">
            <div>
              <div className="section-label">Listening DNA</div>
              <h2 className="card-title">{persona.archetype}</h2>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => navigate('/share')}>
              <Sparkles size={14} />
              Share Studio
            </button>
          </div>
          <p className="text-sm muted">{persona.tagline}</p>
          <div className="row-wrap">
            {persona.dnaTraits.map((trait) => (
              <span key={trait} className="badge">{trait}</span>
            ))}
          </div>
          <div className="callout">
            <p className="text-sm">
              <strong>Top Receipt:</strong> {persona.receipts[0]?.value} — {persona.receipts[0]?.note}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
