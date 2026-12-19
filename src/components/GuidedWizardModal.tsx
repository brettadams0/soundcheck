import { useStaleLikes } from '../utils/useStaleLikes';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import {
  categorizeSavedEpisodes,
  detectPlaylistDuplicates,
  detectTrackDuplicates,
  evaluateSmartRules,
  packCommuteQueue,
  playlistSource,
} from '../engines/managementEngine';
import type { SmartRuleSet } from '../types/domain';
import { formatDurationMs, formatShortDate } from '../utils/format';
import { useEscapeKey } from '../utils/useEscapeKey';
import { useDialogFocus } from '../utils/useDialogFocus';

const SMART_TEMPLATES: { id: string; label: string; desc: string; rules: SmartRuleSet }[] = [
  {
    id: 'zero-skip',
    label: 'Low-skip favorites',
    desc: 'Up to 30 songs played at least five times with under 10% skips across your history.',
    rules: {
      combinator: 'AND',
      conditions: [
        { id: 'c1', field: 'plays', operator: 'gt', value: '4' },
        { id: 'c2', field: 'skipRate', operator: 'lt', value: '10' },
        { id: 'c3', field: 'available', operator: 'is', value: 'true' },
      ],
      limit: 30,
    },
  },
  {
    id: 'short-tracks',
    label: 'Under four minutes',
    desc: 'Up to 30 playable tracks shorter than four minutes.',
    rules: {
      combinator: 'AND',
      conditions: [{ id: 'short', field: 'durationSec', operator: 'lt', value: '240' }],
      limit: 30,
    },
  },
  {
    id: 'late-night',
    label: 'Late-Night Analog & Ambient',
    desc: 'Ambient, neo-soul, or jazz tracks longer than 3.5 minutes.',
    rules: {
      combinator: 'AND',
      conditions: [
        { id: 'c1', field: 'genre', operator: 'regex', value: 'ambient|neo-soul|jazz|dream pop' },
        { id: 'c2', field: 'durationSec', operator: 'gt', value: '210' },
      ],
      limit: 25,
    },
  },
  {
    id: 'pre-2000',
    label: 'Pre-2000 Crate Classics',
    desc: 'Essential recordings released before the year 2000.',
    rules: {
      combinator: 'AND',
      conditions: [
        { id: 'c1', field: 'releaseYear', operator: 'lt', value: '2000' },
        { id: 'c2', field: 'available', operator: 'is', value: 'true' },
      ],
      limit: 25,
    },
  },
];

