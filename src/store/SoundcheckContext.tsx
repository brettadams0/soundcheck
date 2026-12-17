import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActionRecord,
  AuditionItem,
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
  LiveSyncProgress,
  RoutePath,
  StreamEvent,
  ThemeMode,
  UserProfile,
  UxMode,
  VirtualFolder,
} from '../types/domain';
import { buildDemoDataset } from '../data/demoSeed';
import type { ISpotifyBackend, PlaybackState } from '../data/backend';
import { DemoLocalBackend } from '../data/demoBackend';
import { LiveSpotifyBackend, SpotifyApiError } from '../data/liveBackend';
import { buildLiveAnalyticsStreams, enrichFollowedShowsFromEpisodes } from '../data/liveAnalytics';
import { soundcheckDb } from '../data/db';
import {
  clearStoredAuth,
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
  plan: DryRunPlan;
  execute: (backend: ISpotifyBackend) => Promise<void>;
}

interface SoundcheckContextValue {
  route: RoutePath;
  navigate: (to: RoutePath) => void;
  dataMode: DataMode;
  switchDataMode: (mode: DataMode) => Promise<void>;
  resetDemoStudio: () => void;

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
  liveAnalyticsScope: LiveAnalyticsScope;
  setLiveAnalyticsScope: (scope: LiveAnalyticsScope) => Promise<void>;
  isSyncingLive: boolean;
  syncProgress: LiveSyncProgress | null;
  livePlayback: PlaybackState | null;

  musicBrainzEnabled: boolean;
  setMusicBrainzEnabled: (v: boolean) => void;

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

  // Embedded Audition Bar
  auditionItem: AuditionItem | null;
  auditionPlaying: boolean;
  startAudition: (item: AuditionItem) => void;
  toggleAuditionPlay: () => void;
  closeAudition: () => void;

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

export const SoundcheckProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialDemo = useMemo(() => buildDemoDataset(), []);
  const backendRef = useRef<ISpotifyBackend>(
    new DemoLocalBackend(initialDemo.profile, initialDemo.library, 'demo'),
  );

  const [route, setRoute] = useState<RoutePath>(readHashRoute);
  const [dataMode, setDataMode] = useState<DataMode>('demo');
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

  const [profile, setProfile] = useState<UserProfile>(initialDemo.profile);
  const [streams, setStreams] = useState<StreamEvent[]>(initialDemo.streams);
  const [library, setLibrary] = useState<LibrarySnapshot>(initialDemo.library);
  const [inferences, setInferences] = useState<string[]>(initialDemo.inferences);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [hasExportVault, setHasExportVault] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const [auth, setAuth] = useState<AuthState>(loadStoredAuth);
  const authRef = useRef<AuthState>(auth);
  authRef.current = auth;

  const [liveAnalyticsData, setLiveAnalyticsData] = useState<LiveAnalyticsData | null>(null);
  const [liveAnalyticsScope, setLiveAnalyticsScopeState] = useState<LiveAnalyticsScope>('live_api');
  const [isSyncingLive, setIsSyncingLive] = useState(false);
  const [syncProgress, setSyncProgress] = useState<LiveSyncProgress | null>(null);
  const [livePlayback, setLivePlayback] = useState<PlaybackState | null>(null);

  const [musicBrainzEnabled, setMusicBrainzEnabled] = useState(false);

