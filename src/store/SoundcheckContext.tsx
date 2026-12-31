import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActionRecord,
  AuthState,
  ContentFilter,
  DataMode,
  DateRangeKey,
  DryRunPlan,
  EntityRef,
  ImportSummary,
  LibrarySnapshot,
  LiveAnalyticsData,
  LiveAnalyticsScope,
  LiveRankings,
  LiveSyncProgress,
  LiveUndo,
  RoutePath,
  StreamEvent,
  ThemeMode,
  UserProfile,
  UxMode,
  VirtualFolder,
} from '../types/domain';
import type { ISpotifyBackend, PlaybackState } from '../data/backend';
import { DemoLocalBackend } from '../data/demoBackend';
import { LiveSpotifyBackend, SpotifyApiError } from '../data/liveBackend';
import { buildLiveAnalyticsStreams, enrichFollowedShowsFromEpisodes } from '../data/liveAnalytics';
import { soundcheckDb } from '../data/db';
import {
  clearStoredAuth, ExpiredGrantError, saveTokenBundle,
  getEnvClientId,
  getSavedClientId,
  handleOAuthCallbackIfPresent,
  loadStoredAuth,
  needsTokenRefresh,
  refreshAccessToken,
  saveClientId,
  startPkceLogin,
} from '../data/auth';
import { parseSpotifyExportFiles } from '../data/parseExportClient';
import { computeAnalytics, type AnalyticsSummary } from '../engines/analyticsEngine';
import { buildAudioPersona, type AudioPersona } from '../engines/personaEngine';

export interface ToastMessage {
  id: string;
  text: string;
  actionId?: string;
}

interface PendingMutation {
  source: ISpotifyBackend;
  library: LibrarySnapshot;
  plan: DryRunPlan;
  execute: (backend: ISpotifyBackend) => Promise<void>;
}

function describeInterruptedEdit(change: LiveUndo, target: string, verified = true) {
  const playlists = change.orders.map(order => {
    const name = `"${order.name || target}"`;
    if (order.maybe || !verified) return `${name}: the item count is uncertain.`;
    const count = order.after.length;
    return `${name} now contains ${count} ${count === 1 ? 'item' : 'items'}.`;
  });
  if (change.unconfirmedRemovedUris?.length) playlists.push('Spotify did not confirm the last library batch.');
  playlists.push('Undo restores the prior state.');
  return playlists.join(' ');
}

interface SoundcheckContextValue {
  route: RoutePath;
  navigate: (to: RoutePath) => void;
  dataMode: DataMode;
  switchDataMode: (mode: DataMode) => Promise<void>;
  restoring: boolean;

  uxMode: UxMode;
  setUxMode: (mode: UxMode) => void;
  theme: ThemeMode;
  setTheme: (t: ThemeMode) => void;

  dateRange: DateRangeKey;
  setDateRange: (r: DateRangeKey) => void;
  contentFilter: ContentFilter;
  setContentFilter: (f: ContentFilter) => void;

  profile: UserProfile;
  streams: StreamEvent[];
  library: LibrarySnapshot;
  inferences: string[];
  importSummary: ImportSummary | null;
  hasExportVault: boolean;
  isImporting: boolean;
  importError: string | null;
  importFiles: (files: File[]) => Promise<void>;
  purgeVault: () => Promise<void>;

  auth: AuthState;
  hasEnvClientId: boolean;
  hasConfiguredClientId: boolean;
  setClientId: (id: string) => void;
  signInWithSpotify: (overrideClientId?: string) => Promise<void>;
  disconnectLive: () => void;
  refreshLiveSync: () => Promise<void>;
  loadPlaylistItems: (playlistId: string) => Promise<void>;
  liveAnalyticsData: LiveAnalyticsData | null;
  rankingsPreview: LiveRankings | null;
  liveAnalyticsScope: LiveAnalyticsScope;
  setLiveAnalyticsScope: (scope: LiveAnalyticsScope) => Promise<void>;
  isSyncingLive: boolean;
  syncProgress: LiveSyncProgress | null;
  livePlayback: PlaybackState | null;


  analytics: AnalyticsSummary;
  persona: AudioPersona;

  folders: VirtualFolder[];
  pinnedPlaylistIds: string[];
  createFolder: (name: string) => void;
  togglePlaylistInFolder: (folderId: string, playlistId: string) => void;
  togglePinPlaylist: (playlistId: string) => void;

  // Universal Dry-Run & Undo pipeline
  pendingMutation: PendingMutation | null;
  isMutating: boolean;
  requestMutation: (plan: DryRunPlan, execute: (backend: ISpotifyBackend) => Promise<void>) => void;
  confirmMutation: () => Promise<void>;
  cancelMutation: () => void;
  actionHistory: ActionRecord[];
  historyOpen: boolean;
  setHistoryOpen: (open: boolean) => void;
  undoAction: (actionId: string) => Promise<void>;

  // Universal Entity Detail Drawer
  activeEntity: EntityRef | null;
  openEntity: (ref: EntityRef) => void;
  closeEntity: () => void;

  // Active Guided Wizard trigger
  activeWizardId: string | null;
  openWizard: (id: string) => void;
  closeWizard: () => void;

  toasts: ToastMessage[];
  pushToast: (text: string, actionId?: string) => void;
}

const VALID_ROUTES: readonly RoutePath[] = ['/', '/analytics', '/workbench', '/podcasts', '/share', '/data'];