export const GuidedWizardModal: React.FC = () => {
  const { activeWizardId, closeWizard, library, streams, dataMode, liveAnalyticsScope, loadPlaylistItems, requestMutation, navigate, pendingMutation } = useSoundcheck();
  const sourceTracks = playlistSource(library);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [reviewPage, setReviewPage] = useState(0);
  const handleClose = useCallback(() => {
    setStep(1);
    closeWizard();
  }, [closeWizard]);

  useEffect(() => {
    setStep(1);
    setDedupeTarget(undefined);
    setExcluded(new Set());
    setReviewPage(0);
    setIncludeEditions(false);
  }, [activeWizardId]);

  useEscapeKey(Boolean(activeWizardId) && !pendingMutation, handleClose);
  useDialogFocus(Boolean(activeWizardId) && !pendingMutation, panelRef);

  // Wizard-specific parameters
  const [staleMonths, setStaleMonths] = useState(12);
  const [chosenTarget, setDedupeTarget] = useState<string>();
  const dedupeTarget = chosenTarget ?? library.playlists.find(p => !p.readOnly && p.items.length)?.id ?? 'liked';
  const [podSweepKind, setPodSweepKind] = useState<'finished' | 'abandoned' | 'stale'>('finished');
  const [commuteMin, setCommuteMin] = useState(40);
  const [commuteMode, setCommuteMode] = useState<'podcast' | 'music' | 'mixed'>('mixed');
  const liveOnly = dataMode === 'live' && liveAnalyticsScope === 'live_api';
  const [smartTemplateId, setSmartTemplateId] = useState<string>(liveOnly ? 'short-tracks' : 'zero-skip');

  const { candidates: staleMatches, note: staleNote, blocked: staleBlocked } = useStaleLikes(staleMonths, activeWizardId === 'clean-stale');
  const [includeEditions, setIncludeEditions] = useState(false);

  const selectedPlaylist = useMemo(
    () => library.playlists.find((p) => !p.readOnly && p.id === dedupeTarget) ?? null,
    [library.playlists, dedupeTarget],
  );
  const [loadingPlaylist, setLoadingPlaylist] = useState(false);
  const unsafeOrder = dataMode === 'live' && selectedPlaylist?.items.some(item =>
    item.isLocal || item.track?.isLocal || item.track?.isAvailable === false);
  const blockedPlaylist = unsafeOrder || selectedPlaylist?.itemsPending || dedupeTarget !== 'liked' && !selectedPlaylist;

  const matches = useMemo(() => {
    if (activeWizardId !== 'deduplicate') return [];
    if (dedupeTarget === 'liked') return detectTrackDuplicates(library.likedTracks);
    if (selectedPlaylist) return detectPlaylistDuplicates(selectedPlaylist.items);
    return [];
  }, [activeWizardId, dedupeTarget, library.likedTracks, selectedPlaylist]);
  const duplicates = includeEditions ? matches : matches.filter(m => m.layer !== 'fuzzy');

  const staleCandidates = staleMatches.filter((_, i) => !excluded.has(i));
  const dupeMatches = duplicates.filter((_, i) => !excluded.has(i));
  const podBuckets = useMemo(() => categorizeSavedEpisodes(library.savedEpisodes), [library.savedEpisodes]);
  const podMatches =
    podSweepKind === 'finished'
      ? podBuckets.finished
      : podSweepKind === 'abandoned'
        ? podBuckets.abandoned
        : podBuckets.staleOver6Mo;

  const podTargets = podMatches.filter((_, i) => !excluded.has(i));
  const commuteResult = useMemo(
    () =>
      packCommuteQueue({
        targetMinutes: commuteMin,
        mode: commuteMode,
        episodes: library.savedEpisodes,
        tracks: sourceTracks,
      }),
    [commuteMin, commuteMode, library.savedEpisodes, sourceTracks],
  );

  const activeTemplate = SMART_TEMPLATES.find((t) => t.id === smartTemplateId) ?? SMART_TEMPLATES[0]!;
  const smartMatches = useMemo(
    () => activeWizardId !== 'smart-playlist' || (liveOnly && smartTemplateId === 'zero-skip') ? []
      : evaluateSmartRules(sourceTracks.filter(t => t.isAvailable && !t.isLocal), streams, activeTemplate.rules),
    [sourceTracks, streams, activeTemplate, activeWizardId, liveOnly, smartTemplateId],
  );

  const matchCount =
    activeWizardId === 'clean-stale'
      ? staleCandidates.length
      : activeWizardId === 'deduplicate'
        ? dupeMatches.length
        : activeWizardId === 'sweep-podcasts'
          ? podTargets.length
          : activeWizardId === 'pack-commute'
            ? commuteResult.items.length
            : activeWizardId === 'smart-playlist'
              ? smartMatches.length
              : 1;
  const canExecute = activeWizardId === 'share-card' || matchCount > 0;

  if (!activeWizardId) return null;

  const reviewCleanup = (rows: { title: string; detail: string }[]) => {
    const count = rows.length - excluded.size;
    const start = reviewPage * 40;
    return (
      <div className="stack-sm">
        <div className="row-between row-wrap">
          <strong role="status">{count} of {rows.length} selected for removal</strong>
          <button className="range-link" onClick={() => setExcluded(count ? new Set(rows.keys()) : new Set())}>
            {count ? 'Clear selection' : 'Select all'}
          </button>
        </div>
        <div className="diff-list review-choices" key={reviewPage}>
          {rows.slice(start, start + 40).map((row, index) => {
            const id = start + index;
            return (
              <label key={id} className="diff-item">
                <input type="checkbox" checked={!excluded.has(id)} onChange={() => {
                  const next = new Set(excluded);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  setExcluded(next);
                }} />
                <span><strong>{row.title}</strong><span className="muted">{row.detail}</span></span>
              </label>
            );
          })}
        </div>
        {rows.length > 40 && (
          <div className="row-between">
            <button className="btn btn-sm" disabled={!reviewPage} onClick={() => setReviewPage(reviewPage - 1)}>Previous</button>
            <span>{reviewPage + 1} / {Math.ceil(rows.length / 40)}</span>
            <button className="btn btn-sm" disabled={start + 40 >= rows.length} onClick={() => setReviewPage(reviewPage + 1)}>More</button>
          </div>
        )}
      </div>
    );
  };

  const titles: Record<string, string> = {
    'clean-stale': 'Review old likes',
    deduplicate: 'Find duplicates',
    'sweep-podcasts': 'Clear podcast backlog',
    'pack-commute': 'Pack My Commute',
    'smart-playlist': 'Build a Smart Playlist',
    'share-card': 'Generate Share Card',
  };

  const handleExecute = () => {
    if (activeWizardId === 'clean-stale' && staleCandidates.length > 0) {
      const uris = staleCandidates.map((c) => c.track.uri);
      requestMutation(
        {
          title: 'Remove old likes',
          summary: `Remove ${uris.length} tracks unplayed for over ${staleMonths} months from Liked Songs.`,
          targetName: 'Liked Songs',
          warnings: [staleNote],
          actionType: 'prune_stale_likes',
          diffs: staleCandidates.map((c) => ({
            op: 'remove',
            label: `${c.track.name} — ${c.track.artistNames[0]}`,
            detail: c.lastPlayedTs
              ? `Last played ${formatShortDate(c.lastPlayedTs)}`
              : `No play in the archive · added ${c.daysSinceAdded}d ago`,
            uri: c.track.uri,
          })),
        },
        async (backend) => {
          await backend.removeTracks(uris);
        },
      );
      handleClose();
      return;
    }

    if (activeWizardId === 'deduplicate' && dupeMatches.length > 0) {
      if (dedupeTarget === 'liked') {
        const uris = dupeMatches.map((m) => m.removeUri);
        requestMutation(
          {
            title: 'Deduplicate Liked Songs',
            summary: `Remove ${uris.length} selected copies from Liked Songs.`,
            targetName: 'Liked Songs',
            warnings: [],
            actionType: 'dedupe_liked',
            diffs: dupeMatches.map((m) => ({
              op: 'remove',
              label: `${m.title} — ${m.artist}`,
              detail: `[${m.layer.toUpperCase()}] ${m.reason}`,
              uri: m.removeUri,
            })),
          },
          async (backend) => {
            await backend.removeTracks(uris);
          },
        );
      } else if (selectedPlaylist) {
        const positions = dupeMatches.map((m) => m.removeIndex);
        const uris = dupeMatches.map((m) => m.removeUri);
        requestMutation(
          {
            title: `Deduplicate "${selectedPlaylist.name}"`,
            summary: `Remove ${positions.length} selected repeats and keep the remaining items in order.`,
            targetName: selectedPlaylist.name,
            warnings: dataMode === 'live' ? ['Spotify will rewrite the playlist. Added dates and contributor names may change.'] : [],
            actionType: 'dedupe_playlist',
            diffs: dupeMatches.map((m) => ({
              op: 'remove',
              label: `${m.title} — ${m.artist}`,
              detail: `[${m.layer.toUpperCase()}] Position #${m.removeIndex + 1} · ${m.reason}`,
              uri: m.removeUri,
            })),
          },
          async (backend) => {
            await backend.removePlaylistItems(selectedPlaylist.id, uris, positions);
          },
        );
      }
      handleClose();
      return;
    }

    if (activeWizardId === 'sweep-podcasts' && podTargets.length > 0) {
      const uris = podTargets.map((e) => e.uri);
      requestMutation(
        {
          title: `Sweep ${podSweepKind === 'finished' ? 'Finished' : podSweepKind === 'abandoned' ? 'Partial' : 'Stale (>6mo)'} Episodes`,
          summary: `Remove ${uris.length} episodes from Your Episodes queue.`,
          targetName: 'Your Episodes',
          warnings: [],
          actionType: 'sweep_episodes',
          diffs: podTargets.map((e) => ({
            op: 'remove',
            label: e.name,
            detail: `${e.showName} · ${Math.round(e.durationMs / 60_000)} min`,
            uri: e.uri,
          })),
        },
        async (backend) => {
          await backend.removeSavedEpisodes(uris);
        },
      );
      handleClose();
      return;
    }

    if (activeWizardId === 'pack-commute' && commuteResult.items.length > 0) {
      const uris = commuteResult.items.map((i) => i.uri);
      const plName = `Commute Tape (${commuteMin}m ${commuteMode})`;
      requestMutation(
        {
          title: `Create "${plName}"`,
          summary: `Pack ${commuteResult.items.length} items totaling ${commuteResult.totalMinutes} min (target ${commuteMin} min).`,
          targetName: plName,
          warnings: [],
          actionType: 'pack_commute',
          diffs: commuteResult.items.map((i) => ({
            op: 'add',
            label: i.title,
            detail: `${i.subtitle} · ${Math.round(i.remainingMs / 60_000)}m remaining`,
            uri: i.uri,
          })),
        },
        async (backend) => {
          const pl = await backend.createPlaylist({
            name: plName,
            description: `Target: ${commuteMin}-minute commute queue built in Soundcheck.`,
          });
          await backend.addPlaylistItems(pl.id, uris);
        },
      );
      handleClose();
      return;
    }

    if (activeWizardId === 'smart-playlist' && smartMatches.length > 0) {
      const uris = smartMatches.map((t) => t.uri);
      requestMutation(
        {
          title: `Create Smart Playlist: ${activeTemplate.label}`,
          summary: `Save ${uris.length} matched tracks to a new playlist.`,
          targetName: activeTemplate.label,
          warnings: [],
          actionType: 'create_smart_playlist',
          diffs: smartMatches.map((t) => ({
            op: 'add',
            label: `${t.name} — ${t.artistNames[0]}`,
            detail: `${t.albumName} (${t.releaseYear})`,
            uri: t.uri,
          })),
        },
        async (backend) => {
          const pl = await backend.createPlaylist({
            name: activeTemplate.label,
            description: activeTemplate.desc,
          });
          await backend.addPlaylistItems(pl.id, uris);
        },
      );
      handleClose();
      return;
    }

    if (activeWizardId === 'share-card') {
      handleClose();
      navigate('/share');
    }
  };

  return (
    <div
      className="overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wizard-modal-title"
      data-testid="guided-wizard-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div ref={panelRef} tabIndex={-1} className="modal-panel">
        <div className="modal-header">
          <div>
            <div className="section-label">{activeWizardId === 'share-card' ? 'Share' : 'Guided edit'}</div>
            <h2 id="wizard-modal-title" className="card-title" style={{ marginTop: 4 }}>
              {titles[activeWizardId] ?? 'Quick Action Wizard'}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={handleClose}
            aria-label="Close wizard"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body stack-md">
          {activeWizardId !== 'share-card' && <div className="wizard-step-strip" data-step={step} aria-live="polite">
            <div className={`wizard-step-pill ${step === 1 ? 'active' : 'done'}`}>1. Choose</div>
            <div className={`wizard-step-pill ${step === 2 ? 'active' : step > 2 ? 'done' : ''}`}>2. Review</div>
            <div className={`wizard-step-pill ${step === 3 ? 'active' : ''}`}>3. Summary</div>
          </div>}

          <div key={step} className="wizard-content">
          {activeWizardId === 'clean-stale' && (
            <>
              {step === 1 && (
                <div className="stack-md">
                  <p className="text-sm">
                    Choose how long a song must go unplayed. You can keep individual songs in the next step.
                  </p>
                  <div className="field">
                    <label className="field-label" htmlFor="wiz-stale-months">
                      Unplayed for at least: <span className="font-mono">{staleMonths} months</span>
                    </label>
                    <input
                      id="wiz-stale-months"
                      type="range"
                      min={6}
                      max={36}
                      step={3}
                      value={staleMonths}
                      onChange={(e) => setStaleMonths(Number(e.target.value))}
                      className="range-input"
                    />
                  </div>
                  <div className="callout" role="status">
                    <div>{!staleBlocked && <strong>{staleMatches.length} songs match. </strong>}{staleNote}
                      {staleBlocked && dataMode !== 'sample' && <div><button className="range-link" onClick={() => { handleClose(); navigate('/data'); }}>Manage data <ArrowRight size={15} /></button></div>}
                    </div>
                  </div>
                </div>
              )}
              {step === 2 && reviewCleanup(staleMatches.map(c => ({
                title: c.track.name + ' · ' + c.track.artistNames.join(', '),
                detail: c.lastPlayedTs ? 'Last played ' + formatShortDate(c.lastPlayedTs) : 'No play in the archive',
              })))}
              {step === 3 && (
                staleCandidates.length > 0 ? (
                  <div className="callout callout-ok">
                    <Sparkles size={18} />
                    <p className="text-sm">
                      Review all <strong>{staleCandidates.length}</strong> songs in the preview. Nothing changes until you confirm.
                    </p>
                  </div>
                ) : (
                  <div className="callout" data-testid="wizard-empty-step3">
                    <p className="text-sm muted">
                      No stale tracks matched. {staleNote}
                    </p>
                  </div>
                )
              )}
            </>
          )}

          {activeWizardId === 'deduplicate' && (
            <>
              {step === 1 && (
                <div className="stack-md">
                  <p className="text-sm">
                    Keep the first copy of each track or episode. Songs with the same recording code (ISRC) also match. Only editable playlists appear here.
                  </p>
                  {!library.playlists.some(p => !p.readOnly) && (
                    <div className="callout">{dataMode === 'live' ? 'No editable playlists. Create one in Music Workbench.'
                      : 'No editable playlists. Sign in or import a Spotify account archive with playlist files. Streaming history alone contains no playlists.'}</div>
                  )}
                  <div className="field">
                    <label className="field-label" htmlFor="wiz-dedupe-target">Choose Library or Playlist</label>
                    <select
                      id="wiz-dedupe-target"
                      className="select"
                      disabled={loadingPlaylist}
                      value={dedupeTarget}
                      onChange={(e) => {
                        const id = e.target.value;
                        setDedupeTarget(id);
                        setIncludeEditions(false);
                        if (dataMode === 'live' && library.playlists.find(p => p.id === id)?.itemsPending) {
                          setLoadingPlaylist(true);
                          void loadPlaylistItems(id).finally(() => setLoadingPlaylist(false));
                        }
                      }}
                    >
                      {blockedPlaylist && <option value={dedupeTarget} disabled>Unavailable playlist</option>}
                      {library.playlists
                        .filter((p) => !p.readOnly)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.itemsPending ? 'select to load' : p.items.length + ' items'})
                          </option>
                        ))}
                      <option value="liked">Liked Songs ({library.likedTracks.length} tracks)</option>
                    </select>
                  </div>
                  <label className="row text-sm">
                    <input type="checkbox" checked={includeEditions} onChange={e => setIncludeEditions(e.target.checked)} />
                    Include possible editions by title and artist ({matches.filter(m => m.layer === 'fuzzy').length})
                  </label>
                  <div className="callout">
                    {loadingPlaylist ? 'Loading playlist…' : unsafeOrder ? 'Spotify cannot restore local or unavailable tracks. Choose another playlist.' : blockedPlaylist ? 'Could not load this playlist. Refresh your library or choose another.' : `${dupeMatches.length} duplicate entries found.`}
                  </div>
                </div>
              )}
              {step === 2 && (duplicates.length ? reviewCleanup(duplicates.map(m => ({
                title: m.title + ' · ' + m.artist,
                detail: 'Position #' + (m.removeIndex + 1) + ' · ' + m.reason + ' · matches #' + (m.keepIndex + 1),
              }))) : <p>No repeats here. Go back to check another playlist.</p>)}
              {step === 3 && (
                dupeMatches.length > 0 ? (
                  <div className="callout callout-ok">
                    <Sparkles size={18} />
                    <p className="text-sm">
                      Review <strong>{dupeMatches.length}</strong> duplicates before removal. The first copy stays.
                    </p>
                  </div>
                ) : (
                  <div className="callout" data-testid="wizard-empty-step3">
                    <p className="text-sm muted">
                      Zero duplicates found in this target — everything is already clean. Go back to pick another playlist.
                    </p>
                  </div>
                )
              )}
            </>
          )}

          {activeWizardId === 'sweep-podcasts' && (
            <>
              {step === 1 && (
                <div className="stack-md">
                  <p className="text-sm">Choose saved episodes to review. Episodes with unknown progress are excluded.</p>
                  <div className="tabs">
                    <button
                      type="button"
                      className={`tab-btn ${podSweepKind === 'finished' ? 'active' : ''}`}
                      onClick={() => setPodSweepKind('finished')}
                    >
                      Finished ({podBuckets.finished.length})
                    </button>
                    <button
                      type="button"
                      className={`tab-btn ${podSweepKind === 'abandoned' ? 'active' : ''}`}
                      onClick={() => setPodSweepKind('abandoned')}
                    >
                      Started · &lt;10% or &gt;90% ({podBuckets.abandoned.length})
                    </button>
                    <button
                      type="button"
                      className={`tab-btn ${podSweepKind === 'stale' ? 'active' : ''}`}
                      onClick={() => setPodSweepKind('stale')}
                    >
                      Released &gt;6 months ago ({podBuckets.staleOver6Mo.length})
                    </button>
                  </div>
                </div>
              )}
              {step === 2 && (podMatches.length ? reviewCleanup(podMatches.map(ep => ({
                title: ep.name, detail: ep.showName + ' · ' + formatDurationMs(ep.durationMs),
              }))) : <p className="text-sm muted">No matching episodes. Try a different filter.</p>)}
              {step === 3 && (
                podTargets.length > 0 ? (
                  <div className="callout callout-ok">
                    <Sparkles size={18} />
                    <p className="text-sm">
                      Review <strong>{podTargets.length}</strong> episodes before removing them.
                    </p>
                  </div>
                ) : (
                  <div className="callout" data-testid="wizard-empty-step3">
                    <p className="text-sm muted">
                      No episodes in this bucket right now. Go back to pick another cleanup filter.
                    </p>
                  </div>
                )
              )}
            </>
          )}

          {activeWizardId === 'pack-commute' && (
            <>
              {step === 1 && (
                <div className="stack-md">
                  <div className="field">
                    <label className="field-label" htmlFor="wiz-commute-min">
                      Commute Length: <span className="font-mono">{commuteMin} minutes</span>
                    </label>
                    <input
                      id="wiz-commute-min"
                      type="range"
                      min={15}
                      max={120}
                      step={5}
                      value={commuteMin}
                      onChange={(e) => setCommuteMin(Number(e.target.value))}
                      className="range-input"
                    />
                  </div>
                  <div className="tabs">
                    {(['podcast', 'mixed', 'music'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`tab-btn ${commuteMode === m ? 'active' : ''}`}
                        onClick={() => setCommuteMode(m)}
                      >
                        {m === 'podcast' ? 'Podcasts Only' : m === 'mixed' ? 'Mixed (Podcast + Music)' : 'Music Only'}
                      </button>
                    ))}
                  </div>
                  <div className="callout">
                    Packed <strong className="font-mono">{commuteResult.totalMinutes} min</strong> across{' '}
                    <strong>{commuteResult.items.length}</strong> items. {dataMode === 'export' ? 'Track lengths and episode progress are estimates.' : 'Uses track lengths and remaining episode time.'}
                  </div>
                </div>
              )}
              {step === 2 && (
                <div className="diff-list">
                  {!commuteResult.items.length && <p className="diff-item">No items fit. Go back to change the mix or duration.</p>}
                  {commuteResult.items.map((item) => (
                    <div key={item.uri} className="diff-item">
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontWeight: 600 }}>{item.title}</div>
                        <div className="text-xs muted">{item.subtitle}</div>
                      </div>
                      <span className={`badge ${item.type === 'episode' ? 'badge-podcast' : 'badge-music'}`}>
                        {formatDurationMs(item.remainingMs)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {step === 3 && (
                commuteResult.items.length > 0 ? (
                  <div className="callout callout-ok">
                    <Sparkles size={18} />
                    <p className="text-sm">
                      Save this <strong>{commuteResult.totalMinutes}-minute</strong> queue as a fresh playlist.
                    </p>
                  </div>
                ) : (
                  <div className="callout" data-testid="wizard-empty-step3">
                    <p className="text-sm muted">
                      No playable items fit this commute target. Try switching the mix or duration in Step 1.
                    </p>
                  </div>
                )
              )}
            </>
          )}

          {activeWizardId === 'smart-playlist' && (
            <>
              {step === 1 && (
                <div className="stack-sm">
                  <p className="text-sm" role="status">{smartMatches.length} matches in {library.likedTracks.length ? 'Liked Songs' : 'imported tracks'}. {dataMode === 'export' && 'Spotify exports omit release dates. Year filters skip unknown dates. Genres may be inferred.'}</p>
                  {liveOnly && <p className="text-sm">Spotify provides recent plays without skip rates.</p>}
                  {SMART_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      disabled={liveOnly && tpl.id === 'zero-skip'}
                      aria-pressed={smartTemplateId === tpl.id}
                      type="button"
                      className="data-row interactive"
                      style={{
                        border:
                          smartTemplateId === tpl.id
                            ? '1px solid var(--accent-music)'
                            : '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-sm)',
                        background: smartTemplateId === tpl.id ? 'var(--accent-music-soft)' : 'var(--bg-surface)',
                        textAlign: 'left',
                      }}
                      onClick={() => setSmartTemplateId(tpl.id)}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{tpl.label}</div>
                        <div className="text-xs muted">{tpl.desc}</div>
                      </div>
                      {smartTemplateId === tpl.id && <Check size={16} />}
                    </button>
                  ))}
                </div>
              )}
              {step === 2 && (
                <div className="diff-list">
                  {!smartMatches.length && <p className="diff-item">No matches. Go back to choose a different rule.</p>}
                  {smartMatches.map((t) => (
                    <div key={t.id} className="diff-item">
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontWeight: 600 }}>{t.name}</div>
                        <div className="text-xs muted">{t.artistNames.join(', ')} · {t.releaseYear}</div>
                      </div>
                      <span className="badge">{t.genres[0] ?? 'track'}</span>
                    </div>
                  ))}
                </div>
              )}
              {step === 3 && (
                smartMatches.length > 0 ? (
                  <div className="callout callout-ok">
                    <Sparkles size={18} />
                    <p className="text-sm">
                      Ready to create <strong>{activeTemplate.label}</strong> with <strong>{smartMatches.length}</strong> matched tracks.
                    </p>
                  </div>
                ) : (
                  <div className="callout" data-testid="wizard-empty-step3">
                    <p className="text-sm muted">
                      No tracks matched this recipe in the current library. Go back to pick another template.
                    </p>
                  </div>
                )
              )}
            </>
          )}

          {activeWizardId === 'share-card' && (
            <div className="stack-md">
              <p className="text-sm">
                Choose a receipt, iceberg, record sleeve, cover grid or festival poster. Save your design as a PNG or SVG.
              </p>
              <div className="callout callout-ok">
                <Sparkles size={18} />
                <p className="text-sm">Review the card before sharing. Saving a file keeps it on your device.</p>
              </div>
            </div>
          )}
          </div>
        </div>

        <div className="modal-footer">
          {step > 1 && activeWizardId !== 'share-card' && (
            <button type="button" className="btn" onClick={() => {
              if (step === 2) setExcluded(new Set());
              setStep(step === 3 ? 2 : 1);
            }}>
              <ArrowLeft size={15} />
              Back
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={handleClose}>
            Cancel
          </button>
          {step < 3 && activeWizardId !== 'share-card' ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (step === 1) {
                  setExcluded(new Set());
                  setReviewPage(0);
                }
                setStep(step === 1 ? 2 : 3);
              }}
              disabled={(activeWizardId === 'sweep-podcasts' && step === 2 && !matchCount) ||
                (activeWizardId === 'deduplicate' && (loadingPlaylist || blockedPlaylist || (step === 2 && !!duplicates.length && !matchCount))) ||
                (activeWizardId === 'clean-stale' && !matchCount)}
              data-testid="wizard-next-btn"
            >
              Next
              <ArrowRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleExecute}
              disabled={!canExecute}
              data-testid="wizard-finish-btn"
            >
              {activeWizardId === 'share-card' ? 'Open Share Studio' : 'Preview changes'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