  const [folders, setFolders] = useState<VirtualFolder[]>(initialDemo.defaultFolders);
  const [pinnedPlaylistIds, setPinnedPlaylistIds] = useState<string[]>(initialDemo.defaultPinned);

  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [actionHistory, setActionHistory] = useState<ActionRecord[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [activeEntity, setActiveEntity] = useState<EntityRef | null>(null);
  const [auditionItem, setAuditionItem] = useState<AuditionItem | null>(null);
  const [auditionPlaying, setAuditionPlaying] = useState(false);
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

  // Proactive & 401-triggered PKCE token refresh helper
  const performTokenRefresh = useCallback(async (sourceAuth: AuthState): Promise<string | null> => {
    if (!sourceAuth.refreshToken || !sourceAuth.clientId) return null;
    try {
      const refreshed = await refreshAccessToken(sourceAuth.refreshToken, sourceAuth.clientId);
      const nextAuth: AuthState = {
        status: 'connected',
        clientId: sourceAuth.clientId,
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken,
        expiresAt: refreshed.expiresAt,
      };
      authRef.current = nextAuth;
      setAuth(nextAuth);
      return refreshed.accessToken;
    } catch {
      clearStoredAuth();
      const cleared: AuthState = { status: 'disconnected', clientId: sourceAuth.clientId };
      authRef.current = cleared;
      setAuth(cleared);
      return null;
    }
  }, []);

  const createLiveBackendInstance = useCallback(
    (initialAuth: AuthState): LiveSpotifyBackend => {
      return new LiveSpotifyBackend(initialAuth.accessToken ?? '', {
        getAccessToken: async () => {
          const cur = authRef.current;
          if (cur.status === 'connected' && needsTokenRefresh(cur)) {
            const refreshed = await performTokenRefresh(cur);
            if (refreshed) return refreshed;
          }
          return authRef.current.accessToken ?? initialAuth.accessToken ?? '';
        },
        onUnauthorized: async () => {
          return performTokenRefresh(authRef.current);
        },
      });
    },
    [performTokenRefresh],
  );

  // Fast library sync (used after mutations/undo)
  const syncFromBackend = useCallback(async (backend: ISpotifyBackend) => {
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
    setProfile(prof);
    setLibrary((prev) => {
      // Preserve already-hydrated playlist items when live /me/playlists omits inline tracks
      const prevItemsById = new Map(prev.playlists.map((p) => [p.id, p.items]));
      const mergedPlaylists = playlists.map((pl) =>
        pl.items.length > 0 ? pl : { ...pl, items: prevItemsById.get(pl.id) ?? [] },
      );
      return {
        likedTracks,
        playlists: mergedPlaylists,
        followedShows,
        savedEpisodes,
        followedArtists,
        savedAlbums,
      };
    });
  }, []);

  // Full live Spotify hydration: profile + library + playlist tracks + live analytics streams + playback
  const hydrateLiveAccount = useCallback(
    async (live: LiveSpotifyBackend, preferHybridIfAvailable = true) => {
      setIsSyncingLive(true);
      const totalSteps = 8;
      let loadedCount = 0;

      const report = (stage: string, step: number, countDelta = 0) => {
        loadedCount += countDelta;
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
        setProfile(prof);

        report('Loading liked songs', 1);
        const likedTracks = await live.getLikedTracks((n) =>
          setSyncProgress({ stage: `Loading liked songs (${n})`, completedSteps: 1, totalSteps, itemsLoaded: n }),
        );
        report('Loading playlists', 2, likedTracks.length);

        const playlists = await live.getPlaylists((n) =>
          setSyncProgress({
            stage: `Loading playlists (${n})`,
            completedSteps: 2,
            totalSteps,
            itemsLoaded: loadedCount + n,
          }),
        );
        report('Loading podcasts & library', 3, playlists.length);

        const [followedShows, savedEpisodes, followedArtists, savedAlbums] = await Promise.all([
          live.getFollowedShows(),
          live.getSavedEpisodes(),
          live.getFollowedArtists(),
          live.getSavedAlbums(),
        ]);
        report(
          'Loading playlist tracks',
          4,
          followedShows.length + savedEpisodes.length + followedArtists.length + savedAlbums.length,
        );

        // Hydrate tracks for the first 8 playlists that don't include inline items
        const hydratedPlaylists = [...playlists];
        let hydratedCount = 0;
        for (let i = 0; i < hydratedPlaylists.length && hydratedCount < 8; i++) {
          const pl = hydratedPlaylists[i]!;
          if (pl.items.length === 0) {
            try {
              const items = await live.getPlaylistItems(pl.id);
              hydratedPlaylists[i] = { ...pl, items };
              hydratedCount++;
              setSyncProgress({
                stage: `Loading playlist tracks (${hydratedCount}/${Math.min(8, hydratedPlaylists.length)})`,
                completedSteps: 4,
                totalSteps,
                itemsLoaded: loadedCount + items.length,
              });
            } catch (err) {
              if (err instanceof SpotifyApiError && err.code === 'QUOTA_EXCEEDED') {
                throw err;
              }
              // Non-fatal on individual inaccessible playlists
            }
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
        setLibrary(nextLibrary);

        report('Fetching recent plays & top charts', 5);
        const liveAnalytics = await live.getLiveAnalyticsData(
          (p) => {
            setSyncProgress({
              stage: p.stage,
              completedSteps: 5 + Math.min(2, p.completedSteps),
              totalSteps,
              itemsLoaded: loadedCount + p.itemsLoaded,
            });
          },
          followedShows,
        );
        setLiveAnalyticsData(liveAnalytics);

        const enrichedShows = enrichFollowedShowsFromEpisodes(
          followedShows,
          liveAnalytics.showEpisodes ?? [],
        );
        const enrichedLibrary: LibrarySnapshot =
          enrichedShows === followedShows ? nextLibrary : { ...nextLibrary, followedShows: enrichedShows };
        if (enrichedLibrary !== nextLibrary) {
          setLibrary(enrichedLibrary);
        }

        // Build live streams, or combine with Export Vault in Hybrid Mode if present
        const vault = await soundcheckDb.loadExportVault();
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
          setLivePlayback(pb);
        } catch {
          setLivePlayback(null);
        }

        report('Spotify library synced', totalSteps);
        backendRef.current = live;
        setDataMode('live');
      } finally {
        setIsSyncingLive(false);
        setTimeout(() => setSyncProgress(null), 1200);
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
      setLibrary((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) => (pl.id === playlistId ? { ...pl, items } : pl)),
      }));
    } catch (err) {
      if (err instanceof SpotifyApiError && err.code === 'QUOTA_EXCEEDED') {
        pushToast(err.message);
      }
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
      if (savedFolders && savedFolders.length > 0) setFolders(savedFolders);
      if (savedPins) setPinnedPlaylistIds(savedPins);
      if (savedHistory) setActionHistory(savedHistory);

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
            const disconnected: AuthState = { status: 'disconnected', clientId: candidateAuth.clientId };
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
          // Safely stay in sample mode
          backendRef.current = new DemoLocalBackend(initialDemo.profile, initialDemo.library, 'demo');
          setDataMode('demo');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [createLiveBackendInstance, hydrateLiveAccount, initialDemo, performTokenRefresh, pushToast]);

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
      if (target === 'demo') {
        const fresh = buildDemoDataset();
        backendRef.current = new DemoLocalBackend(fresh.profile, fresh.library, 'demo');
        setProfile(fresh.profile);
        setStreams(fresh.streams);
        setLibrary(fresh.library);
        setInferences(fresh.inferences);
        setLiveAnalyticsData(null);
        setLivePlayback(null);
        setDataMode('demo');
        pushToast('Switched to sample library.');
        return;
      }

      if (target === 'export') {
        const vault = await soundcheckDb.loadExportVault();
        if (!vault) {
          navigate('/data');
          pushToast('Drop your Spotify export ZIP or JSON files to inspect your archive.');
          return;
        }
        const expProfile: UserProfile = {
          accountId: 'local_export',
          displayName: 'Local Export',
          externalUrl: 'https://open.spotify.com/',
        };
        backendRef.current = new DemoLocalBackend(expProfile, vault.library, 'export');
        setProfile(expProfile);
        setStreams(vault.streams);
        setLibrary(vault.library);
        setInferences(vault.inferences);
        setImportSummary(vault.importSummary);
        setLivePlayback(null);
        setDataMode('export');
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
    [createLiveBackendInstance, hasExportVault, hydrateLiveAccount, navigate, pushToast],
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

  const resetDemoStudio = useCallback(() => {
    const fresh = buildDemoDataset();
    backendRef.current = new DemoLocalBackend(fresh.profile, fresh.library, 'demo');
    setProfile(fresh.profile);
    setStreams(fresh.streams);
    setLibrary(fresh.library);
    setInferences(fresh.inferences);
    setLiveAnalyticsData(null);
    setLivePlayback(null);
    setDataMode('demo');
    setActionHistory([]);
    void soundcheckDb.saveActionHistory([]);
    pushToast('Sample library reset.');
  }, [pushToast]);

  const importFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setIsImporting(true);
      setImportError(null);
      try {
        const parsed = await parseSpotifyExportFiles(files);
        if (
          parsed.streams.length === 0 &&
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

        if (dataMode === 'live') {
          // Stay signed in to Spotify and automatically activate Hybrid Mode!
          setStreams(parsed.streams);
          setInferences(parsed.inferences);
          setLiveAnalyticsScopeState('hybrid_export');
          pushToast(
            `Hybrid mode active: combined ${parsed.summary.totalEventsKept.toLocaleString()} archived streams with your live Spotify account.`,
          );
        } else {
          const expProfile: UserProfile = {
            accountId: 'local_export',
            displayName: 'Local Export',
            externalUrl: 'https://open.spotify.com/',
          };
          backendRef.current = new DemoLocalBackend(expProfile, parsed.library, 'export');
          setProfile(expProfile);
          setStreams(parsed.streams);
          setLibrary(parsed.library);
          setInferences(parsed.inferences);
          setDataMode('export');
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
    [dataMode, pushToast],
  );

  const purgeVault = useCallback(async () => {
    await soundcheckDb.purgeAll();
    setHasExportVault(false);
    setImportSummary(null);
    setActionHistory([]);
    if (dataMode === 'export') {
      resetDemoStudio();
    } else if (dataMode === 'live' && liveAnalyticsScope === 'hybrid_export') {
      if (liveAnalyticsData) {
        setStreams(buildLiveAnalyticsStreams(liveAnalyticsData, library));
      }
      setLiveAnalyticsScopeState('live_api');
      pushToast('Local export cleared. Showing live Spotify data.');
    } else {
      pushToast('Local browser vault cleared.');
    }
  }, [dataMode, library, liveAnalyticsData, liveAnalyticsScope, pushToast, resetDemoStudio]);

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
      resetDemoStudio();
    }
    pushToast('Signed out of Spotify.');
  }, [dataMode, pushToast, resetDemoStudio]);

  // Folders & Pinning
  const createFolder = useCallback((name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setFolders((prev) => {
      const next = [...prev, { id: `fld_${Date.now()}`, name: clean, playlistIds: [] }];
      void soundcheckDb.saveFolders(next);
      return next;
    });
  }, []);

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
      void soundcheckDb.saveFolders(next);
      return next;
    });
  }, []);

  const togglePinPlaylist = useCallback((playlistId: string) => {
    setPinnedPlaylistIds((prev) => {
      const next = prev.includes(playlistId) ? prev.filter((id) => id !== playlistId) : [playlistId, ...prev];
      void soundcheckDb.savePinned(next);
      return next;
    });
  }, []);

  // Universal Dry-Run Diff -> Snapshot -> Execute -> Undo pipeline
  const requestMutation = useCallback(
    (plan: DryRunPlan, execute: (backend: ISpotifyBackend) => Promise<void>) => {
      setPendingMutation({ plan, execute });
    },
    [],
  );

  const cancelMutation = useCallback(() => {
    if (!isMutating) setPendingMutation(null);
  }, [isMutating]);

  const confirmMutation = useCallback(async () => {
    if (!pendingMutation || isMutating) return;
    setIsMutating(true);
    const backend = backendRef.current;
    const beforeSnapshot = backend.captureSnapshot();
    try {
      await pendingMutation.execute(backend);
      await syncFromBackend(backend);

      const record: ActionRecord = {
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        title: pendingMutation.plan.title,
        summary: pendingMutation.plan.summary,
        actionType: pendingMutation.plan.actionType,
        itemsAffected: pendingMutation.plan.diffs.length,
        beforeSnapshot,
        undone: false,
      };
      setActionHistory((prev) => {
        const next = [record, ...prev].slice(0, 25);
        void soundcheckDb.saveActionHistory(next);
        return next;
      });
      setPendingMutation(null);
      pushToast(`${record.title} applied.`, record.id);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Mutation failed.');
    } finally {
      setIsMutating(false);
    }
  }, [isMutating, pendingMutation, pushToast, syncFromBackend]);

  const undoAction = useCallback(
    async (actionId: string) => {
      const target = actionHistory.find((a) => a.id === actionId);
      if (!target || target.undone) return;
      const backend = backendRef.current;
      await backend.restoreSnapshot(target.beforeSnapshot);
      await syncFromBackend(backend);
      setActionHistory((prev) => {
        const next = prev.map((a) => (a.id === actionId ? { ...a, undone: true } : a));
        void soundcheckDb.saveActionHistory(next);
        return next;
      });
      pushToast(`Restored snapshot before "${target.title}".`);
    },
    [actionHistory, pushToast, syncFromBackend],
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

  const startAudition = useCallback((item: AuditionItem) => {
    setAuditionItem(item);
    setAuditionPlaying(true);
  }, []);

  const toggleAuditionPlay = useCallback(() => {
    setAuditionPlaying((p) => !p);
  }, []);

  const closeAudition = useCallback(() => {
    setAuditionPlaying(false);
    setAuditionItem(null);
  }, []);

  const value: SoundcheckContextValue = {
    route,
    navigate,
    dataMode,
    switchDataMode,
    resetDemoStudio,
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
    liveAnalyticsScope,
    setLiveAnalyticsScope,
    isSyncingLive,
    syncProgress,
    livePlayback,
    musicBrainzEnabled,
    setMusicBrainzEnabled,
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
    auditionItem,
    auditionPlaying,
    startAudition,
    toggleAuditionPlay,
    closeAudition,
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
