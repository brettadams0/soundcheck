import { SpotifyLink } from '../components/SpotifyLink';
import { useStaleLikes } from '../utils/useStaleLikes';
import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  CopyCheck,
  Download,
  FolderPlus,
  GitCompare,
  ImagePlus,
  ListPlus,
  Pin,
  Plus,
  Shuffle,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import type { PlaylistItem, SmartRuleCondition } from '../types/domain';
import {
  auditArtistsAndAlbums,
  buildSonicBridge,
  detectPlaylistDuplicates,
  detectTrackDuplicates,
  diffPlaylists,
  evaluateSmartRules,
  exportPlaylistAsCsv,
  exportPlaylistAsMarkdown,
  findOrphanedLikes,
  findUnavailableItems,
  parseReimportUris,
  recommendPerfectFitMusic,
  splitPlaylistBuckets,
  trueShuffleWithArtistSpread,
  playlistSource,
} from '../engines/managementEngine';
import { SleeveArt } from '../components/SleeveArt';
import { downloadTextFile, formatDurationMs, formatRelativeDays } from '../utils/format';

type WorkbenchTab = 'curator' | 'cleanup' | 'recommend' | 'smart' | 'ops' | 'bridge';

export const WorkbenchPage: React.FC = () => {
  const {
    library,
    navigate,
    streams,
    analytics,
    dataMode,
    liveAnalyticsScope,
    loadPlaylistItems,
    uxMode,
    setUxMode,
    folders,
    pinnedPlaylistIds,
    createFolder,
    togglePlaylistInFolder,
    togglePinPlaylist,
    requestMutation,
    openEntity,
    pushToast,
  } = useSoundcheck();

  const sourceTracks = playlistSource(library);
  const [tab, setTab] = useState<WorkbenchTab>('curator');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>(
    () => library.playlists[0]?.id ?? '',
  );
  const [loadingPlId, setLoadingPlId] = useState<string | null>(null);
  const [activeFolderFilter, setActiveFolderFilter] = useState<string>('all');
  const [newFolderName, setNewFolderName] = useState('');
  const [playlistQuery, setPlaylistQuery] = useState('');
  const [shelfOpen, setShelfOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [sortBy, setSortBy] = useState<'custom' | 'title' | 'artist' | 'year' | 'duration'>('custom');
  const [reimportText, setReimportText] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Cleanup state
  const [staleMonths, setStaleMonths] = useState(12);
  const [dedupeScope, setDedupeScope] = useState<'liked' | 'playlist'>('playlist');

  // Smart Rule Builder state
  const [combinator, setCombinator] = useState<'AND' | 'OR'>('AND');
  const [conditions, setConditions] = useState<SmartRuleCondition[]>([
    { id: 'r1', field: 'durationSec', operator: 'lt', value: '240' },
  ]);
  const [smartName, setSmartName] = useState('Soundcheck Smart Mix');

  // Merge / Split / Diff state
  const [comparePlaylistId, setComparePlaylistId] = useState<string>(
    () => library.playlists[1]?.id ?? library.playlists[0]?.id ?? '',
  );
  const [splitMode, setSplitMode] = useState<'genre' | 'decade' | 'contentType'>('genre');

  // Sonic Bridge state
  const availableTracks = useMemo(
    () => sourceTracks.filter(t => t.isAvailable && !t.isLocal),
    [sourceTracks],
  );
  const [bridgeStartId, setBridgeStartId] = useState<string>(() => availableTracks[0]?.id ?? '');
  const [bridgeEndId, setBridgeEndId] = useState<string>(
    () => availableTracks[Math.min(40, availableTracks.length - 1)]?.id ?? '',
  );
  const [bridgeSteps, setBridgeSteps] = useState(8);

  const selectedPlaylist = useMemo(
    () => library.playlists.find((p) => p.id === selectedPlaylistId) ?? library.playlists[0] ?? null,
    [library.playlists, selectedPlaylistId],
  );
  const comparePlaylist = useMemo(
    () => library.playlists.find((p) => p.id === comparePlaylistId) ?? library.playlists[1] ?? null,
    [library.playlists, comparePlaylistId],
  );

  const visiblePlaylists = useMemo(() => {
    const base =
      activeFolderFilter === 'all'
        ? library.playlists
        : activeFolderFilter === 'pinned'
          ? library.playlists.filter((p) => pinnedPlaylistIds.includes(p.id))
          : library.playlists.filter((p) =>
              folders.find((f) => f.id === activeFolderFilter)?.playlistIds.includes(p.id),
            );
    return base.filter(pl => pl.name.toLowerCase().includes(playlistQuery.trim().toLowerCase())).sort((a, b) => {
      const pa = pinnedPlaylistIds.includes(a.id) ? 0 : 1;
      const pb = pinnedPlaylistIds.includes(b.id) ? 0 : 1;
      return pa - pb;
    });
  }, [activeFolderFilter, folders, library.playlists, pinnedPlaylistIds, playlistQuery]);

  const sortedItems = useMemo(() => {
    if (!selectedPlaylist) return [];
    const items = [...selectedPlaylist.items];
    if (sortBy === 'title') {
      items.sort((a, b) => (a.track?.name ?? a.episode?.name ?? '').localeCompare(b.track?.name ?? b.episode?.name ?? ''));
    } else if (sortBy === 'artist') {
      items.sort((a, b) =>
        (a.track?.artistNames[0] ?? a.episode?.showName ?? '').localeCompare(
          b.track?.artistNames[0] ?? b.episode?.showName ?? '',
        ),
      );
    } else if (sortBy === 'year') {
      items.sort((a, b) => (b.track?.releaseYear ?? Number(b.episode?.releaseDate.slice(0, 4) || 0)) - (a.track?.releaseYear ?? Number(a.episode?.releaseDate.slice(0, 4) || 0)));
    } else if (sortBy === 'duration') {
      items.sort(
        (a, b) =>
          (a.track?.durationMs ?? a.episode?.durationMs ?? 0) -
          (b.track?.durationMs ?? b.episode?.durationMs ?? 0),
      );
    }
    return items;
  }, [selectedPlaylist, sortBy]);

  // Derived analyses
  const { candidates: staleMatches, note: staleNote, blocked: staleBlocked } = useStaleLikes(staleMonths, tab === 'cleanup');
  const [protectedLikes, setProtectedLikes] = useState<Set<string>>(new Set());
  const staleLiked = staleMatches.filter(c => !protectedLikes.has(c.track.uri));
  const [includeEditions, setIncludeEditions] = useState(false);
  const matches = useMemo(() => {
    if (dedupeScope === 'liked') return detectTrackDuplicates(library.likedTracks);
    return selectedPlaylist ? detectPlaylistDuplicates(selectedPlaylist.items) : [];
  }, [dedupeScope, library.likedTracks, selectedPlaylist]);
  const unsafeDedupe = dataMode === 'live' && dedupeScope === 'playlist' &&
    selectedPlaylist?.items.some(item => item.isLocal || item.track?.isLocal || item.track?.isAvailable === false);
  const candidates = includeEditions ? matches : matches.filter(m => m.layer !== 'fuzzy');
  const [kept, setKept] = useState<Set<typeof matches[number]>>(new Set());
  const dupes = candidates.filter(match => !kept.has(match));
  const orphanedLikes = useMemo(
    () => findOrphanedLikes(library.likedTracks, library.playlists),
    [library.likedTracks, library.playlists],
  );
  const unavailable = useMemo(() => findUnavailableItems(library), [library]);
  const hygiene = useMemo(
    () => auditArtistsAndAlbums(library, streams, dataMode === 'live' ? Date.now() : undefined),
    [library, streams, dataMode],
  );
  // Spotify's API cannot add local files, so leave them out of new playlists instead of failing halfway.
  const copyable = (items: PlaylistItem[]) => {
    const kept = dataMode === 'live' ? items.filter(i => !i.isLocal && !i.track?.isLocal) : items;
    const left = items.length - kept.length;
    return { kept, warnings: left ? [`${left} local ${left === 1 ? 'file is' : 'files are'} left out. Spotify only adds local files in its own app.`] : [] };
  };
  const perfectFits = useMemo(
    () => (tab === 'recommend' && selectedPlaylist && !selectedPlaylist.itemsPending ? recommendPerfectFitMusic(selectedPlaylist, library, streams) : []),
    [tab, selectedPlaylist, library, streams],
  );

  const liveOnly = dataMode === 'live' && liveAnalyticsScope === 'live_api';
  const unsupportedSkip = liveOnly && conditions.some(c => c.field === 'skipRate');
  const invalidRule = conditions.some(c => {
    if (!c.value.trim()) return true;
    if (c.operator !== 'regex') return false;
    try { new RegExp(c.value); return false; } catch { return true; }
  });
  const smartMatches = useMemo(
    () => tab !== 'smart' || unsupportedSkip || invalidRule ? []
      : evaluateSmartRules(availableTracks, streams, { combinator, conditions, limit: 40 }),
    [availableTracks, streams, combinator, conditions, unsupportedSkip, invalidRule, tab],
  );

  const diffResult = useMemo(() => {
    if (!selectedPlaylist || !comparePlaylist || selectedPlaylist.itemsPending || comparePlaylist.itemsPending) return null;
    return diffPlaylists(selectedPlaylist, comparePlaylist);
  }, [selectedPlaylist, comparePlaylist]);

  const splitBuckets = useMemo(
    () => (selectedPlaylist ? splitPlaylistBuckets(selectedPlaylist, splitMode) : {}),
    [selectedPlaylist, splitMode],
  );

  const effectiveBridgeStartId = useMemo(
    () =>
      availableTracks.some((t) => t.id === bridgeStartId)
        ? bridgeStartId
        : (availableTracks[0]?.id ?? ''),
    [availableTracks, bridgeStartId],
  );
  const effectiveBridgeEndId = useMemo(
    () =>
      availableTracks.some((t) => t.id === bridgeEndId)
        ? bridgeEndId
        : (availableTracks[Math.min(40, Math.max(0, availableTracks.length - 1))]?.id ?? ''),
    [availableTracks, bridgeEndId],
  );

  const bridgePath = useMemo(() => {
    if (tab !== 'bridge') return [];
    const start = availableTracks.find((t) => t.id === effectiveBridgeStartId);
    const end = availableTracks.find((t) => t.id === effectiveBridgeEndId);
    if (!start || !end || start.id === end.id) return [];
    return buildSonicBridge(start, end, availableTracks, bridgeSteps);
  }, [tab, availableTracks, effectiveBridgeStartId, effectiveBridgeEndId, bridgeSteps]);

  // Actions — ALL write ops go through Dry-Run Diff Preview + Restore Snapshot
  const handleCreatePlaylist = () => {
    const name = newPlaylistName.trim();
    if (!name) return;
    requestMutation(
      {
        title: `Create Playlist "${name}"`,
        summary: 'Add a fresh editable playlist to your Spotify library.',
        targetName: name,
        warnings: [],
        actionType: 'create_playlist',
        diffs: [{ op: 'add', label: name, detail: 'New empty playlist' }],
      },
      async (backend) => {
        const created = await backend.createPlaylist({ name });
        setSelectedPlaylistId(created.id);
        setNewPlaylistName('');
      },
    );
  };

  const handleClonePlaylist = () => {
    if (!selectedPlaylist) return;
    const cloneName = `${selectedPlaylist.name} (Soundcheck Copy)`;
    requestMutation(
      {
        title: `Clone "${selectedPlaylist.name}"`,
        summary: `Create an editable personal copy with all ${selectedPlaylist.items.length} items.`,
        targetName: cloneName,
        warnings: [],
        actionType: 'clone_playlist',
        diffs: [
          {
            op: 'add',
            label: cloneName,
            detail: `Copies ${selectedPlaylist.items.length} items from ${selectedPlaylist.name}`,
          },
        ],
      },
      async (backend) => {
        const cloned = await backend.clonePlaylist(selectedPlaylist.id, cloneName);
        setSelectedPlaylistId(cloned.id);
      },
    );
  };

  const handleDeletePlaylist = () => {
    if (!selectedPlaylist) return;
    requestMutation(
      {
        title: `Delete / Unfollow "${selectedPlaylist.name}"`,
        summary: `Remove "${selectedPlaylist.name}" (${selectedPlaylist.items.length} items). Undo from Action History.`,
        targetName: selectedPlaylist.name,
        warnings: dataMode === 'live' ? ['Undo saves the playlist again. It cannot restore changed tracks or ownership.'] : [],
        actionType: 'delete_playlist',
        diffs: [
          {
            op: 'remove',
            label: selectedPlaylist.name,
            detail: `${selectedPlaylist.items.length} playlist items`,
            uri: selectedPlaylist.uri,
          },
        ],
      },
      async (backend) => {
        await backend.deletePlaylist(selectedPlaylist.id);
      },
    );
  };

  const handleTrueShuffle = () => {
    if (!selectedPlaylist || selectedPlaylist.readOnly) return;
    const shuffled = trueShuffleWithArtistSpread(selectedPlaylist.items);
    const uris = shuffled.map((i) => i.uri);
    requestMutation(
      {
        title: `Shuffle ("${selectedPlaylist.name}")`,
        summary: `Spread artists across ${uris.length} items.`,
        targetName: selectedPlaylist.name,
        warnings: dataMode === 'live' ? ['Spotify will rewrite the playlist. Added dates and contributor names may change.'] : [],
        actionType: 'shuffle_playlist',
        diffs: shuffled.map((item, idx) => ({
          op: 'move',
          label: `#${idx + 1} ${item.track?.name ?? item.episode?.name ?? item.uri}`,
          detail: item.track?.artistNames[0] ?? item.episode?.showName ?? '',
        })),
      },
      async (backend) => {
        await backend.replacePlaylistItems(selectedPlaylist.id, uris);
        setSortBy('custom');
      },
    );
  };

  const handleApplySortedOrder = () => {
    if (!selectedPlaylist || selectedPlaylist.readOnly || sortBy === 'custom') return;
    const uris = sortedItems.map((i) => i.uri);
    requestMutation(
      {
        title: `Apply "${sortBy}" Order to "${selectedPlaylist.name}"`,
        summary: `Persist sorted order of ${uris.length} items.`,
        targetName: selectedPlaylist.name,
        warnings: dataMode === 'live' ? ['Spotify will rewrite the playlist. Added dates and contributor names may change.'] : [],
        actionType: 'sort_playlist',
        diffs: sortedItems.map((item, i) => ({
          op: 'move',
          label: `#${i + 1} ${item.track?.name ?? item.episode?.name ?? item.uri}`,
          detail: `Sorted by ${sortBy}`,
        })),
      },
      async (backend) => {
        await backend.replacePlaylistItems(selectedPlaylist.id, uris);
        setSortBy('custom');
      },
    );
  };

  const handleMoveItem = (fromIdx: number, toIdx: number) => {
    if (!selectedPlaylist || selectedPlaylist.readOnly || fromIdx === toIdx) return;
    if (toIdx < 0 || toIdx >= selectedPlaylist.items.length) return;
    const item = selectedPlaylist.items[fromIdx];
    if (!item) return;
    requestMutation(
      {
        title: `Reorder Item in "${selectedPlaylist.name}"`,
        summary: `Move "${item.track?.name ?? item.episode?.name}" from #${fromIdx + 1} to #${toIdx + 1}.`,
        targetName: selectedPlaylist.name,
        warnings: [],
        actionType: 'reorder_item',
        diffs: [
          {
            op: 'move',
            label: item.track?.name ?? item.episode?.name ?? item.uri,
            detail: `Position #${fromIdx + 1} → #${toIdx + 1}`,
          },
        ],
      },
      async (backend) => {
        const insertBefore = toIdx > fromIdx ? toIdx + 1 : toIdx;
        await backend.reorderPlaylistItems(selectedPlaylist.id, fromIdx, insertBefore, 1);
      },
    );
  };

  const handleUploadCover = (file: File | null) => {
    if (!file || !selectedPlaylist || selectedPlaylist.readOnly) return;
    if (file.type !== 'image/jpeg' || file.size > 256 * 1024) {
      pushToast('Choose a JPEG no larger than 256 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const base64Body = dataUrl.split(',')[1] ?? dataUrl;
      const approxKb = Math.round(((base64Body.length * 3) / 4) / 1024);
      if (approxKb > 256) {
        pushToast(`Image is ${approxKb} KB — Spotify requires JPEG under 256 KB.`);
        return;
      }
      requestMutation(
        {
          title: `Upload Cover for "${selectedPlaylist.name}"`,
          summary: `Attach ${approxKb} KB cover artwork (validated <256 KB Spotify spec).`,
          targetName: selectedPlaylist.name,
          warnings: dataMode === 'live' ? ['Replacing artwork cannot be undone.'] : [],
          actionType: 'upload_cover',
          diffs: [{ op: 'update', label: file.name, detail: `${approxKb} KB image` }],
        },
        async (backend) => {
          await backend.uploadPlaylistCover(selectedPlaylist.id, dataUrl);
        },
      );
    };
    reader.readAsDataURL(file);
  };

  const handleReimport = () => {
    if (!selectedPlaylist || selectedPlaylist.readOnly) return;
    const uris = parseReimportUris(reimportText);
    if (dataMode === 'live' && uris.some(uri => !/^spotify:(track|episode):[a-zA-Z0-9]{22}$/.test(uri))) {
      pushToast('One or more Spotify IDs are incomplete. Check the pasted items and try again.');
      return;
    }
    if (uris.length === 0) {
      pushToast('No Spotify track or episode URIs detected in the pasted text.');
      return;
    }
    requestMutation(
      {
        title: `Re-Import ${uris.length} Items into "${selectedPlaylist.name}"`,
        summary: `Append ${uris.length} parsed URIs from CSV/JSON/text.`,
        targetName: selectedPlaylist.name,
        warnings: [],
        actionType: 'reimport_items',
        diffs: uris.map((u) => ({ op: 'add', label: u, detail: 'Parsed Spotify URI', uri: u })),
      },
      async (backend) => {
        await backend.addPlaylistItems(selectedPlaylist.id, uris);
        setReimportText('');
      },
    );
  };

  const selectedHealth = selectedPlaylist
    ? analytics.playlistHealth.find((h) => h.playlistId === selectedPlaylist.id)
    : null;

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div>
          <h1 className="page-title">Music &amp; Playlist Workbench</h1>
          {uxMode === 'guided' ? (
            <p className="page-subtitle" data-testid="guided-hint">Pick a playlist, then choose a tool. You can review each change before saving it.</p>
          ) : (
            <div className="power-tools" data-testid="power-tools">
              <strong>Power</strong>
              <button type="button" className="btn btn-sm" onClick={() => { setTab('cleanup'); setDedupeScope('liked') }}>{'Check likes'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { setTab('ops') }}>{'Compare lists'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { setTab('smart') }}>{'Rule editor'}</button>
            </div>
          )}
        </div>
        <div className="page-actions">
          <div className="tabs" role="tablist" aria-label="Workbench sections">
            <button type="button" role="tab" aria-selected={tab === 'curator'} className={`tab-btn ${tab === 'curator' ? 'active' : ''}`} onClick={() => setTab('curator')} data-testid="wb-tab-curator">
              Edit tracks
            </button>
            <button type="button" role="tab" aria-selected={tab === 'cleanup'} className={`tab-btn ${tab === 'cleanup' ? 'active' : ''}`} onClick={() => setTab('cleanup')} data-testid="wb-tab-cleanup">
              Cleanup
            </button>
            <button type="button" role="tab" aria-selected={tab === 'recommend'} className={`tab-btn ${tab === 'recommend' ? 'active' : ''}`} onClick={() => setTab('recommend')} data-testid="wb-tab-recommend">
              Suggestions
            </button>
            <button type="button" role="tab" aria-selected={tab === 'smart'} className={`tab-btn ${tab === 'smart' ? 'active' : ''}`} onClick={() => setTab('smart')} data-testid="wb-tab-smart">
              Rules
            </button>
            <button type="button" role="tab" aria-selected={tab === 'ops'} className={`tab-btn ${tab === 'ops' ? 'active' : ''}`} onClick={() => setTab('ops')} data-testid="wb-tab-ops">
              Merge &amp; split
            </button>
            <button type="button" role="tab" aria-selected={tab === 'bridge'} className={`tab-btn ${tab === 'bridge' ? 'active' : ''}`} onClick={() => setTab('bridge')} data-testid="wb-tab-bridge">
              Sonic Bridge
            </button>
          </div>
        </div>
      </header>

      <div className="grid-sidebar" data-tool={tab}>
        {tab === 'curator' && <button className="btn mobile-shelf-toggle" type="button"
          aria-controls="playlist-shelf" aria-expanded={shelfOpen || !library.playlists.length}
          disabled={!library.playlists.length} onClick={() => setShelfOpen(!shelfOpen)}>
          {shelfOpen ? 'Hide playlist shelf' : 'Folders, search & new playlist'}
        </button>}
        {tab !== 'smart' && tab !== 'bridge' && !!library.playlists.length && (
          <label className="mobile-playlist field-label">Active playlist
            <select className="select" value={selectedPlaylist?.id} onChange={e => {
              const id = e.target.value;
              setSelectedPlaylistId(id);
              if (library.playlists.find(p => p.id === id)?.itemsPending) void loadPlaylistItems(id);
            }}>
              {library.playlists.map(pl => <option key={pl.id} value={pl.id}>{pl.name}</option>)}
            </select>
          </label>
        )}
        {/* Left Sidebar: Virtual Folders, Pinning & Playlist Shelf */}
        <aside id="playlist-shelf" data-expanded={shelfOpen || !library.playlists.length} className="card stack-md" aria-label="Playlist shelf and folders">
          <div className="stack-sm">
            <div className="section-label">Playlist folders</div>
            <div className="row-wrap">
              <button
                type="button"
                className={`btn btn-sm ${activeFolderFilter === 'all' ? 'btn-ink' : ''}`}
                onClick={() => setActiveFolderFilter('all')}
              >
                All ({library.playlists.length})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${activeFolderFilter === 'pinned' ? 'btn-ink' : ''}`}
                onClick={() => setActiveFolderFilter('pinned')}
              >
                Pinned ({pinnedPlaylistIds.length})
              </button>
              {folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`btn btn-sm ${activeFolderFilter === f.id ? 'btn-ink' : ''}`}
                  onClick={() => setActiveFolderFilter(f.id)}
                >
                  {f.name}
                </button>
              ))}
            </div>
            <div className="row">
              <input
                type="text"
                className="input"
                placeholder="New virtual folder…"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newFolderName.trim()) {
                    e.preventDefault();
                    createFolder(newFolderName);
                    setNewFolderName('');
                  }
                }}
                aria-label="New virtual folder name"
              />
              <button
                type="button"
                className="btn btn-icon"
                aria-label="Create folder"
                data-testid="create-folder-btn"
                onClick={() => {
                  createFolder(newFolderName);
                  setNewFolderName('');
                }}
              >
                <FolderPlus size={15} />
              </button>
            </div>
          </div>

          <div className="stack-sm">
            <div className="section-label">Create Playlist</div>
            <div className="row">
              <input
                type="text"
                className="input"
                placeholder="New playlist title…"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newPlaylistName.trim()) {
                    e.preventDefault();
                    handleCreatePlaylist();
                  }
                }}
                aria-label="New playlist title"
              />
              <button
                type="button"
                className="btn btn-primary btn-icon"
                aria-label="Create new playlist"
                onClick={handleCreatePlaylist}
                disabled={!newPlaylistName.trim()} data-testid="create-playlist-btn"
              >
                <Plus size={15} />
              </button>
            </div>
          </div>

          <input type="search" aria-label="Search playlists" className="input" value={playlistQuery}
            placeholder="Search playlists" onChange={event => setPlaylistQuery(event.target.value)} />
          {!visiblePlaylists.length && <p className="text-sm muted" role="status">{playlistQuery.trim() ? 'No playlists match your search.' : 'No playlists in this selection.'}</p>}
          <div className="data-list" style={{ maxHeight: 'var(--shelf-height, 460px)', overflowY: 'auto' }}>
            {visiblePlaylists.map((pl) => {
              const health = analytics.playlistHealth.find((h) => h.playlistId === pl.id);
              const isSelected = selectedPlaylist?.id === pl.id;
              const isPinned = pinnedPlaylistIds.includes(pl.id);
              const selectThisPlaylist = () => {
                setSelectedPlaylistId(pl.id);
                if (window.matchMedia('(max-width: 640px)').matches) {
                  document.getElementById('workbench-panel')?.scrollIntoView({ block: 'start' });
                }
                if (dataMode === 'live' && pl.itemsPending) {
                  setLoadingPlId(pl.id);
                  void loadPlaylistItems(pl.id).finally(() => setLoadingPlId(null));
                }
              };
              return (
                <div
                  key={pl.id}
                  className="data-row interactive"
                  style={{
                    background: isSelected ? 'var(--bg-surface-sunk)' : undefined,
                    borderRadius: 6,
                  }}
                  onClick={selectThisPlaylist}
                  data-testid={`playlist-item-${pl.id}`}
                >
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      className="entity-link truncate text-sm"
                      style={{ maxWidth: '100%', fontWeight: isSelected ? 700 : 500 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        selectThisPlaylist();
                      }}
                    >
                      {pl.name}
                    </button>
                    <div className="text-xs muted">
                      {pl.itemsPending ? (loadingPlId === pl.id ? 'Loading…' : 'Select to load tracks') :
                        <>{pl.items.length} items · {pl.readOnly ? 'Read-Only' : `Health ${health?.score ?? 100}`}</>}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={isPinned ? `Unpin ${pl.name}` : `Pin ${pl.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePinPlaylist(pl.id);
                    }}
                  >
                    <Pin size={13} style={{ color: isPinned ? 'var(--accent-brass)' : 'var(--ink-muted)' }} />
                  </button>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Main Workbench Panel */}
        <div id="workbench-panel" className="stack-md min-w-0" key={tab}>
          {selectedPlaylist?.itemsPending && !['smart', 'bridge'].includes(tab) && (
            <div className="callout">
              <div>
                <p>{selectedPlaylist.name} {selectedPlaylist.itemCount != null && <>({selectedPlaylist.itemCount.toLocaleString()} items)</>} {selectedPlaylist.readOnly ? 'is read-only. Spotify may restrict access to its tracks.' : 'needs to load before editing.'}</p>
                <button className="range-link" disabled={!!loadingPlId} onClick={() => {
                  setLoadingPlId(selectedPlaylist.id);
                  void loadPlaylistItems(selectedPlaylist.id).finally(() => setLoadingPlId(null));
                }}>{loadingPlId ? 'Loading…' : 'Load tracks'}</button>
              </div>
            </div>
          )}
          {!selectedPlaylist && ['curator', 'recommend', 'ops'].includes(tab) && (
            <div className="card stack-sm">
              <h2 className="card-title">No playlists yet</h2>
              <p>{dataMode === 'live' ? 'Create your first playlist here.'
                : 'Create a playlist here or import your Spotify account data with playlist files. Streaming history only includes plays.'}</p>
            </div>
          )}
          {tab === 'curator' && selectedPlaylist && !selectedPlaylist.itemsPending && (
            <section className="card stack-md">
              <div className="row-between" style={{ flexWrap: 'wrap' }}>
                <div className="row min-w-0">
                  <SleeveArt
                    seed={selectedPlaylist.id}
                    label={selectedPlaylist.name}
                    imageUrl={selectedPlaylist.coverDataUrl}
                    size={58}
                  />
                  <div className="min-w-0">
                    <div className="row-wrap">
                      <span className="section-label">Active Playlist</span>
                      {selectedPlaylist.readOnly && <span className="badge badge-warn">Read-Only</span>}
                      {selectedHealth && (
                        <span className={`badge ${selectedHealth.score >= 80 ? 'badge-ok' : 'badge-warn'}`}>
                          Health {selectedHealth.score}/100
                        </span>
                      )}
                    </div>
                    <h2 className="card-title truncate">{selectedPlaylist.name}</h2>
                    <p className="card-subtitle">{selectedPlaylist.description}</p>
                  </div>
                </div>

                <div className="row-wrap">
                  <button type="button" className="btn btn-sm" onClick={handleClonePlaylist} data-testid="clone-playlist-btn">
                    <Copy size={14} />
                    Clone
                  </button>
                  {!selectedPlaylist.readOnly && (
                    <>
                      <button type="button" className="btn btn-sm btn-primary" onClick={handleTrueShuffle} disabled={selectedPlaylist.items.length < 2} data-testid="true-shuffle-btn">
                        <Shuffle size={14} />
                        Shuffle · Spread artists
                      </button>
                      <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                        <ImagePlus size={14} />
                        Cover · JPEG
                        <input
                          type="file"
                          accept="image/jpeg"
                          className="sr-only"
                          onChange={(e) => {
                            handleUploadCover(e.target.files?.[0] ?? null);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button type="button" className="btn btn-sm btn-danger" onClick={handleDeletePlaylist}>
                        <Trash2 size={14} />
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </div>

              {selectedPlaylist.readOnly && (
                <div className="callout callout-warn">
                  <p className="text-sm">
                    <strong>Read-Only Playlist:</strong> Owned by {selectedPlaylist.ownerName}. Click <strong>Clone</strong> above to create an editable personal copy.
                  </p>
                </div>
              )}

              {folders.length > 0 && (
                <div className="row-wrap" role="group" aria-label="Assign playlist to virtual folders">
                  <span className="text-xs muted">Folders:</span>
                  {folders.map((folder) => {
                    const inFolder = folder.playlistIds.includes(selectedPlaylist.id);
                    return (
                      <button
                        key={folder.id}
                        type="button"
                        className={`btn btn-sm ${inFolder ? 'btn-ink' : ''}`}
                        aria-pressed={inFolder}
                        data-testid={`assign-folder-${folder.id}`}
                        onClick={() => togglePlaylistInFolder(folder.id, selectedPlaylist.id)}
                      >
                        {inFolder ? '✓ ' : '+ '}
                        {folder.name}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Multi-sort + Export controls */}
              <div className="row-between" style={{ flexWrap: 'wrap' }}>
                <div className="row-wrap">
                  <label className="text-xs muted" htmlFor="wb-sort">Sort view:</label>
                  <select
                    id="wb-sort"
                    className="select input-inline"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  >
                    <option value="custom">Custom Order</option>
                    <option value="title">Title (A–Z)</option>
                    <option value="artist">Artist / Show</option>
                    <option value="year">Release Year</option>
                    <option value="duration">Duration</option>
                  </select>
                  {sortBy !== 'custom' && !selectedPlaylist.readOnly && (
                    <button type="button" className="btn btn-sm btn-ink" data-testid="save-order-btn" onClick={handleApplySortedOrder}>
                      Save order
                    </button>
                  )}
                </div>

                <div className="row-wrap">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      downloadTextFile(
                        `${selectedPlaylist.name.toLowerCase().replace(/\s+/g, '-')}.csv`,
                        exportPlaylistAsCsv(selectedPlaylist),
                        'text/csv;charset=utf-8',
                      )
                    }
                  >
                    <Download size={13} />
                    CSV
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      downloadTextFile(
                        `${selectedPlaylist.name.toLowerCase().replace(/\s+/g, '-')}.json`,
                        JSON.stringify(selectedPlaylist, null, 2),
                        'application/json',
                      )
                    }
                  >
                    <Download size={13} />
                    JSON
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      downloadTextFile(
                        `${selectedPlaylist.name.toLowerCase().replace(/\s+/g, '-')}.md`,
                        exportPlaylistAsMarkdown(selectedPlaylist),
                        'text/markdown',
                      )
                    }
                  >
                    <Download size={13} />
                    Markdown
                  </button>
                </div>
              </div>

              {/* Track / Episode list with drag & keyboard reorder */}
              <div className="data-list">
                {loadingPlId === selectedPlaylist.id && sortedItems.length === 0 && (
                  <p className="text-sm muted" style={{ padding: '12px 4px' }}>Loading playlist tracks from Spotify…</p>
                )}
                {sortedItems.map((item, idx) => {
                  const title = item.track?.name ?? item.episode?.name ?? item.uri;
                  const sub = item.track
                    ? `${item.track.artistNames.join(', ')} · ${item.track.albumName} ${item.track.releaseYear ? '(' + item.track.releaseYear + ')' : ''}`
                    : item.episode
                      ? `${item.episode.showName} · Podcast Episode`
                      : 'Local / Unknown';
                  const dur = item.track?.durationMs ?? item.episode?.durationMs ?? 0;
                  const artUrl = item.track?.imageUrl ?? item.episode?.imageUrl;
                  return (
                    <div
                      key={`${item.uid}_${idx}`}
                      className="data-row curator-item-row"
                      draggable={!selectedPlaylist.readOnly && sortBy === 'custom'}
                      onDragStart={() => setDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIdx !== null && dragIdx !== idx) {
                          handleMoveItem(dragIdx, idx);
                        }
                        setDragIdx(null);
                      }}
                    >
                      <div className="row min-w-0 flex-1 curator-item-main">
                        <span className="rank-num">{idx + 1}</span>
                        <SleeveArt
                          seed={item.track?.id ?? item.episode?.id ?? item.uri}
                          label={title}
                          imageUrl={artUrl}
                          kind={item.itemType === 'episode' ? 'podcast' : 'music'}
                          size={36}
                        />
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            className="entity-link truncate"
                            style={{ maxWidth: '100%' }}
                            onClick={() =>
                              openEntity({
                                type: item.itemType === 'episode' ? 'episode' : 'track',
                                id: item.track?.id ?? item.episode?.id ?? item.uri,
                              })
                            }
                          >
                            {title}
                          </button>
                          <div className="truncate text-xs muted">{sub}</div>
                        </div>
                      </div>

                      <div className="row curator-item-actions">
                        {item.isLocal && <span className="badge">Local File</span>}
                        {item.track && !item.track.isAvailable && (
                          <span className="badge badge-danger">Unavailable</span>
                        )}
                        <span className="font-mono text-xs muted" style={{ whiteSpace: 'nowrap' }}>
                          {formatDurationMs(dur)}
                        </span>
                        <SpotifyLink uri={item.uri} title={`${title} by ${sub} (track ${idx + 1})`} />
                        {!selectedPlaylist.readOnly && sortBy === 'custom' && (
                          <>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon"
                              aria-label={`Move ${title} up`}
                              disabled={idx === 0}
                              onClick={() => handleMoveItem(idx, idx - 1)}
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon"
                              aria-label={`Move ${title} down`}
                              disabled={idx === sortedItems.length - 1}
                              onClick={() => handleMoveItem(idx, idx + 1)}
                            >
                              <ArrowDown size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Power Mode / Raw URI Re-import box */}
              {!selectedPlaylist.readOnly &&
                (uxMode === 'power' ? (
                  <div className="card card-compact stack-sm" style={{ background: 'var(--bg-canvas)' }} data-testid="reimport-panel">
                    <div className="section-label">Append items in order · Repeated links are kept</div>
                    <div className="row">
                      <input
                        type="text"
                        className="input font-mono text-xs"
                        aria-label="Playlist items to import"
                        placeholder="Paste links, CSV, JSON or Spotify URIs"
                        value={reimportText}
                        onChange={(e) => setReimportText(e.target.value)}
                      />
                      <button type="button" className="btn btn-sm" onClick={handleReimport}>
                        <Upload size={13} />
                        Re-Import
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="callout row-between row-wrap" data-testid="guided-reimport-prompt">
                    <span className="text-xs muted">
                      Want to bulk-paste raw CSV, JSON, or Spotify URIs? Switch to Power Mode for advanced tools.
                    </span>
                    <button type="button" className="btn btn-sm" onClick={() => setUxMode('power')}>
                      <Sliders size={13} />
                      Switch to Power Mode
                    </button>
                  </div>
                ))}
            </section>
          )}

          {tab === 'cleanup' && (
            <div className="stack-md">
              {/* Find duplicates */}
              <section className="card stack-md">
                <div className="row-between" style={{ flexWrap: 'wrap' }}>
                  <div>
                    <div className="section-label">Match by Spotify ID, recording code or similar title</div>
                    <h2 className="card-title">Find duplicates</h2>
                  </div>
                  <div className="row-wrap">
                    <div className="tabs">
                      <button
                        type="button"
                        className={`tab-btn ${dedupeScope === 'playlist' ? 'active' : ''}`}
                        onClick={() => setDedupeScope('playlist')}
                      >
                        Active Playlist
                      </button>
                      <button
                        type="button"
                        className={`tab-btn ${dedupeScope === 'liked' ? 'active' : ''}`}
                        onClick={() => setDedupeScope('liked')}
                      >
                        Liked Songs
                      </button>
                    </div>
                    {candidates.length > 0 && (
                      dedupeScope === 'playlist' && selectedPlaylist?.readOnly ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={handleClonePlaylist}
                          data-testid="dedupe-clone-ro-btn"
                        >
                          <Copy size={14} />
                          Clone to Deduplicate
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={unsafeDedupe || !dupes.length}
                          data-testid="dedupe-remove-btn"
                          onClick={() => {
                            if (dedupeScope === 'liked') {
                              const uris = dupes.map((d) => d.removeUri);
                              requestMutation(
                                {
                                  title: 'Deduplicate Liked Songs',
                                  summary: `Remove ${uris.length} duplicate recordings.`,
                                  targetName: 'Liked Songs',
                                  warnings: [],
                                  actionType: 'dedupe_liked',
                                  diffs: dupes.map((d) => ({
                                    op: 'remove',
                                    label: `${d.title} — ${d.artist}`,
                                    detail: `[${d.layer.toUpperCase()}] ${d.reason}`,
                                    uri: d.removeUri,
                                  })),
                                },
                                async (backend) => {
                                  await backend.removeTracks(uris);
                                },
                              );
                            } else if (selectedPlaylist && !selectedPlaylist.readOnly) {
                              const uris = dupes.map((d) => d.removeUri);
                              const positions = dupes.map((d) => d.removeIndex);
                              requestMutation(
                                {
                                  title: `Deduplicate "${selectedPlaylist.name}"`,
                                  summary: `Remove ${positions.length} duplicate entries in-place.`,
                                  targetName: selectedPlaylist.name,
                                  warnings: dataMode === 'live' ? ['Spotify will rewrite the playlist. Added dates and contributor names may change.'] : [],
                                  actionType: 'dedupe_playlist',
                                  diffs: dupes.map((d) => ({
                                    op: 'remove',
                                    label: `${d.title} — ${d.artist}`,
                                    detail: `[${d.layer.toUpperCase()}] #${d.removeIndex + 1} · ${d.reason}`,
                                    uri: d.removeUri,
                                  })),
                                },
                                async (backend) => {
                                  await backend.removePlaylistItems(selectedPlaylist.id, uris, positions);
                                },
                              );
                            }
                          }}
                        >
                          <CopyCheck size={14} />
                          Review {dupes.length} repeats
                        </button>
                      )
                    )}
                  </div>
                </div>
                <label className="row text-sm">
                    <input type="checkbox" checked={includeEditions} onChange={e => setIncludeEditions(e.target.checked)} />
                    Include possible editions by title and artist ({matches.filter(m => m.layer === 'fuzzy').length})
                  </label>
                {unsafeDedupe && <p>Spotify cannot restore every item in this playlist. Choose another playlist.</p>}
                {dedupeScope === 'playlist' && selectedPlaylist?.readOnly && (
                  <div className="callout callout-warn">
                    <p className="text-xs">
                      <strong>{selectedPlaylist.name}</strong> is read-only (owned by {selectedPlaylist.ownerName}). Clone it first to edit or remove duplicates.
                    </p>
                  </div>
                )}
                {!!candidates.length && <div className="row-wrap">
                  <strong className="text-sm" role="status">{dupes.length} of {candidates.length} marked for removal</strong>
                  <button type="button" className="range-link" onClick={() => setKept(new Set())}>Select all</button>
                  <button type="button" className="range-link" onClick={() => setKept(new Set(candidates))}>Clear selection</button>
                </div>}
                <div className="data-list review-choices">
                  {candidates.map(d => (
                    <label key={d.removeIndex} className="data-row">
                      <input type="checkbox" checked={!kept.has(d)} onChange={() => setKept(prev => {
                        const next = new Set(prev);
                        if (next.has(d)) next.delete(d);
                        else next.add(d);
                        return next;
                      })} />
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontWeight: 600 }}>{d.title}</div>
                        <div className="text-xs muted">#{d.removeIndex + 1} · {d.artist} · {d.reason} · Matches #{d.keepIndex + 1}</div>
                      </div>
                      <span className="badge badge-brass">{d.layer.toUpperCase()}</span>
                    </label>
                  ))}
                  {candidates.length === 0 && (
                    <p className="text-sm muted">{dedupeScope === 'playlist' && (!selectedPlaylist || selectedPlaylist.itemsPending)
                      ? 'Choose a playlist with loaded tracks to check for duplicates.'
                      : 'No duplicates found.'}</p>
                  )}
                </div>
              </section>

              {/* Stale Liked Songs Pruner */}
              <section className="card stack-md">
                <div className="row-between" style={{ flexWrap: 'wrap' }}>
                  <div>
                    <div className="section-label">Liked Songs</div>
                    <h2 className="card-title">Review old likes</h2>
                  </div>
                  <div className="row-wrap">
                    <label className="text-xs font-mono" htmlFor="stale-slider">
                      Unplayed &gt;{staleMonths}mo ({staleLiked.length})
                    </label>
                    <input
                      id="stale-slider"
                      type="range"
                      min={6}
                      max={36}
                      step={3}
                      value={staleMonths}
                      onChange={(e) => setStaleMonths(Number(e.target.value))}
                      className="range-input"
                    />
                    {staleLiked.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() =>
                          requestMutation(
                            {
                              title: `Prune ${staleLiked.length} Stale Liked Songs`,
                              summary: `Remove tracks untouched for over ${staleMonths} months.`,
                              targetName: 'Liked Songs',
                              warnings: [staleNote],
                              actionType: 'prune_stale',
                              diffs: staleLiked.map((c) => ({
                                op: 'remove',
                                label: `${c.track.name} — ${c.track.artistNames[0]}`,
                                detail: c.lastPlayedTs ? `Last played ${formatRelativeDays(c.lastPlayedTs)}` : '0 plays logged',
                                uri: c.track.uri,
                              })),
                            },
                            async (backend) => {
                              await backend.removeTracks(staleLiked.map((c) => c.track.uri));
                            },
                          )
                        }
                      >
                        Review {staleLiked.length} songs
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-sm muted">{staleNote}</p>
                {staleBlocked && dataMode !== 'sample' &&
                  <button className="range-link" onClick={() => navigate('/data')}>How to import history</button>}
                {staleMatches.length > 0 && <>
                  <div className="row-wrap">
                    <button className="range-link" onClick={() => setProtectedLikes(new Set())}>Select all old likes</button>
                    <button className="range-link" onClick={() => setProtectedLikes(new Set(staleMatches.map(c => c.track.uri)))}>Clear old likes selection</button>
                  </div>
                  <div className="diff-list review-choices">
                    {staleMatches.map(({ track, lastPlayedTs }) => (
                      <label className="diff-item" key={track.uri}>
                        <input type="checkbox" checked={!protectedLikes.has(track.uri)} onChange={() => setProtectedLikes(prev => {
                          const next = new Set(prev);
                          if (next.has(track.uri)) next.delete(track.uri);
                          else next.add(track.uri);
                          return next;
                        })} />
                        <span>{track.name}<span className="muted">{track.artistNames.join(', ')} · {lastPlayedTs ? formatRelativeDays(lastPlayedTs) : 'No play in this archive'}</span></span>
                      </label>
                    ))}
                  </div>
                </>}
              </section>

              {/* Orphaned Likes, Unavailable Tracks, Dormant Artists & Albums */}
              <div className="grid-2">
                <section className="card stack-md">
                  <div className="row-between">
                    <div>
                      <div className="section-label">Shelf Sweeper</div>
                      <h3 className="card-title">Orphaned &amp; Unavailable</h3>
                    </div>
                  </div>
                  <div className="callout">
                    <div className="stack-sm flex-1">
                      <strong>{orphanedLikes.length} likes outside loaded playlists</strong>
                      <span className="text-xs muted">Unloaded playlists may already contain these songs.</span>
                    </div>
                    {orphanedLikes.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          requestMutation(
                            {
                              title: 'Collect Orphaned Likes into Playlist',
                              summary: `Bundle ${orphanedLikes.slice(0, 40).length} orphaned liked songs into an inbox playlist.`,
                              targetName: 'Orphaned Likes Inbox',
                              warnings: [],
                              actionType: 'bundle_orphans',
                              diffs: orphanedLikes.slice(0, 40).map((t) => ({
                                op: 'add',
                                label: `${t.name} — ${t.artistNames[0]}`,
                                detail: t.albumName,
                                uri: t.uri,
                              })),
                            },
                            async (backend) => {
                              const pl = await backend.createPlaylist({ name: 'Orphaned Likes Inbox' });
                              await backend.addPlaylistItems(pl.id, orphanedLikes.slice(0, 40).map((t) => t.uri));
                            },
                          )
                        }
                      >
                        Bundle
                      </button>
                    )}
                  </div>

                  <div className="callout callout-danger">
                    <div className="stack-sm flex-1">
                      <strong>{unavailable.likedUnavailable.length} Unavailable Liked Cuts</strong>
                      <span className="text-xs muted">
                        {dataMode === 'export' ? 'Your export does not say which songs Spotify still plays.'
                          : dataMode === 'live' ? 'Only songs Spotify marks as unavailable. It does not mark every one.'
                            : 'Songs Spotify no longer plays in this library.'}
                      </span>
                    </div>
                    {unavailable.likedUnavailable.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() =>
                          requestMutation(
                            {
                              title: 'Sweep Unavailable Liked Tracks',
                              summary: `Remove ${unavailable.likedUnavailable.length} unplayable tracks from Liked Songs.`,
                              targetName: 'Liked Songs',
                              warnings: [],
                              actionType: 'sweep_unavailable',
                              diffs: unavailable.likedUnavailable.map((t) => ({
                                op: 'remove',
                                label: `${t.name} — ${t.artistNames[0]}`,
                                detail: 'Unavailable / region-locked',
                                uri: t.uri,
                              })),
                            },
                            async (backend) => {
                              await backend.removeTracks(unavailable.likedUnavailable.map((t) => t.uri));
                            },
                          )
                        }
                      >
                        Sweep
                      </button>
                    )}
                  </div>
                </section>

                <section className="card stack-md">
                  <div>
                    <div className="section-label">Listening coverage</div>
                    <h3 className="card-title">Followed Artists &amp; Saved Albums</h3>
                  </div>
                  <p className="text-sm muted" data-testid="hygiene-note">
                    {hygiene.artistsChecked && hygiene.albumsChecked
                      ? 'Plays are matched by name. Guest appearances and plays outside this history are not counted.'
                      : `This needs at least 12 months of Extended Streaming History${dataMode === 'live' ? ' that ends within the last 30 days' : ''}. A shorter history makes nearly everything look unplayed.`}
                  </p>
                  <div className="callout">
                    <div className="stack-sm flex-1">
                      <strong>{hygiene.artistsChecked ? `${hygiene.unplayedArtists.length} followed artists absent from this history` : 'Followed artists not checked'}</strong>
                      {hygiene.artistsChecked && <span className="text-xs muted">
                        {hygiene.unplayedArtists.map((a) => a.name).join(', ') || 'No unmatched artists.'}
                      </span>}
                    </div>
                    {hygiene.unplayedArtists.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          requestMutation(
                            {
                              title: 'Unfollow Dormant Artists',
                              summary: `Unfollow ${hygiene.unplayedArtists.length} artists with no play in this history.`,
                              targetName: 'Followed Artists',
                              warnings: ['Check this list. Plays outside this history and guest appearances are not counted.'],
                              actionType: 'unfollow_artists',
                              diffs: hygiene.unplayedArtists.map((a) => ({
                                op: 'remove',
                                label: a.name,
                                detail: '0 plays logged',
                                uri: a.uri,
                              })),
                            },
                            async (backend) => {
                              await backend.unfollowArtists(hygiene.unplayedArtists.map((a) => a.uri));
                            },
                          )
                        }
                      >
                        Unfollow
                      </button>
                    )}
                  </div>

                  <div className="callout">
                    <div className="stack-sm flex-1">
                      <strong>{hygiene.albumsChecked ? `${hygiene.unplayedAlbums.length} albums absent from this history` : 'Saved albums not checked'}</strong>
                      {hygiene.albumsChecked && <span className="text-xs muted">Saved albums with no play in this history.</span>}
                    </div>
                    {hygiene.unplayedAlbums.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          requestMutation(
                            {
                              title: 'Remove albums absent from this history',
                              summary: `Remove ${hygiene.unplayedAlbums.length} saved albums with no play in this history.`,
                              targetName: 'Saved Albums',
                              warnings: ['Check this list. Plays outside this history and guest appearances are not counted.'],
                              actionType: 'remove_albums',
                              diffs: hygiene.unplayedAlbums.map((a) => ({
                                op: 'remove',
                                label: `${a.name} — ${a.artistName}`,
                                detail: `${a.releaseYear} · 0 plays`,
                                uri: a.uri,
                              })),
                            },
                            async (backend) => {
                              await backend.removeSavedAlbums(hygiene.unplayedAlbums.map((a) => a.uri));
                            },
                          )
                        }
                      >
                        Clean
                      </button>
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}

          {tab === 'recommend' && selectedPlaylist && !selectedPlaylist.itemsPending && (
            <section className="card stack-md">
              <div className="row-between">
                <div>
                  <h2 className="card-title">Perfect Fit for “{selectedPlaylist.name}”</h2>
                  <p className="card-subtitle">
                    Fit estimates use shared artists, inferred genres, release era and skip history when available. These are local suggestions.
                  </p>
                </div>
              </div>
              <div className="data-list">
                {perfectFits.map((rec) => (
                  <div key={rec.item.id} className="data-row">
                    <div className="row min-w-0 flex-1">
                      <span className="badge badge-ok">{rec.fitScore}% Fit</span>
                      <SleeveArt seed={rec.item.id} label={rec.item.name} imageUrl={rec.item.imageUrl} size={40} />
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontWeight: 600 }}>{rec.item.name}</div>
                        <div className="text-xs muted">{rec.item.artistNames.join(', ')} · {rec.item.albumName}</div>
                        <div className="row-wrap" style={{ marginTop: 4 }}>
                          {rec.reasons.map((r, i) => (
                            <span key={i} className="badge">{r}</span>
                          ))}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={selectedPlaylist.readOnly}
                      onClick={() =>
                        requestMutation(
                          {
                            title: `Add "${rec.item.name}" to "${selectedPlaylist.name}"`,
                            summary: `${rec.fitScore}% fit match (${rec.reasons.join(', ')}).`,
                            targetName: selectedPlaylist.name,
                            warnings: [],
                            actionType: 'add_fit_track',
                            diffs: [
                              {
                                op: 'add',
                                label: `${rec.item.name} — ${rec.item.artistNames[0]}`,
                                detail: `${rec.fitScore}% Fit`,
                                uri: rec.item.uri,
                              },
                            ],
                          },
                          async (backend) => {
                            await backend.addPlaylistItems(selectedPlaylist.id, [rec.item.uri]);
                          },
                        )
                      }
                    >
                      <ListPlus size={14} />
                      Add
                    </button>
                  </div>
                ))}
                {perfectFits.length === 0 && (
                  <p className="text-sm muted">
                    No track recommendations available for this playlist yet. Add a few seed tracks first or pick a playlist with tracks.
                  </p>
                )}
              </div>
            </section>
          )}

          {tab === 'smart' && (
            <section className="card stack-md">
              <div className="row-between" style={{ flexWrap: 'wrap' }}>
                <div>
                  <div className="section-label">{library.likedTracks.length ? 'From Liked Songs' : 'From imported tracks'}</div>
                  <h2 className="card-title">Smart Rule Builder</h2>
                </div>
                {uxMode === 'guided' && (
                  <button type="button" className="btn btn-sm" onClick={() => setUxMode('power')}>
                    <Sliders size={13} />
                    Switch to Power Mode for Regex
                  </button>
                )}
              </div>

              {uxMode === 'guided' && (
                <div className="callout row-between row-wrap">
                  <span className="text-xs muted">
                    Pick a ready-made recipe below or customize simple plain-English rules. Switch to Power Mode anytime for regex pattern matching.
                  </span>
                  <div className="row-wrap">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setSmartName('Low-skip favorites');
                        setCombinator('AND');
                        setConditions([
                          { id: 'g1', field: 'plays', operator: 'gt', value: '4' },
                          { id: 'g2', field: 'skipRate', operator: 'lt', value: '10' },
                        ]);
                      }}
                    >
                      Low-skip favorites
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setSmartName('Pre-2000 Classics');
                        setCombinator('AND');
                        setConditions([
                          { id: 'g3', field: 'releaseYear', operator: 'lt', value: '2000' },
                        ]);
                      }}
                    >
                      Pre-2000 Classics
                    </button>
                  </div>
                </div>
              )}

              <div className="row-wrap">
                <label className="text-xs muted" htmlFor="smart-comb">Match:</label>
                <select
                  id="smart-comb"
                  className="select input-inline"
                  value={combinator}
                  onChange={(e) => setCombinator(e.target.value as 'AND' | 'OR')}
                >
                  <option value="AND">ALL rules (AND)</option>
                  <option value="OR">ANY rule (OR)</option>
                </select>
                <input
                  type="text"
                  className="input input-inline flex-1"
                  value={smartName}
                  onChange={(e) => setSmartName(e.target.value)}
                  aria-label="Smart playlist name"
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    setConditions((prev) => [
                      ...prev,
                      { id: `r_${Date.now()}`, field: 'plays', operator: 'gt', value: '3' },
                    ])
                  }
                >
                  <Plus size={13} />
                  Add Rule
                </button>
              </div>

              <div className="stack-sm">
                {dataMode !== 'sample' && <p className="text-sm muted">Missing years and genres are excluded from those rules. Imported durations may be estimates.</p>}
              {liveOnly && <p className="text-sm">Play counts cover up to 50 recent plays. Spotify omits skips.</p>}
                {conditions.map((cond, index) => (
                  <div key={cond.id} className="row-wrap">
                    <select
                      className="select input-inline"
                      aria-label={"Rule " + (index + 1) + " field"}
                      value={cond.field}
                      onChange={(e) =>
                        setConditions((prev) =>
                          prev.map((c) =>
                            c.id === cond.id ? {
                              ...c, field: e.target.value as SmartRuleCondition['field'],
                              operator: ['genre', 'artist', 'title'].includes(e.target.value) ? 'contains' :
                                'gt',
                              value: '',
                            } : c,
                          ),
                        )
                      }
                    >
                      <option value="genre">Genre</option>
                      <option value="artist">Artist</option>
                      <option value="title">Title</option>
                      <option value="releaseYear">Release Year</option>
                      <option value="durationSec">Duration (sec)</option>
                      <option value="plays">Play Count</option>
                      <option value="skipRate">Skip Rate (%)</option>
                    </select>
                    <select
                      className="select input-inline"
                      aria-label={"Rule " + (index + 1) + " comparison"}
                      value={cond.operator}
                      onChange={(e) =>
                        setConditions((prev) =>
                          prev.map((c) =>
                            c.id === cond.id ? { ...c, operator: e.target.value as SmartRuleCondition['operator'] } : c,
                          ),
                        )
                      }
                    >
                      {['genre', 'artist', 'title'].includes(cond.field) ? <>
                          <option value="contains">contains</option>
                          <option value="equals">equals</option>
                          {(uxMode === 'power' || cond.operator === 'regex') && <option value="regex">regex (Power)</option>}
                        </> : <>
                          <option value="gt">greater than</option>
                          <option value="lt">less than</option>
                          <option value="equals">equals</option>
                        </>}
                    </select>
                    <input
                      type={['genre', 'artist', 'title'].includes(cond.field) ? 'text' : 'number'}
                      aria-label={"Rule " + (index + 1) + " value"}
                      className="input input-inline flex-1"
                      value={cond.value}
                      onChange={(e) =>
                        setConditions((prev) =>
                          prev.map((c) => (c.id === cond.id ? { ...c, value: e.target.value } : c)),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label={"Remove rule " + (index + 1)}
                      onClick={() => setConditions((prev) => prev.filter((c) => c.id !== cond.id))}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="row-between">
                <span className="text-sm" role="status">
                  {unsupportedSkip ? 'Choose a rule that doesn’t require skip rates.' : invalidRule ? 'Complete the rules and check any patterns.' :
                    smartMatches.length + ' playable tracks · up to 40'}
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  data-testid="save-rules-btn"
                  disabled={smartMatches.length === 0 || !smartName.trim()}
                  onClick={() =>
                    requestMutation(
                      {
                        title: `Save Smart Playlist "${smartName}"`,
                        summary: `Create playlist with ${smartMatches.length} rule-matched tracks.`,
                        targetName: smartName,
                        warnings: [],
                        actionType: 'save_smart_rules',
                        diffs: smartMatches.map((t) => ({
                          op: 'add',
                          label: `${t.name} — ${t.artistNames[0]}`,
                          detail: `${t.genres.join(', ')} · ${t.releaseYear || 'Year unknown'}`,
                          uri: t.uri,
                        })),
                      },
                      async (backend) => {
                        const pl = await backend.createPlaylist({
                          name: smartName,
                          description: `Built with Soundcheck Smart Rules (${combinator}).`,
                        });
                        await backend.addPlaylistItems(pl.id, smartMatches.map((t) => t.uri));
                      },
                    )
                  }
                >
                  <Sparkles size={14} />
                  Save Matched as Playlist
                </button>
              </div>
            </section>
          )}

          {tab === 'ops' && selectedPlaylist && comparePlaylist && (
            uxMode === 'guided' ? (
              <section className="card stack-md" data-testid="guided-ops-prompt">
                <div>
                  <div className="section-label">Power tools</div>
                  <h2 className="card-title" style={{ marginTop: 4 }}>Compare, Diff &amp; Split Playlists</h2>
                  <p className="card-subtitle">
                    Switch to Power to find shared tracks, merge two playlists or split a playlist into smaller ones.
                  </p>
                </div>
                <div>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setUxMode('power')}>
                    <Sliders size={14} />
                    Switch to Power Mode for Advanced Tools
                  </button>
                </div>
              </section>
            ) : (
            <div className="stack-md">
              <section className="card stack-md">
                <div className="row-between" style={{ flexWrap: 'wrap' }}>
                  <div>
                    <div className="section-label">Shared and unique tracks</div>
                    <h2 className="card-title">Compare &amp; Merge Playlists</h2>
                  </div>
                  <select
                    className="select input-inline"
                    value={comparePlaylist.id}
                    onChange={(e) => {
                      const id = e.target.value;
                      setComparePlaylistId(id);
                      if (library.playlists.find(p => p.id === id)?.itemsPending) void loadPlaylistItems(id);
                    }}
                    aria-label="Compare against playlist"
                  >
                    {library.playlists.map((p) => (
                      <option key={p.id} value={p.id}>
                        Compare vs: {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedPlaylist.id === comparePlaylist.id && <p role="status">Choose two different playlists to merge them.</p>}
                {!diffResult && <div className="callout row-wrap" role="status">
                  Both playlists need to load before you can compare or merge them.
                  {comparePlaylist.itemsPending && comparePlaylist.id !== selectedPlaylist.id &&
                    <button className="range-link" disabled={!!loadingPlId} onClick={() => {
                      setLoadingPlId(comparePlaylist.id);
                      void loadPlaylistItems(comparePlaylist.id).finally(() => setLoadingPlId(null));
                    }}>{loadingPlId === comparePlaylist.id ? 'Loading…' : 'Load comparison tracks'}</button>}
                </div>}
                {diffResult && (
                  <div className="grid-3">
                    <div className="callout" style={{ flexDirection: 'column' }}>
                      <span className="section-label">Only in A</span>
                      <strong className="kpi-value">{diffResult.onlyInA.length}</strong>
                      <span className="text-xs muted truncate">{selectedPlaylist.name}</span>
                    </div>
                    <div className="callout callout-ok" style={{ flexDirection: 'column' }}>
                      <span className="section-label">Shared Overlap</span>
                      <strong className="kpi-value">{diffResult.shared.length}</strong>
                      <span className="text-xs muted">In both playlists</span>
                    </div>
                    <div className="callout" style={{ flexDirection: 'column' }}>
                      <span className="section-label">Only in B</span>
                      <strong className="kpi-value">{diffResult.onlyInB.length}</strong>
                      <span className="text-xs muted truncate">{comparePlaylist.name}</span>
                    </div>
                  </div>
                )}

                <div className="row-wrap">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    data-testid="merge-playlists-btn"
                    disabled={!diffResult || selectedPlaylist.id === comparePlaylist.id || (selectedPlaylist.items.length === 0 && comparePlaylist.items.length === 0)}
                    onClick={() => {
                      const { kept: mergeable, warnings } = copyable([...selectedPlaylist.items, ...comparePlaylist.items]);
                      const items = new Map(mergeable.map(item => [item.uri, item]));
                      const mergedUris = Array.from(items.keys());
                      if (mergedUris.length === 0) {
                        pushToast('Only local files here. Spotify cannot add those to a new playlist.');
                        return;
                      }
                      const name = `${selectedPlaylist.name} + ${comparePlaylist.name}`;
                      requestMutation(
                        {
                          title: `Merge into "${name}"`,
                          summary: `Create one playlist with ${mergedUris.length} unique items.`,
                          targetName: name,
                          warnings,
                          actionType: 'merge_playlists',
                          diffs: Array.from(items.values(), item => ({
                            op: 'add',
                            label: item.track?.name ?? item.episode?.name ?? item.uri,
                            detail: item.track?.artistNames.join(', ') ?? item.episode?.showName ?? '',
                            uri: item.uri,
                          })),
                        },
                        async (backend) => {
                          const pl = await backend.createPlaylist({ name });
                          await backend.addPlaylistItems(pl.id, mergedUris);
                        },
                      );
                    }}
                  >
                    <GitCompare size={14} />
                    Merge without repeats
                  </button>
                </div>
              </section>

              <section className="card stack-md">
                <div className="row-between">
                  <div>
                    <div className="section-label">Group tracks into new playlists</div>
                    <h2 className="card-title">Split “{selectedPlaylist.name}”</h2>
                  </div>
                  <select
                    className="select input-inline"
                    aria-label="Split playlist by"
                    value={splitMode}
                    onChange={(e) => setSplitMode(e.target.value as typeof splitMode)}
                  >
                    <option value="genre">By Primary Genre</option>
                    <option value="decade">By Decade</option>
                    <option value="contentType">Music vs Podcasts</option>
                  </select>
                </div>
                <div className="row-wrap">
                  {Object.entries(splitBuckets).map(([bucket, all]) => {
                    const { kept: items, warnings } = copyable(all);
                    return items.length > 0 && (
                    <button
                      data-testid="split-bucket-btn"
                      key={bucket}
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        requestMutation(
                          {
                            title: `Create Split Playlist: ${selectedPlaylist.name} — ${bucket}`,
                            summary: `Extract ${items.length} items from bucket "${bucket}".`,
                            targetName: `${selectedPlaylist.name} — ${bucket}`,
                            warnings,
                            actionType: 'split_playlist',
                            diffs: items.map((it) => ({
                              op: 'add',
                              label: it.track?.name ?? it.episode?.name ?? it.uri,
                              detail: bucket,
                              uri: it.uri,
                            })),
                          },
                          async (backend) => {
                            const pl = await backend.createPlaylist({
                              name: `${selectedPlaylist.name} — ${bucket}`,
                            });
                            await backend.addPlaylistItems(pl.id, items.map((i) => i.uri));
                          },
                        )
                      }
                    >
                      {bucket} ({items.length})
                    </button>
                  );})}
                </div>
              </section>
            </div>
            )
          )}

          {tab === 'bridge' && (
            <section className="card stack-md">
              <div>
                <div className="section-label">Sonic Bridge</div>
                <h2 className="card-title">Connect two songs</h2>
                <p className="card-subtitle">
                  Choose a start and end song. Soundcheck picks tracks in between using genre, year and duration.
                </p>
              </div>
              <div className="grid-3">
                <div className="field">
                  <label className="field-label" htmlFor="bridge-start">Origin Track</label>
                  <select
                    id="bridge-start"
                    className="select"
                    value={effectiveBridgeStartId}
                    onChange={(e) => setBridgeStartId(e.target.value)}
                  >
                    {availableTracks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} — {t.artistNames[0]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="bridge-end">Destination Track</label>
                  <select
                    id="bridge-end"
                    className="select"
                    value={effectiveBridgeEndId}
                    onChange={(e) => setBridgeEndId(e.target.value)}
                  >
                    {availableTracks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} — {t.artistNames[0]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="bridge-steps">Steps ({bridgeSteps})</label>
                  <input
                    id="bridge-steps"
                    type="range"
                    min={4}
                    max={14}
                    value={bridgeSteps}
                    onChange={(e) => setBridgeSteps(Number(e.target.value))}
                    className="range-input"
                  />
                </div>
              </div>

              <div className="data-list">
                {bridgePath.map((step, i) => (
                  <div key={step.track.id} className="data-row">
                    <div className="row min-w-0">
                      <span className="rank-num">{i + 1}</span>
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontWeight: 600 }}>{step.track.name}</div>
                        <div className="text-xs muted">{step.track.artistNames.join(', ')} · {step.stepNote}</div>
                      </div>
                    </div>
                    <span className="badge">{step.track.releaseYear || '—'}</span>
                  </div>
                ))}
                {bridgePath.length === 0 && (
                  <p className="text-sm muted">
                    Select two different tracks above to generate a sonic transition path.
                  </p>
                )}
              </div>

              {bridgePath.length >= 2 && (
                <div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      const title = `Sonic Bridge: ${bridgePath[0]!.track.artistNames[0]} → ${bridgePath[bridgePath.length - 1]!.track.artistNames[0]}`;
                      requestMutation(
                        {
                          title: `Save "${title}"`,
                          summary: `Create ${bridgePath.length}-track transitional journey playlist.`,
                          targetName: title,
                          warnings: [],
                          actionType: 'save_sonic_bridge',
                          diffs: bridgePath.map((s) => ({
                            op: 'add',
                            label: `${s.track.name} — ${s.track.artistNames[0]}`,
                            detail: s.stepNote,
                            uri: s.track.uri,
                          })),
                        },
                        async (backend) => {
                          const pl = await backend.createPlaylist({ name: title });
                          await backend.addPlaylistItems(pl.id, bridgePath.map((s) => s.track.uri));
                        },
                      );
                    }}
                  >
                    <Wand2 size={14} />
                    Save Sonic Bridge Playlist
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
