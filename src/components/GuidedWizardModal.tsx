import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import {
  categorizeSavedEpisodes,
  detectPlaylistDuplicates,
  detectTrackDuplicates,
  evaluateSmartRules,
  findStaleLikedTracks,
  packCommuteQueue,
} from '../engines/managementEngine';
import type { SmartRuleSet } from '../types/domain';
import { formatDurationMs, formatRelativeDays } from '../utils/format';
import { useEscapeKey } from '../utils/useEscapeKey';
import { useDialogFocus } from '../utils/useDialogFocus';

const SMART_TEMPLATES: { id: string; label: string; desc: string; rules: SmartRuleSet }[] = [
  {
    id: 'zero-skip',
    label: 'Zero-Skip Favorites',
    desc: 'Songs you played 5+ times with under 10% skip rate.',
    rules: {
      combinator: 'AND',
      conditions: [
        { id: 'c1', field: 'plays', operator: 'gt', value: '5' },
        { id: 'c2', field: 'skipRate', operator: 'lt', value: '10' },
        { id: 'c3', field: 'available', operator: 'is', value: 'true' },
      ],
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
  const { activeWizardId, closeWizard, library, streams, requestMutation, navigate, pendingMutation } = useSoundcheck();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const handleClose = useCallback(() => {
    setStep(1);
    closeWizard();
  }, [closeWizard]);

  useEffect(() => {
    setStep(1);
  }, [activeWizardId]);

  useEscapeKey(Boolean(activeWizardId) && !pendingMutation, handleClose);
  useDialogFocus(Boolean(activeWizardId), panelRef);

  // Wizard-specific parameters
  const [staleMonths, setStaleMonths] = useState(12);
  const [dedupeTarget, setDedupeTarget] = useState<string>('liked');
  const [podSweepKind, setPodSweepKind] = useState<'finished' | 'abandoned' | 'stale'>('finished');
  const [commuteMin, setCommuteMin] = useState(40);
  const [commuteMode, setCommuteMode] = useState<'podcast' | 'music' | 'mixed'>('mixed');
  const [smartTemplateId, setSmartTemplateId] = useState<string>('zero-skip');

  const staleCandidates = useMemo(
    () => findStaleLikedTracks(library.likedTracks, streams, staleMonths, 6),
    [library.likedTracks, streams, staleMonths],
  );

  const selectedPlaylist = useMemo(
    () => library.playlists.find((p) => !p.readOnly && p.id === dedupeTarget) ?? null,
    [library.playlists, dedupeTarget],
  );
  const effectiveDedupeTarget = selectedPlaylist ? selectedPlaylist.id : 'liked';

  const dupeMatches = useMemo(() => {
    if (effectiveDedupeTarget === 'liked') return detectTrackDuplicates(library.likedTracks);
    if (selectedPlaylist) return detectPlaylistDuplicates(selectedPlaylist.items);
    return [];
  }, [effectiveDedupeTarget, library.likedTracks, selectedPlaylist]);

  const podBuckets = useMemo(() => categorizeSavedEpisodes(library.savedEpisodes), [library.savedEpisodes]);
  const podTargets =
    podSweepKind === 'finished'
      ? podBuckets.finished
      : podSweepKind === 'abandoned'
        ? podBuckets.abandoned
        : podBuckets.staleOver6Mo;

  const commuteResult = useMemo(
    () =>
      packCommuteQueue({
        targetMinutes: commuteMin,
        mode: commuteMode,
        episodes: library.savedEpisodes,
        tracks: library.likedTracks,
      }),
    [commuteMin, commuteMode, library.savedEpisodes, library.likedTracks],
  );

  const activeTemplate = SMART_TEMPLATES.find((t) => t.id === smartTemplateId) ?? SMART_TEMPLATES[0]!;
  const smartMatches = useMemo(
    () => evaluateSmartRules(library.likedTracks, streams, activeTemplate.rules),
    [library.likedTracks, streams, activeTemplate],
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

  const titles: Record<string, string> = {
    'clean-stale': 'Clean Stale Liked Songs',
    deduplicate: 'Deduplicate Library & Playlists',
    'sweep-podcasts': 'Sweep Finished Podcasts',
    'pack-commute': 'Pack My Commute',
    'smart-playlist': 'Build a Smart Playlist',
    'share-card': 'Generate Share Card',
  };

  const handleExecute = () => {
    if (activeWizardId === 'clean-stale' && staleCandidates.length > 0) {
      const uris = staleCandidates.map((c) => c.track.uri);
      requestMutation(
        {
          title: 'Prune Stale Liked Songs',
          summary: `Remove ${uris.length} tracks unplayed for over ${staleMonths} months from Liked Songs.`,
          targetName: 'Liked Songs',
          warnings: [],
          actionType: 'prune_stale_likes',
          diffs: staleCandidates.map((c) => ({
            op: 'remove',
            label: `${c.track.name} — ${c.track.artistNames[0]}`,
            detail: c.lastPlayedTs
              ? `Last played ${formatRelativeDays(c.lastPlayedTs)}`
              : `Never played · added ${c.daysSinceAdded}d ago`,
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
      if (effectiveDedupeTarget === 'liked') {
        const uris = dupeMatches.map((m) => m.removeUri);
        requestMutation(
          {
            title: 'Deduplicate Liked Songs',
            summary: `Remove ${uris.length} duplicate copies (Exact, ISRC & Fuzzy editions) while preserving the original recording.`,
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
            summary: `Remove ${positions.length} duplicate entries in-place without scrambling your track order.`,
            targetName: selectedPlaylist.name,
            warnings: selectedPlaylist.readOnly ? ['This playlist is read-only — clone it first.'] : [],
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
          title: `Sweep ${podSweepKind === 'finished' ? 'Finished' : podSweepKind === 'abandoned' ? 'Abandoned' : 'Stale (>6mo)'} Episodes`,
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
            description: `Exact-fit ${commuteMin}-minute commute queue built in Soundcheck.`,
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
            <div className="section-label">Guided 3-Step Quick Action</div>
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
          <div className="wizard-step-strip">
            <div className={`wizard-step-pill ${step === 1 ? 'active' : 'done'}`}>1. Configure</div>
            <div className={`wizard-step-pill ${step === 2 ? 'active' : step > 2 ? 'done' : ''}`}>2. Review</div>
            <div className={`wizard-step-pill ${step === 3 ? 'active' : ''}`}>3. Preview &amp; Apply</div>
          </div>

          {activeWizardId === 'clean-stale' && (
            <>
              {step === 1 && (
                <div className="stack-md">
                  <p className="text-sm">
                    Pick how long a Liked Song can sit unplayed before Soundcheck flags it for cleanup.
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
                  <div className="callout">
                    <span className="font-mono">{staleCandidates.length}</span> stale liked songs matched.
                  </div>
                </div>
              )}
              {step === 2 && (
                <div className="diff-list">
                  {staleCandidates.slice(0, 25).map((c) => (
                    <div key={c.track.id} className="diff-item">
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontWeight: 600 }}>{c.track.name}</div>
                        <div className="text-xs muted">{c.track.artistNames.join(', ')}</div>
                      </div>
                      <span className="badge">
                        {c.lastPlayedTs ? `Last ${formatRelativeDays(c.lastPlayedTs)}` : '0 plays'}
                      </span>
                    </div>
                  ))}
                  {staleCandidates.length === 0 && (
                    <div className="diff-item muted">No stale songs found for this threshold.</div>
                  )}
                </div>
              )}
              {step === 3 && (
                staleCandidates.length > 0 ? (
                  <div className="callout callout-ok">
                    <Sparkles size={18} />
                    <p className="text-sm">
                      Ready to open Dry-Run Diff Preview for <strong>{staleCandidates.length}</strong> stale tracks. Nothing changes until you confirm the diff, and a snapshot will be saved for 1-click Undo.
                    </p>
                  </div>
                ) : (
                  <div className="callout" data-testid="wizard-empty-step3">
                    <p className="text-sm muted">
                      No stale tracks matched this threshold. Go back to Step 1 to lower the inactivity window.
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
                    Soundcheck checks 3 layers: Exact URIs, identical recording ISRCs across Deluxe/Compilation releases, and fuzzy title+artist editions.
                  </p>
                  <div className="field">
                    <label className="field-label" htmlFor="wiz-dedupe-target">Choose Library or Playlist</label>
                    <select
                      id="wiz-dedupe-target"
                      className="select"
                      value={effectiveDedupeTarget}
                      onChange={(e) => setDedupeTarget(e.target.value)}
                    >
                      <option value="liked">Liked Songs ({library.likedTracks.length} tracks)</option>
                      {library.playlists
                        .filter((p) => !p.readOnly)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.items.length} items)
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="callout">
                    Detected <strong className="font-mono">{dupeMatches.length}</strong> duplicate entries.
                  </div>
                </div>
              )}
              {step === 2 && (
                <div className="diff-list">
                  {dupeMatches.map((m, i) => (
                    <div key={i} className="diff-item">
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontWeight: 600 }}>{m.title}</div>
                        <div className="text-xs muted">{m.artist} · {m.reason}</div>
                      </div>
                      <span className="badge badge-brass">{m.layer.toUpperCase()}</span>
                    </div>
                  ))}
                  {dupeMatches.length === 0 && (
                    <div className="diff-item muted">Clean! Zero duplicates detected here.</div>
                  )}
                </div>
              )}
              {step === 3 && (
                dupeMatches.length > 0 ? (
                  <div className="callout callout-ok">
                    <Sparkles size={18} />
                    <p className="text-sm">
                      Ready to preview removal of <strong>{dupeMatches.length}</strong> duplicates while preserving your earliest original copy.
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
                  <p className="text-sm">Choose which saved episodes in Your Episodes to sweep cleanly.</p>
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
                      Abandoned &lt;10% / &gt;90% ({podBuckets.abandoned.length})
                    </button>
                    <button
                      type="button"
                      className={`tab-btn ${podSweepKind === 'stale' ? 'active' : ''}`}
                      onClick={() => setPodSweepKind('stale')}
                    >
                      Stale &gt;6mo ({podBuckets.staleOver6Mo.length})
                    </button>
                  </div>
                </div>
              )}
              {step === 2 && (
                <div className="diff-list">
                  {podTargets.map((e) => (
                    <div key={e.id} className="diff-item">
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontWeight: 600 }}>{e.name}</div>
                        <div className="text-xs muted">{e.showName}</div>
                      </div>
                      <span className="badge badge-podcast">{Math.round(e.durationMs / 60_000)}m</span>
                    </div>
                  ))}
                  {podTargets.length === 0 && (
                    <div className="diff-item muted">No episodes in this sweep bucket.</div>
                  )}
                </div>
              )}
              {step === 3 && (
                podTargets.length > 0 ? (
                  <div className="callout callout-ok">
                    <Sparkles size={18} />
                    <p className="text-sm">
                      Ready to open Dry-Run Diff Preview to sweep <strong>{podTargets.length}</strong> podcast episodes with instant Undo protection.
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
                    <strong>{commuteResult.items.length}</strong> items using exact remaining resume times.
                  </div>
                </div>
              )}
              {step === 2 && (
                <div className="diff-list">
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
                      Ready to save this exact-fit <strong>{commuteResult.totalMinutes}-minute</strong> queue as a fresh playlist.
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
                  {SMART_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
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
                Soundcheck’s Share Studio prints crisp 2x PNG and SVG listening artifacts — Thermal Receipts, 6-Tier Icebergs, Vinyl Liner Notes, 3x3–5x5 Cover Grids, and Festival Posters — completely offline with zero CORS failures.
              </p>
              <div className="callout callout-ok">
                <Sparkles size={18} />
                <p className="text-sm">Click Continue to open the Share Studio with your current listening tape loaded.</p>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          {step > 1 && activeWizardId !== 'share-card' && (
            <button type="button" className="btn" onClick={() => setStep((s) => (s === 3 ? 2 : 1))}>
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
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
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
              {activeWizardId === 'share-card' ? 'Open Share Studio' : 'Open Dry-Run Preview'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