function readHashRoute(): RoutePath {
  if (typeof window === 'undefined') return '/';
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const clean = raw.split('?')[0] as RoutePath;
  return VALID_ROUTES.includes(clean) ? clean : '/';
}

const SoundcheckContext = createContext<SoundcheckContextValue | null>(null);

const exportProfile: UserProfile = {
  accountId: 'local_export', displayName: 'Local Export', externalUrl: 'https://open.spotify.com/',
};
const emptyLibrary: LibrarySnapshot = {
  likedTracks: [], playlists: [], followedShows: [], savedEpisodes: [], savedAlbums: [], followedArtists: [],
};

export const SoundcheckProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [restoring, setRestoring] = useState(true);
  const [initialBackend] = useState(() => new DemoLocalBackend(exportProfile, emptyLibrary, 'export'));
  const backendRef = useRef<ISpotifyBackend>(initialBackend);

  const [route, setRoute] = useState<RoutePath>(readHashRoute);
  const [dataMode, setDataMode] = useState<DataMode>('empty');
  const [uxMode, setUxModeState] = useState<UxMode>(() => {
    try {
      return localStorage.getItem('soundcheck_ux_mode') === 'power' ? 'power' : 'guided';
    } catch {
      return 'guided';
    }
  });
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      return localStorage.getItem('soundcheck_theme') === 'tape' ? 'tape' : 'paper';
    } catch {
      return 'paper';
    }
  });
  const [dateRange, setDateRange] = useState<DateRangeKey>('all');
  const [contentFilter, setContentFilter] = useState<ContentFilter>('all');

  const [profile, setProfile] = useState<UserProfile>(exportProfile);
  const [streams, setStreams] = useState<StreamEvent[]>([]);
  const [library, setLibrary] = useState<LibrarySnapshot>(emptyLibrary);
  const [inferences, setInferences] = useState<string[]>([]);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [hasExportVault, setHasExportVault] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const [auth, setAuth] = useState<AuthState>(loadStoredAuth);
  const authRef = useRef<AuthState>(auth);
  authRef.current = auth;

  const [liveAnalyticsData, setLiveAnalyticsData] = useState<LiveAnalyticsData | null>(null);
  const [rankingsPreview, setRankingsPreview] = useState<LiveRankings | null>(null);
  const [liveAnalyticsScope, setLiveAnalyticsScopeState] = useState<LiveAnalyticsScope>('live_api');
  const [isSyncingLive, setIsSyncingLive] = useState(false);
  const [syncProgress, setSyncProgress] = useState<LiveSyncProgress | null>(null);
  const [livePlayback, setLivePlayback] = useState<PlaybackState | null>(null);


  const [folders, setFolders] = useState<VirtualFolder[]>([]);
  const [pinnedPlaylistIds, setPinnedPlaylistIds] = useState<string[]>([]);

  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [allActions, setActionHistory] = useState<ActionRecord[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [activeEntity, setActiveEntity] = useState<EntityRef | null>(null);
  const [activeWizardId, setActiveWizardId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const hasEnvClientId = Boolean(getEnvClientId());
  const hasConfiguredClientId = Boolean(auth.clientId.trim() || getSavedClientId());

  const pushToast = useCallback((text: string, actionId?: string) => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, actionId }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  // Sync theme attribute to <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'tape' ? '#141413' : '#FAF8F4');
    try {
      localStorage.setItem('soundcheck_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const setTheme = useCallback((t: ThemeMode) => setThemeState(t), []);

  const setUxMode = useCallback((m: UxMode) => {
    setUxModeState(m);
    try {
      localStorage.setItem('soundcheck_ux_mode', m);
    } catch {
      // ignore
    }
  }, []);

  // Hash navigation listener
  useEffect(() => {
    const onHash = () => setRoute(readHashRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = useCallback((to: RoutePath) => {
    window.location.hash = `#${to}`;
    setRoute(to);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const syncGeneration = useRef(0);
  const clearWorkspace = useCallback(() => {
    syncGeneration.current++;
    backendRef.current = initialBackend;
    setProfile(exportProfile);
    setLibrary(emptyLibrary);
    setStreams([]);
    setInferences([]);
    setImportError(null);
    setLiveAnalyticsData(null);
    setRankingsPreview(null);
    setLivePlayback(null);
    setDataMode('empty');
    setActiveEntity(null);
    setActiveWizardId(null);
    setHistoryOpen(false);
    setPendingMutation(null);
    navigate('/');
  }, [initialBackend, navigate]);

  // Proactive & 401-triggered PKCE token refresh helper
  const refreshing = useRef<Promise<string | null> | null>(null);
  const performTokenRefresh = useCallback((source: AuthState): Promise<string | null> => {
    if (refreshing.current) return refreshing.current;
    const { refreshToken, clientId } = source;
    if (!refreshToken || !clientId) return Promise.resolve(null);

    // Parallel requests may all encounter the same expired token. Rotate it once.
    refreshing.current = refreshAccessToken(refreshToken, clientId).then(bundle => {
      if (authRef.current.refreshToken !== refreshToken) return null;
      saveTokenBundle(bundle);
      const connected: AuthState = { ...bundle, status: 'connected', clientId };
      authRef.current = connected;
      setAuth(connected);
      return bundle.accessToken;
    }).catch(error => {
      if (!(error instanceof ExpiredGrantError)) throw error;
      if (authRef.current.refreshToken === refreshToken) {
        clearStoredAuth();
        const cleared: AuthState = { status: 'disconnected', clientId, errorMessage: error.message };
        authRef.current = cleared;
        setAuth(cleared);
        if (backendRef.current.mode === 'live') clearWorkspace();
      }
      return null;
    }).finally(() => { refreshing.current = null; });
    return refreshing.current;
  }, [clearWorkspace]);

  const createLiveBackendInstance = useCallback(
    (initialAuth: AuthState): LiveSpotifyBackend => {
      return new LiveSpotifyBackend(initialAuth.accessToken ?? '', {
        getAccessToken: async () => {
          const cur = authRef.current;
          if (cur.status === 'connected' && needsTokenRefresh(cur)) {
            const refreshed = await performTokenRefresh(cur);
            if (refreshed) return refreshed;
          }
          if (!authRef.current.accessToken) throw new SpotifyApiError('Sign in again to reconnect.', 401, 'UNAUTHORIZED');
          return authRef.current.accessToken;
        },
        onUnauthorized: async () => {
          return performTokenRefresh(authRef.current);
        },
      });
    },
    [performTokenRefresh],
  );

  // Fast library sync (used after mutations/undo)
  const syncFromBackend = useCallback(async (backend: ISpotifyBackend, change?: LiveUndo, undo = false) => {
    // Playlist edits should not re-fetch thousands of likes, albums and episodes.
    if (backend.mode === 'live' && change && !change.removedUris.length) {
      const playlists = await backend.getPlaylists();
      const previous = new Map(library.playlists.map(pl => [pl.id, pl]));
      let mismatch = false;
      const expected = new Map(change.orders
        .filter(order => !undo || !change.created.includes(order.id))
        .map(order => [order.id, undo ? [order.before] : order.maybe ? [order.after, order.maybe] : [order.after]]));
      if (undo && playlists.some(pl => change.created.includes(pl.id))) mismatch = true;
      for (const pl of playlists) {
        const orders = expected.get(pl.id);
        if (orders || (pl.itemsPending && !pl.readOnly && previous.get(pl.id)?.itemsPending === false)) {
          pl.items = await backend.getPlaylistItems(pl.id);
          pl.itemsPending = false;
        }
        if (orders) {
          expected.delete(pl.id);
          if (!orders.some(order => order.length === pl.items.length && pl.items.every((item, i) => item.uri === order[i]))) mismatch = true;
        }
      }
      if (backend === backendRef.current) {
        const updated = { ...library, playlists };
        setLibrary(updated);
        if (liveAnalyticsScope === 'live_api' && liveAnalyticsData) {
          setStreams(buildLiveAnalyticsStreams(liveAnalyticsData, updated));
        }
      }
      if (mismatch || expected.size) throw new Error('Playlist order could not be verified.');
      return;
    }
    const [prof, likedTracks, playlists, followedShows, savedEpisodes, followedArtists, savedAlbums] =
      await Promise.all([
        backend.getProfile(),
        backend.getLikedTracks(),
        backend.getPlaylists(),
        backend.getFollowedShows(),
        backend.getSavedEpisodes(),
        backend.getFollowedArtists(),
        backend.getSavedAlbums(),
      ]);
    if (backend.mode === 'live') {
      const loaded = new Map(library.playlists.map(p => [p.id, p]));
      for (const pl of playlists) {
        const previous = loaded.get(pl.id);
        if (pl.itemsPending && !pl.readOnly && previous?.itemsPending === false) {
          try {
            pl.items = await backend.getPlaylistItems(pl.id);
            pl.itemsPending = false;
          } catch (err) {
            if (err instanceof SpotifyApiError && ['QUOTA_EXCEEDED', 'RATE_LIMIT', 'UNAUTHORIZED'].includes(err.code)) {
              throw err;
            }
            // A failed read leaves this list pending, not empty.
          }
        }
      }
    }
    if (backend !== backendRef.current) return;
    setProfile(prof);
    const updated = { catalogTracks: library.catalogTracks, likedTracks, playlists, followedShows, savedEpisodes, followedArtists, savedAlbums };
    if (backend.mode === 'live' && liveAnalyticsData) {
      updated.followedShows = enrichFollowedShowsFromEpisodes(followedShows, liveAnalyticsData.showEpisodes ?? []);
      if (liveAnalyticsScope === 'live_api') setStreams(buildLiveAnalyticsStreams(liveAnalyticsData, updated));
    }
    setLibrary(updated);
    if (backend.mode === 'export') {
      const vault = await soundcheckDb.loadExportVault();
      if (vault && backend === backendRef.current) await soundcheckDb.saveExportVault({ ...vault, library: updated });
    }
  }, [library, liveAnalyticsData, liveAnalyticsScope]);

  // Full live Spotify hydration: profile + library + playlist tracks + live analytics streams + playback
  const hydrateLiveAccount = useCallback(
    async (live: LiveSpotifyBackend, preferHybridIfAvailable = true) => {
      const generation = ++syncGeneration.current;
      setIsSyncingLive(true);
      const totalSteps = 9;
      let loadedCount = 0;

      const report = (stage: string, step: number, count = loadedCount) => {
        if (generation !== syncGeneration.current) return;
        loadedCount = count;
        setSyncProgress({
          stage,
          completedSteps: step,
          totalSteps,
          itemsLoaded: loadedCount,
        });
      };

      try {
        report('Verifying Spotify account', 0);
        const prof = await live.getProfile();
        if (generation !== syncGeneration.current) return;

        // Keep edits locked until hydration completes. These same six lists
        // power the read-only preview and the finished workspace.
        report('Loading your Spotify rankings', 1);
        const rankings = await live.getLiveRankings();
        if (generation !== syncGeneration.current) return;
        setRankingsPreview(rankings);

        report('Loading liked songs', 2);
        const likedTracks = await live.getLikedTracks((n) =>
          report(`Loading liked songs (${n})`, 2, n),
        );
        if (generation !== syncGeneration.current) return;
        report('Loading playlists', 3, likedTracks.length);

        const playlists = await live.getPlaylists((n) =>
          report(`Loading playlists (${n})`, 3, likedTracks.length + n),
        );
        if (generation !== syncGeneration.current) return;
        report('Loading podcasts & library', 4, likedTracks.length + playlists.length);

        const [followedShows, savedEpisodes, followedArtists, savedAlbums] = await Promise.all([
          live.getFollowedShows(),
          live.getSavedEpisodes(),
          live.getFollowedArtists(),
          live.getSavedAlbums(),
        ]);
        report(
          'Loading playlist tracks',
          5,
          loadedCount + followedShows.length + savedEpisodes.length + followedArtists.length + savedAlbums.length,
        );

        // Keep initial loading bounded. Large lists can require hundreds of
        // requests and must never be presented as partially editable.
        const hydratedPlaylists = [...playlists];
        const preload = playlists.filter(pl =>
          pl.itemsPending && !pl.readOnly && pl.itemCount != null && pl.itemCount <= 200,
        ).slice(0, 8);
        for (const [index, pl] of preload.entries()) {
          if (generation !== syncGeneration.current) return;
          report(`Loading playlist tracks (${index + 1}/${preload.length})`, 5);
          try {
            const items = await live.getPlaylistItems(pl.id);
            hydratedPlaylists[playlists.indexOf(pl)] = { ...pl, items, itemsPending: false };
            loadedCount += items.length;
          } catch (err) {
            if (err instanceof SpotifyApiError && ['QUOTA_EXCEEDED', 'RATE_LIMIT', 'UNAUTHORIZED'].includes(err.code)) {
              throw err;
            }
            // Leave unreadable lists pending so selection can retry.
          }
        }

        const nextLibrary: LibrarySnapshot = {
          likedTracks,
          playlists: hydratedPlaylists,
          followedShows,
          savedEpisodes,
          followedArtists,
          savedAlbums,
        };


        if (generation !== syncGeneration.current) return;
        report('Fetching recent plays', 6);
        const liveAnalytics = await live.getLiveAnalyticsData(
          (p) => {
            if (generation !== syncGeneration.current) return;
            setSyncProgress({
              stage: p.stage,
              completedSteps: 6 + p.completedSteps,
              totalSteps,
              itemsLoaded: loadedCount + p.itemsLoaded,
            });
          },
          followedShows,
          rankings,
        );


        const enrichedShows = enrichFollowedShowsFromEpisodes(
          followedShows,
          liveAnalytics.showEpisodes ?? [],
        );
        const enrichedLibrary: LibrarySnapshot =
          enrichedShows === followedShows ? nextLibrary : { ...nextLibrary, followedShows: enrichedShows };


        // Build live streams, or combine with Export Vault in Hybrid Mode if present
        const vault = await soundcheckDb.loadExportVault();
        if (generation !== syncGeneration.current) return;
        setLiveAnalyticsData(liveAnalytics);
        setProfile(prof);
        setLibrary(enrichedLibrary);
        if (vault && vault.streams.length > 0 && preferHybridIfAvailable) {
          setStreams(vault.streams);
          setInferences(vault.inferences);
          setLiveAnalyticsScopeState('hybrid_export');
        } else {
          const liveStreams = buildLiveAnalyticsStreams(liveAnalytics, enrichedLibrary);
          setStreams(liveStreams);
          setInferences([]);
          setLiveAnalyticsScopeState('live_api');
        }

        // Update pinned playlists to real playlist IDs if current pins don't exist in live library
        const livePlIds = new Set(hydratedPlaylists.map((p) => p.id));
        setPinnedPlaylistIds((prev) => {
          const kept = prev.filter((id) => livePlIds.has(id));
          return kept.length > 0 ? kept : hydratedPlaylists.slice(0, 3).map((p) => p.id);
        });

        // Optional live currently-playing state (204 safe)
        try {
          const pb = await live.getPlaybackState();
          if (generation !== syncGeneration.current) return;
          setLivePlayback(pb);
        } catch {
          setLivePlayback(null);
        }

        if (generation !== syncGeneration.current) return;
        report('Spotify library synced', totalSteps);
        backendRef.current = live;
        setDataMode('live');
      } finally {
        setRankingsPreview(null);
        setIsSyncingLive(false);
        setSyncProgress(null);
      }
    },
    [],
  );

  // Lazy-load playlist items when user selects an unhydrated live playlist in Workbench
  const loadPlaylistItems = useCallback(async (playlistId: string) => {
    const backend = backendRef.current;
    if (backend.mode !== 'live') return;
    try {
      const items = await backend.getPlaylistItems(playlistId);
      if (backend !== backendRef.current) return;
      setLibrary((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) => (pl.id === playlistId ? { ...pl, items, itemsPending: false } : pl)),
      }));
    } catch (err) {
      if (backend !== backendRef.current) return;
      pushToast(err instanceof Error ? err.message : 'Unable to load this playlist.');

    }
  }, [pushToast]);

  // Poll live playback state every 30s while in Live mode (strictly 204 safe)
  useEffect(() => {
    if (dataMode !== 'live') {
      setLivePlayback(null);
      return;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const pb = await backendRef.current.getPlaybackState();
        if (!cancelled) setLivePlayback(pb);
      } catch {
        // ignore transient playback polling errors
      }
    };
    const id = window.setInterval(() => {
      void poll();
    }, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [dataMode]);

  const openExport = useCallback((vault: NonNullable<Awaited<ReturnType<typeof soundcheckDb.loadExportVault>>>) => {
    syncGeneration.current++;
    backendRef.current = new DemoLocalBackend(exportProfile, vault.library, 'export');
    setProfile(exportProfile);
    setStreams(vault.streams);
    setLibrary(vault.library);
    setInferences(vault.inferences);
    setImportSummary(vault.importSummary);
    setLivePlayback(null);
    setLiveAnalyticsData(null);
    setDataMode('export');
  }, []);

  // Hydrate persisted vault, folders, pins, action history, PKCE callback & persistent live session on mount
  useEffect(() => {
    let active = true;
    (async () => {
      const [vault, savedFolders, savedPins, savedHistory] = await Promise.all([
        soundcheckDb.loadExportVault(),
        soundcheckDb.loadFolders(),
        soundcheckDb.loadPinned(),
        soundcheckDb.loadActionHistory(),
      ]);
      if (!active) return;
      if (vault) {
        setHasExportVault(true);
        setImportSummary(vault.importSummary);
      }
      // Earlier releases saved the three starter folders alongside personal folders.
      if (savedFolders) setFolders(savedFolders.filter(folder =>
        !['fld_daily', 'fld_moods', 'fld_archive'].includes(folder.id)));
      if (savedPins) setPinnedPlaylistIds(savedPins.filter(id => vault?.library.playlists.some(pl => pl.id === id) || /^[a-zA-Z0-9]{22}$/.test(id)));
      if (savedHistory) setActionHistory(savedHistory.filter(record => record.scope));

      const callbackAuth = await handleOAuthCallbackIfPresent();
      if (!active) return;

      const candidateAuth = callbackAuth ?? loadStoredAuth();
      if (callbackAuth) {
        authRef.current = callbackAuth;
        setAuth(callbackAuth);
      }

      if (candidateAuth.status === 'connected' && (candidateAuth.accessToken || candidateAuth.refreshToken)) {
        try {
          let activeAuth = candidateAuth;
          if (needsTokenRefresh(activeAuth) && activeAuth.refreshToken) {
            const refreshedToken = await performTokenRefresh(activeAuth);
            if (!active) return;
            if (!refreshedToken) return;
            activeAuth = authRef.current;
          }
          const live = createLiveBackendInstance(activeAuth);
          await hydrateLiveAccount(live, Boolean(vault));
          if (!active) return;
          if (callbackAuth) {
            pushToast('Signed in to Spotify.');
          }
        } catch (err) {
          if (!active) return;
          if (err instanceof SpotifyApiError && err.code === 'ALLOWLIST_403') {
            const blocked: AuthState = {
              ...candidateAuth,
              status: 'allowlist_blocked',
              errorMessage: err.message,
            };
            authRef.current = blocked;
            setAuth(blocked);
          } else if (err instanceof SpotifyApiError && err.code === 'UNAUTHORIZED') {
            clearStoredAuth();
            const disconnected: AuthState = { status: 'disconnected', clientId: candidateAuth.clientId, errorMessage: err.message };
            authRef.current = disconnected;
            setAuth(disconnected);
          } else {
            const errored: AuthState = {
              ...candidateAuth,
              status: 'error',
              errorMessage: err instanceof Error ? err.message : 'Failed to load Spotify profile.',
            };
            authRef.current = errored;
            setAuth(errored);
          }
        }
      } else if (vault && !callbackAuth) {
        openExport(vault);
      }
    })().catch(() => {
      if (active) pushToast('Could not restore the session. Sign in or import your files again.');
    }).finally(() => {
      if (active) setRestoring(false);
    });
    return () => {
      active = false;
    };
  }, [createLiveBackendInstance, hydrateLiveAccount, openExport, performTokenRefresh, pushToast]);

  const setLiveAnalyticsScope = useCallback(
    async (scope: LiveAnalyticsScope) => {
      if (scope === 'hybrid_export') {
        const vault = await soundcheckDb.loadExportVault();
        if (!vault || vault.streams.length === 0) {
          pushToast('Upload a Spotify export ZIP first to unlock multi-year history.');
          navigate('/data');
          return;
        }
        setStreams(vault.streams);
        setInferences(vault.inferences);
        setLiveAnalyticsScopeState('hybrid_export');
        pushToast(`Hybrid mode active: live Spotify library + ${vault.streams.length.toLocaleString()} archived streams.`);
        return;
      }

      if (liveAnalyticsData) {
        setStreams(buildLiveAnalyticsStreams(liveAnalyticsData, library));
        setInferences([]);
      }
      setLiveAnalyticsScopeState('live_api');
      pushToast('Showing live Spotify API charts and recent plays.');
    },
    [library, liveAnalyticsData, navigate, pushToast],
  );

  const switchDataMode = useCallback(
    async (target: DataMode) => {
      if (target === 'sample') {
        const previous = backendRef.current;
        setIsImporting(true);
        try {
          const { buildDemoDataset } = await import('../data/demoSeed');
          if (previous !== backendRef.current) return;
          const sample = buildDemoDataset();
          backendRef.current = new DemoLocalBackend(sample.profile, sample.library);
          setProfile(sample.profile);
          setLibrary(sample.library);
          setStreams(sample.streams);
          setInferences(sample.inferences);
          setFolders(sample.defaultFolders);
          setPinnedPlaylistIds(sample.defaultPinned);
          setActionHistory([]);
          setDataMode('sample');
          navigate('/');
        } catch {
          pushToast('Could not load the practice library. Check your connection and try again.');
        } finally {
          setIsImporting(false);
        }
        return;
      }
      if (target === 'export') {
        const vault = await soundcheckDb.loadExportVault();
        if (!vault) {
          navigate('/data');
          pushToast('Drop your Spotify export ZIP or JSON files to inspect your archive.');
          return;
        }
        openExport(vault);
        pushToast(`Loaded local export (${vault.streams.length.toLocaleString()} streams).`);
        return;
      }

      if (target === 'live') {
        const curAuth = authRef.current;
        if (curAuth.status !== 'connected' || (!curAuth.accessToken && !curAuth.refreshToken)) {
          navigate('/data');
          pushToast('Sign in with Spotify to connect your live account.');
          return;
        }
        try {
          const live = createLiveBackendInstance(curAuth);
          await hydrateLiveAccount(live, hasExportVault);
          pushToast('Live Spotify account connected.');
        } catch (err) {
          if (err instanceof SpotifyApiError && err.code === 'ALLOWLIST_403') {
            setAuth((prev) => ({ ...prev, status: 'allowlist_blocked', errorMessage: err.message }));
          }
          pushToast(err instanceof Error ? err.message : 'Unable to reach Spotify API.');
        }
      }
    },
    [createLiveBackendInstance, hasExportVault, hydrateLiveAccount, navigate, openExport, pushToast],
  );

  const refreshLiveSync = useCallback(async () => {
    if (dataMode !== 'live' || !(backendRef.current instanceof LiveSpotifyBackend)) return;
    try {
      await hydrateLiveAccount(backendRef.current, liveAnalyticsScope === 'hybrid_export');
      pushToast('Spotify library refreshed.');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Refresh failed.');
    }
  }, [dataMode, hydrateLiveAccount, liveAnalyticsScope, pushToast]);

  const importFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setIsImporting(true);
      setImportError(null);
      try {
        const parsed = await parseSpotifyExportFiles(files);
        if (
          parsed.streams.length === 0 &&
          parsed.library.playlists.length === 0 &&
          parsed.library.savedAlbums.length === 0 &&
          parsed.library.followedArtists.length === 0 &&
          parsed.library.likedTracks.length === 0 &&
          parsed.library.followedShows.length === 0 &&
          parsed.library.savedEpisodes.length === 0
        ) {
          throw new Error(
            'No recognized Spotify streaming history or library JSON records were found in the selected file(s).',
          );
        }
        await soundcheckDb.saveExportVault({
          streams: parsed.streams,
          library: parsed.library,
          inferences: parsed.inferences,
          importSummary: parsed.summary,
        });
        setHasExportVault(true);
        setImportSummary(parsed.summary);

        if (dataMode === 'live' && !parsed.streams.length) {
          setLiveAnalyticsScopeState('live_api');
          setInferences([]);
          if (liveAnalyticsData) setStreams(buildLiveAnalyticsStreams(liveAnalyticsData, library));
          pushToast('Library saved locally. Open Local Export in Data to review it.');
        } else if (dataMode === 'live') {
          // Stay signed in to Spotify and automatically activate Hybrid Mode!
          setStreams(parsed.streams);
          setInferences(parsed.inferences);
          setLiveAnalyticsScopeState('hybrid_export');
          pushToast(
            `Hybrid mode active: combined ${parsed.summary.totalEventsKept.toLocaleString()} archived streams with your live Spotify account.`,
          );
        } else {
          openExport({ ...parsed, importSummary: parsed.summary });
          pushToast(
            `Imported ${parsed.summary.totalEventsKept.toLocaleString()} streams (PII stripped before saving).`,
          );
        }
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Import failed.');
      } finally {
        setIsImporting(false);
      }
    },
    [dataMode, openExport, pushToast, library, liveAnalyticsData],
  );

  const purgeVault = useCallback(async () => {
    await soundcheckDb.purgeAll();
    setFolders([]);
    setPinnedPlaylistIds([]);
    setHasExportVault(false);
    setImportSummary(null);
    setActionHistory([]);
    if (dataMode === 'export') {
      clearWorkspace();
    } else if (dataMode === 'live' && liveAnalyticsScope === 'hybrid_export') {
      if (liveAnalyticsData) {
        setStreams(buildLiveAnalyticsStreams(liveAnalyticsData, library));
      }
      setLiveAnalyticsScopeState('live_api');
      pushToast('Local export cleared. Showing live Spotify data.');
    } else {
      pushToast('Local browser vault cleared.');
    }
  }, [dataMode, library, liveAnalyticsData, liveAnalyticsScope, pushToast, clearWorkspace]);

  const setClientId = useCallback((id: string) => {
    saveClientId(id);
    setAuth((prev) => ({ ...prev, clientId: id.trim() || getEnvClientId() }));
  }, []);

  const signInWithSpotify = useCallback(
    async (overrideClientId?: string) => {
      const targetId = (overrideClientId ?? authRef.current.clientId ?? getSavedClientId()).trim();
      if (!targetId) {
        navigate('/data');
        pushToast('Add a Spotify Client ID in Data & Connect to sign in.');
        return;
      }
      try {
        await startPkceLogin(targetId);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Unable to start Spotify sign-in.');
      }
    },
    [navigate, pushToast],
  );

  const disconnectLive = useCallback(() => {
    clearStoredAuth();
    const nextAuth: AuthState = { status: 'disconnected', clientId: getSavedClientId() };
    authRef.current = nextAuth;
    setAuth(nextAuth);
    setLiveAnalyticsData(null);
    setLivePlayback(null);
    if (dataMode === 'live') {
      clearWorkspace();
    }
    pushToast('Signed out of Spotify.');
  }, [dataMode, pushToast, clearWorkspace]);

  // Folders & Pinning
  const createFolder = useCallback((name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setFolders((prev) => {
      const next = [...prev, { id: `fld_${Date.now()}`, name: clean, playlistIds: [] }];
      if (dataMode !== 'sample') void soundcheckDb.saveFolders(next);
      return next;
    });
  }, [dataMode]);

  const togglePlaylistInFolder = useCallback((folderId: string, playlistId: string) => {
    setFolders((prev) => {
      const next = prev.map((f) => {
        if (f.id !== folderId) return f;
        const exists = f.playlistIds.includes(playlistId);
        return {
          ...f,
          playlistIds: exists ? f.playlistIds.filter((id) => id !== playlistId) : [...f.playlistIds, playlistId],
        };
      });
      if (dataMode !== 'sample') void soundcheckDb.saveFolders(next);
      return next;
    });
  }, [dataMode]);

  const togglePinPlaylist = useCallback((playlistId: string) => {
    setPinnedPlaylistIds((prev) => {
      const next = prev.includes(playlistId) ? prev.filter((id) => id !== playlistId) : [playlistId, ...prev];
      if (dataMode !== 'sample') void soundcheckDb.savePinned(next);
      return next;
    });
  }, [dataMode]);

  const scope = [dataMode, profile.accountId, dataMode === 'export' ? importSummary?.importedAt : ''].join('/');
  const actionHistory = allActions.filter(record => record.scope === scope);

  // Universal Dry-Run Diff -> Snapshot -> Execute -> Undo pipeline
  const requestMutation = useCallback(
    (plan: DryRunPlan, execute: (backend: ISpotifyBackend) => Promise<void>) => {
      setPendingMutation({ plan, execute, source: backendRef.current, library });
    },
    [library],
  );

  const cancelMutation = useCallback(() => {
    if (!isMutating) setPendingMutation(null);
  }, [isMutating]);

  const confirmMutation = useCallback(async () => {
    if (!pendingMutation || isMutating) return;
    const backend = backendRef.current;
    if (pendingMutation.source !== backend || pendingMutation.library !== library || isSyncingLive) {
      setPendingMutation(null);
      pushToast('Library changed or still loading. Preview again after sync.');
      return;
    }
    setIsMutating(true);
    const beforeSnapshot = backend.mode === 'live' ? { ...emptyLibrary } : backend.captureSnapshot();
    // The immutable catalog can be large and is not part of an edit.
    delete beforeSnapshot.catalogTracks;
    const liveUndo = backend instanceof LiveSpotifyBackend ? backend.beginChanges() : undefined;
    let failure = '';
    try {
      try {
        const { actionType, diffs } = pendingMutation.plan;
        if (backend instanceof LiveSpotifyBackend) {
          if (actionType === 'prune_stale' || actionType === 'prune_stale_likes') {
            await backend.verifyStaleRemoval(diffs.map(row => row.uri!));
          }
          if (diffs.some(row => row.op === 'add' && row.uri?.startsWith('spotify:local:'))) {
            throw new Error('Spotify cannot copy local files. Choose a playlist without local tracks.');
          }
        }
        await pendingMutation.execute(backend);
      } catch (err) {
        if (!liveUndo || !(liveUndo.orders.length || liveUndo.removedUris.length || liveUndo.created.length)) throw err;
        failure = err instanceof Error ? err.message : 'Write interrupted';
      }
      if (liveUndo && pendingMutation.plan.actionType === 'upload_cover') {
        setPendingMutation(null);
        pushToast('Cover uploaded. Spotify does not support restoring previous artwork.');
        await syncFromBackend(backend);
        return;
      }
      const record: ActionRecord = {
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        scope,
        liveUndo,
        title: (failure ? 'Partial edit · ' : '') + pendingMutation.plan.title,
        summary: failure && liveUndo ? describeInterruptedEdit(liveUndo, pendingMutation.plan.targetName) : pendingMutation.plan.summary,
        actionType: pendingMutation.plan.actionType,
        itemsAffected: pendingMutation.plan.diffs.length,
        beforeSnapshot,
        undone: false,
      };
      setActionHistory((prev) => {
        const next = [record, ...prev].slice(0, 25);
        if (backend.mode !== 'demo') void soundcheckDb.saveActionHistory(next);
        return next;
      });
      setPendingMutation(null);
      try {
        await syncFromBackend(backend, liveUndo);
      } catch {
        pushToast((failure && liveUndo
          ? 'Partial edit. ' + describeInterruptedEdit(liveUndo, pendingMutation.plan.targetName, false) + ' ' + failure + ' '
          : '')
          + 'Edit recorded but refresh or verification failed. Check Spotify and refresh before editing again.', record.id);
        return;
      }
      pushToast(failure ? 'Partial edit. ' + record.summary + ' ' + failure : record.title + ' applied.', record.id);
    } catch (err) {
      setPendingMutation(null);
      // A local edit that stopped half way leaves no record to undo, so put the library back now.
      if (backend.mode !== 'live') await backend.restoreSnapshot({ ...beforeSnapshot, catalogTracks: library.catalogTracks });
      pushToast(err instanceof Error ? err.message : 'Edit failed. Refresh the library before retrying.');
    } finally {
      if (backend instanceof LiveSpotifyBackend) backend.endChanges();
      setIsMutating(false);
    }
  }, [isMutating, isSyncingLive, library, pendingMutation, pushToast, scope, syncFromBackend]);

  // Leaving during a write would lose the record needed to undo it.
  useEffect(() => {
    if (!isMutating) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isMutating]);

  const undoAction = useCallback(
    async (actionId: string) => {
      const target = actionHistory.find((a) => a.id === actionId);
      if (!target || target.undone || isMutating || isSyncingLive) return;
      if (target !== actionHistory.find(a => !a.undone)) {
        pushToast('Undo newer edits first in Action History.');
        return;
      }
      const backend = backendRef.current;
      setIsMutating(true);
      try {
        if (backend instanceof LiveSpotifyBackend) {
          if (!target.liveUndo) throw new Error('No matching live edit found.');
          await backend.undoChanges(target.liveUndo);
        } else {
          await backend.restoreSnapshot({ ...target.beforeSnapshot, catalogTracks: library.catalogTracks });
        }
        setActionHistory((prev) => {
          const next = prev.map((a) => (a.id === actionId ? { ...a, undone: true } : a));
          if (backend.mode !== 'demo') void soundcheckDb.saveActionHistory(next);
          return next;
        });
        setToasts(prev => prev.filter(t => t.actionId !== target.id));
        try {
          await syncFromBackend(backend, target.liveUndo, true);
          pushToast('Undid “' + target.title + '”.');
        } catch {
          pushToast('Undo recorded but refresh or verification failed. Check Spotify before editing again.');
        }
      } catch (err) {
        // Remember how far a live undo got, so it can be tried again after a reload.
        if (backend.mode === 'live') void soundcheckDb.saveActionHistory(allActions);
        pushToast(err instanceof Error ? err.message : 'Restore failed. Refresh and try again.');
      } finally {
        setIsMutating(false);
      }
    },
    [actionHistory, allActions, isMutating, isSyncingLive, library.catalogTracks, pushToast, syncFromBackend],
  );

  const useLiveTopRankings = dataMode === 'live' && liveAnalyticsScope === 'live_api';

  const analytics = useMemo(
    () =>
      computeAnalytics(
        streams,
        library,
        dateRange,
        contentFilter,
        liveAnalyticsData,
        useLiveTopRankings,
      ),
    [streams, library, dateRange, contentFilter, liveAnalyticsData, useLiveTopRankings],
  );

  const persona = useMemo(() => buildAudioPersona(analytics, profile), [analytics, profile]);

  const value: SoundcheckContextValue = {
    route,
    navigate,
    dataMode,
    switchDataMode,
    restoring,
    uxMode,
    setUxMode,
    theme,
    setTheme,
    dateRange,
    setDateRange,
    contentFilter,
    setContentFilter,
    profile,
    streams,
    library,
    inferences,
    importSummary,
    hasExportVault,
    isImporting,
    importError,
    importFiles,
    purgeVault,
    auth,
    hasEnvClientId,
    hasConfiguredClientId,
    setClientId,
    signInWithSpotify,
    disconnectLive,
    refreshLiveSync,
    loadPlaylistItems,
    liveAnalyticsData,
    rankingsPreview,
    liveAnalyticsScope,
    setLiveAnalyticsScope,
    isSyncingLive,
    syncProgress,
    livePlayback,
    analytics,
    persona,
    folders,
    pinnedPlaylistIds,
    createFolder,
    togglePlaylistInFolder,
    togglePinPlaylist,
    pendingMutation,
    isMutating,
    requestMutation,
    confirmMutation,
    cancelMutation,
    actionHistory,
    historyOpen,
    setHistoryOpen,
    undoAction,
    activeEntity,
    openEntity: setActiveEntity,
    closeEntity: () => setActiveEntity(null),
    activeWizardId,
    openWizard: setActiveWizardId,
    closeWizard: () => setActiveWizardId(null),
    toasts,
    pushToast,
  };

  return <SoundcheckContext.Provider value={value}>{children}</SoundcheckContext.Provider>;
};

export function useSoundcheck(): SoundcheckContextValue {
  const ctx = useContext(SoundcheckContext);
  if (!ctx) throw new Error('useSoundcheck must be used inside SoundcheckProvider');
  return ctx;
}
