import type {
  Album,
  Artist,
  Episode,
  LibrarySnapshot,
  LiveAnalyticsData,
  LiveRankings,
  LiveUndo,
  LiveRecentPlay,
  LiveSyncProgress,
  LiveTopRange,
  Playlist,
  PlaylistItem,
  Show,
  Track,
  UserProfile,
} from '../types/domain';
import { inferGenresFromMetadata } from '../utils/musicTaxonomy';
import { recentSongMatches } from '../engines/managementEngine';
import type { ISpotifyBackend, PlaybackState } from './backend';

const API_BASE = 'https://api.spotify.com/v1';
const UNIFIED_LIBRARY_CHUNK = 40; // December 2026 unified /v1/me/library cap
const PLAYLIST_CHUNK = 100;
const SEARCH_LIMIT_CAP = 10; // December 2026 Personal Tier search limit cap

const MAX_LIKED_TRACKS = 2000;
const MAX_PLAYLISTS = 200;
const MAX_SAVED_EPISODES = 500;
const MAX_FOLLOWED_SHOWS = 200;
const MAX_SHOW_EPISODE_LOOKUPS = 15;
const MAX_FOLLOWED_ARTISTS = 200;
const MAX_SAVED_ALBUMS = 200;

export class SpotifyApiError extends Error {
  public readonly status: number;
  public readonly code: 'ALLOWLIST_403' | 'QUOTA_EXCEEDED' | 'RATE_LIMIT' | 'UNAUTHORIZED' | 'HTTP_ERROR';

  constructor(
    message: string,
    status: number,
    code: SpotifyApiError['code'],
  ) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = status;
    this.code = code;
  }
}

/** A 4xx reply means Spotify changed nothing. After any other failure the write may have gone through. */
const wasRejected = (err: unknown) => err instanceof SpotifyApiError && err.status >= 400 && err.status < 500;

const sameUris = (a: string[], b?: string[]) => !!b && a.length === b.length && a.every((uri, i) => uri === b[i]);

export interface LiveBackendOptions {
  fetchImpl?: typeof fetch;
  /** Optional proactive token provider (returns fresh access token, refreshing if near expiry). */
  getAccessToken?: () => Promise<string>;
  /** Called once on HTTP 401 to refresh the access token and retry the failed request. */
  onUnauthorized?: () => Promise<string | null>;
}

interface RawSpotifyPlaylistEntry {
  added_at?: string;
  added_by?: { id?: string };
  is_local?: boolean;
  item?: Record<string, unknown> | null;
  track?: Record<string, unknown> | null;
}

interface PlaylistVisibility {
  id?: string;
  owner?: { id?: string; account_id?: string };
  public?: boolean | null;
  collaborative?: boolean;
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

const safeFetch = async <T,>(fn: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (
      err instanceof SpotifyApiError &&
      (err.code === 'RATE_LIMIT' || err.code === 'QUOTA_EXCEEDED' || err.code === 'UNAUTHORIZED')
    ) {
      throw err;
    }
    return fallback;
  }
};

/**
 * December 2026 Spotify Web API Personal Tier compliant backend.
 * Uses ONLY active 2026 endpoints:
 * - PUT/DELETE /v1/me/library?uris= & GET /v1/me/library/contains?uris= (<= 40 URIs/call)
 * - POST /v1/me/playlists
 * - GET/POST/PUT/DELETE /v1/playlists/{id}/items?additional_types=track,episode
 * - Defensive entry.item ?? entry.track and playlist.items ?? playlist.tracks
 * - GET /v1/me/player/recently-played?limit=50, /v1/me/top/tracks, /v1/me/top/artists
 * - GET /v1/search capped at limit=10
 * - GET /v1/me reading immutable account_id ?? id
 * - Safe 204 No Content on /v1/me/player
 * - Burst 429 (Retry-After, <= 3 retries) vs QUOTA_EXCEEDED 429 (halt immediately)
 * - Automatic pre-expiry refresh & single 401 refresh retry
 */
export class LiveSpotifyBackend implements ISpotifyBackend {
  public readonly mode = 'live' as const;
  private accessToken: string;
  private fetchImpl: typeof fetch;
  private getAccessTokenHook?: () => Promise<string>;
  private onUnauthorizedHook?: () => Promise<string | null>;
  private cachedSnapshot: LibrarySnapshot = {
    likedTracks: [],
    playlists: [],
    followedShows: [],
    savedEpisodes: [],
    followedArtists: [],
    savedAlbums: [],
  };
  private cachedAccountId = '';
  private profileId = '';
  private journal?: LiveUndo;

  beginChanges() {
    this.journal = { removedUris: [], created: [], orders: [] };
    return this.journal;
  }

  endChanges() {
    this.journal = undefined;
  }

  // Only restore what this action changed. Never roll back an entire live account.
  async undoChanges(change: LiveUndo) {
    // Validate every playlist before writing, including copies created by a split.
    const toRestore: LiveUndo['orders'] = [];
    for (const order of change.orders) {
      const current = (await this.readPlaylistItems(order.id)).map(item => item.uri);
      // An undo that stopped part way leaves the first few batches of the original list.
      const halfRestored = order.restoring && current.length % PLAYLIST_CHUNK === 0
        && sameUris(current, order.before.slice(0, current.length));
      if (sameUris(current, order.before)) continue;
      if (!halfRestored && !sameUris(current, order.after) && !sameUris(current, order.maybe)) {
        throw new Error('This playlist changed since the edit. Refresh and review its order before making changes.');
      }
      if (!change.created.includes(order.id)) toRestore.push(order);
    }
    for (const order of toRestore) {
      order.restoring = true;
      await this.replacePlaylistItems(order.id, order.before);
    }
    for (const id of change.created) await this.deletePlaylist(id);
    if (change.removedUris.length) await this.saveUnifiedLibraryUris(change.removedUris);
  }

  private async prepareOrder(id: string) {
    if (!this.journal) return;
    if (this.journal.created.includes(id)) return this.journal.orders.find(order => order.id === id);
    const cached = this.cachedSnapshot.playlists.find(p => p.id === id);
    if (!cached || cached.readOnly) throw new Error('This playlist is read-only. Clone it first.');
    if (cached.itemsPending) throw new Error('Load the full playlist before editing.');
    const before = cached.items.map(item => item.uri);
    const current = await this.readPlaylistItems(id);
    if (current.some(item => item.isLocal || item.track?.isAvailable === false)) {
      throw new Error('Spotify cannot restore every item in this playlist. Edit a clean copy instead.');
    }
    if (before.length !== current.length || current.some((item, i) => item.uri !== before[i])) {
      throw new Error('Playlist changed. Refresh and preview again.');
    }
    return { id, name: cached.name, before, after: [...before] };
  }

  constructor(
    accessToken: string,
    fetchOrOptions: typeof fetch | LiveBackendOptions = {},
  ) {
    this.accessToken = accessToken;
    const rawFetch = typeof fetchOrOptions === 'function' ? fetchOrOptions : fetchOrOptions.fetchImpl;
    this.fetchImpl = rawFetch
      ? (input, init) => rawFetch(input, init)
      : (input, init) => globalThis.fetch(input, init);
    if (typeof fetchOrOptions !== 'function') {
      this.getAccessTokenHook = fetchOrOptions.getAccessToken;
      this.onUnauthorizedHook = fetchOrOptions.onUnauthorized;
    }
  }

  public setAccessToken(token: string): void {
    this.accessToken = token;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    attempt = 0,
    retriedAuth = false,
  ): Promise<T> {
    if (this.getAccessTokenHook && !retriedAuth) {
      const fresh = await this.getAccessTokenHook();
      if (fresh) this.accessToken = fresh;
    }

    const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
    if (!url.startsWith(API_BASE + '/')) throw new Error('Invalid Spotify pagination link.');
    const sentToken = this.accessToken;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${sentToken}`,
      ...(init.headers as Record<string, string> | undefined),
    };
    if (init.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const resp = await this.fetchImpl(url, { ...init, headers });

    // Safe 204 No Content handling (e.g. /v1/me/player when idle or PUT/DELETE mutations)
    if (resp.status === 204) {
      return null as T;
    }

    if (resp.status === 401) {
      if (!retriedAuth && this.onUnauthorizedHook) {
        // Another request may have finished rotating the token while this one was in flight.
        const refreshed = sentToken === this.accessToken
          ? await this.onUnauthorizedHook()
          : await this.getAccessTokenHook?.() ?? this.accessToken;
        if (refreshed) {
          this.accessToken = refreshed;
          return this.request<T>(path, init, attempt, true);
        }
      }
      throw new SpotifyApiError('Your Spotify session expired. Sign in again to reconnect.', 401, 'UNAUTHORIZED');
    }

    if (resp.status === 403) {
      throw new SpotifyApiError(
        `Spotify denied access (403). Check your account access and granted permissions. Some followed playlists restrict access to their contents.`,
        403,
        'ALLOWLIST_403',
      );
    }

    if (resp.status === 429) {
      const text = await resp.text();
      // Distinguish hard QUOTA_EXCEEDED 429 from transient burst rate-limit
      if (text.toUpperCase().includes('QUOTA_EXCEEDED')) {
        throw new SpotifyApiError(
          'Spotify daily API quota exceeded (QUOTA_EXCEEDED). Sync halted immediately to protect your quota.',
          429,
          'QUOTA_EXCEEDED',
        );
      }
      if (attempt < 3) {
        const header = Number(resp.headers.get('Retry-After') || NaN);
        const retrySec = Number.isFinite(header) ? header : 2 ** attempt;
        if (retrySec > 30) throw new SpotifyApiError('Spotify rate limit. Try again in ' + retrySec + ' seconds.', 429, 'RATE_LIMIT');
        const waitMs = Math.max(250, retrySec * 1000);
        await new Promise((r) => setTimeout(r, waitMs));
        return this.request<T>(path, init, attempt + 1, retriedAuth);
      }
      throw new SpotifyApiError('Spotify rate limit persisted after 3 retries.', 429, 'RATE_LIMIT');
    }

    // A failed append or reorder may have already reached Spotify. Never replay it blindly.
    if (resp.status >= 500 && attempt < 2 && (!init.method || init.method === 'GET')) {
      await new Promise(resolve => setTimeout(resolve, 300 * 2 ** attempt));
      return this.request<T>(path, init, attempt + 1, retriedAuth);
    }
    if (!resp.ok) {
      throw new SpotifyApiError(`Spotify request failed (HTTP ${resp.status}). Refresh before retrying.`, resp.status, 'HTTP_ERROR');
    }

    const contentType = resp.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return null as T;
    }
    return (await resp.json()) as T;
  }

  private mapTrack(raw: Record<string, unknown>, addedAt?: string): Track {
    const id = String(raw.id ?? raw.uri ?? Math.random());
    const uri = String(raw.uri ?? `spotify:track:${id}`);
    const artists = Array.isArray(raw.artists) ? (raw.artists as Record<string, unknown>[]) : [];
    const artistNames = artists.map((a) => String(a.name ?? 'Unknown Artist'));
    const artistIds = artists.map((a) => String(a.id ?? a.name ?? 'unknown'));
    const album = (raw.album as Record<string, unknown> | undefined) ?? {};
    const albumName = String(album.name ?? 'Single');
    const releaseDate = String(album.release_date ?? '');
    const releaseYear = Number(releaseDate.slice(0, 4)) || 0;
    const extIds = (raw.external_ids as Record<string, unknown> | undefined) ?? {};
    const images = Array.isArray(album.images) ? (album.images as { url?: string }[]) : [];
    const genres = inferGenresFromMetadata(artistNames[0] ?? '', albumName);

    return {
      id,
      uri,
      name: String(raw.name ?? 'Untitled Track'),
      artistIds,
      artistNames: artistNames.length > 0 ? artistNames : ['Unknown Artist'],
      albumId: String(album.id ?? `alb_${id}`),
      albumName,
      releaseYear,
      durationMs: Number(raw.duration_ms ?? 0),
      isrc: typeof extIds.isrc === 'string' ? extIds.isrc : undefined,
      genres,
      addedAt,
      explicit: Boolean(raw.explicit),
      isLocal: Boolean(raw.is_local) || uri.startsWith('spotify:local:'),
      isAvailable: raw.is_playable !== false,
      imageUrl: images[0]?.url,
      spotifyUrl: `https://open.spotify.com/track/${id}`,
    };
  }

  private mapArtist(raw: Record<string, unknown>, followed = false): Artist {
    const id = String(raw.id ?? '');
    const name = String(raw.name ?? 'Unknown Artist');
    const images = Array.isArray(raw.images) ? (raw.images as { url?: string }[]) : [];
    // 2026 compliance: never assume Artist.genres or popularity exist on Personal Tier
    const rawGenres = Array.isArray(raw.genres) ? (raw.genres as string[]) : [];
    return {
      id,
      uri: String(raw.uri ?? `spotify:artist:${id}`),
      name,
      genres: inferGenresFromMetadata(name, '', rawGenres),
      followed,
      obscurityHint: 52,
      imageUrl: images[0]?.url,
      spotifyUrl: `https://open.spotify.com/artist/${id}`,
    };
  }

  private mapEpisode(
    raw: Record<string, unknown>,
    addedAt?: string,
    fallbackShow?: Pick<Show, 'id' | 'name' | 'publisher' | 'imageUrl'>,
    saved = true,
  ): Episode {
    const id = String(raw.id ?? raw.uri ?? Math.random());
    const show = (raw.show as Record<string, unknown> | undefined) ?? {};
    const hasResumePoint = typeof raw.resume_point === 'object' && raw.resume_point !== null;
    const rp = (hasResumePoint ? (raw.resume_point as Record<string, unknown>) : {}) as Record<string, unknown>;
    const validProgress = typeof rp.fully_played === 'boolean' &&
      typeof rp.resume_position_ms === 'number' && Number.isFinite(rp.resume_position_ms) && rp.resume_position_ms >= 0;
    const epImages = Array.isArray(raw.images) ? (raw.images as { url?: string }[]) : [];
    const showImages = Array.isArray(show.images) ? (show.images as { url?: string }[]) : [];

    return {
      id,
      uri: String(raw.uri ?? `spotify:episode:${id}`),
      name: String(raw.name ?? 'Untitled Episode'),
      showId: String(show.id ?? fallbackShow?.id ?? 'unknown_show'),
      showName: String(show.name ?? fallbackShow?.name ?? 'Podcast'),
      publisher: String(show.publisher ?? fallbackShow?.publisher ?? 'Independent'),
      description: String(raw.description ?? ''),
      releaseDate: String(raw.release_date ?? ''),
      addedAt,
      durationMs: Number(raw.duration_ms ?? 0),
      resumePoint: {
        fullyPlayed: validProgress && Boolean(rp.fully_played),
        resumePositionMs: validProgress ? Number(rp.resume_position_ms) : 0,
      },
      hasResumePoint: validProgress,
      saved,
      imageUrl: epImages[0]?.url ?? showImages[0]?.url ?? fallbackShow?.imageUrl,
      spotifyUrl: `https://open.spotify.com/episode/${id}`,
    };
  }

  public async getProfile(): Promise<UserProfile> {
    const data = await this.request<Record<string, unknown>>('/me');
    // 2026 compliance: read immutable account_id first, falling back to id
    const accountId = String(data.account_id ?? data.id ?? 'spotify_user');
    const images = Array.isArray(data.images) ? (data.images as { url?: string }[]) : [];
    this.cachedAccountId = accountId;
    this.profileId = String(data.id ?? '');
    return {
      accountId,
      displayName: String(data.display_name ?? accountId),
      avatarUrl: images[0]?.url,
      country: typeof data.country === 'string' ? data.country : undefined,
      product: typeof data.product === 'string' ? data.product : undefined,
      externalUrl: (data.external_urls as { spotify?: string } | undefined)?.spotify,
    };
  }

  public async getLikedTracks(onProgress?: (loaded: number) => void): Promise<Track[]> {
    const out: Track[] = [];
    let nextPath: string | null = '/me/tracks?limit=50';
    const pages = new Set<string>();
    while (nextPath && out.length < MAX_LIKED_TRACKS) {
      if (pages.has(nextPath)) throw new Error('Spotify repeated a page. Refresh and try again.');
      pages.add(nextPath);
      const page: { items?: { added_at?: string; track?: Record<string, unknown> }[]; next?: string | null } =
        await this.request(nextPath);
      for (const row of page.items ?? []) {
        if (row?.track && (row.track.uri || row.track.id)) out.push(this.mapTrack(row.track, row.added_at));
      }
      if (out.length > MAX_LIKED_TRACKS) out.length = MAX_LIKED_TRACKS;
      onProgress?.(out.length);
      nextPath = page.next ?? null;
    }
    this.cachedSnapshot.likedTracks = out;
    return out;
  }

  // 2026 Unified Library PUT /v1/me/library?uris= (chunked <= 40)
  public async saveTracks(uris: string[]): Promise<void> {
    for (const batch of chunkArray(uris, UNIFIED_LIBRARY_CHUNK)) {
      const qs = encodeURIComponent(batch.join(','));
      await this.request(`/me/library?uris=${qs}`, { method: 'PUT' });
    }
  }

  // 2026 Unified Library DELETE /v1/me/library?uris= (chunked <= 40)
  async verifyStaleRemoval(uris: string[]) {
    const matchesRecent = recentSongMatches(await this.getRecentlyPlayed());
    const liked = new Map(this.cachedSnapshot.likedTracks.map(track => [track.uri, track]));
    if (uris.some(uri => matchesRecent(uri, liked.get(uri)))) {
      throw new Error('A selected song was recently played. Refresh your library and preview again.');
    }
  }

  public async removeTracks(uris: string[]): Promise<void> {
    await this.removeFromLibrary(uris);
  }

  public async checkLibraryContains(uris: string[]): Promise<boolean[]> {
    const results: boolean[] = [];
    for (const batch of chunkArray(uris, UNIFIED_LIBRARY_CHUNK)) {
      const qs = encodeURIComponent(batch.join(','));
      const flags = await this.request<boolean[]>(`/me/library/contains?uris=${qs}`);
      results.push(...(flags ?? []));
    }
    return results;
  }

  public async getPlaylists(onProgress?: (loaded: number) => void): Promise<Playlist[]> {
    const out: Playlist[] = [];
    let nextPath: string | null = '/me/playlists?limit=50';
    const pages = new Set<string>();
    while (nextPath && out.length < MAX_PLAYLISTS) {
      if (pages.has(nextPath)) throw new Error('Spotify repeated a page. Refresh and try again.');
      pages.add(nextPath);
      const page: { items?: Record<string, unknown>[]; next?: string | null } =
        await this.request(nextPath);
      for (const raw of page.items ?? []) {
        if (!raw?.id) continue;
        const id = String(raw.id ?? '');
        const owner = (raw.owner as Record<string, unknown> | undefined) ?? {};
        const ownerId = String(owner.account_id ?? owner.id ?? '');
        const collaborative = Boolean(raw.collaborative);
        const readOnly = !ownerId || (ownerId !== this.cachedAccountId && ownerId !== this.profileId);
        const images = Array.isArray(raw.images) ? (raw.images as { url?: string }[]) : [];
        // Defensive playlist.items ?? playlist.tracks check
        const container = (raw.items ?? raw.tracks) as { total?: number; next?: string; items?: RawSpotifyPlaylistEntry[] } | undefined;
        const rows = container?.items;
        const complete = Array.isArray(rows) && !container?.next && (container?.total ?? rows.length) === rows.length
          && rows.every(row => (row?.item ?? row?.track)?.uri);
        const inlineItems = complete ? this.mapPlaylistEntries(rows) : [];

        out.push({
          id,
          uri: String(raw.uri ?? `spotify:playlist:${id}`),
          name: String(raw.name ?? 'Untitled Playlist'),
          description: String(raw.description ?? ''),
          ownerId,
          ownerName: String(owner.display_name ?? ownerId),
          collaborative,
          isPublic: Boolean(raw.public),
          readOnly,
          snapshotId: String(raw.snapshot_id ?? ''),
          coverDataUrl: images[0]?.url,
          items: inlineItems,
          itemCount: container?.total,
          itemsPending: !complete && container?.total !== 0,
          spotifyUrl: `https://open.spotify.com/playlist/${id}`,
        });
      }
      if (out.length > MAX_PLAYLISTS) out.length = MAX_PLAYLISTS;
      onProgress?.(out.length);
      nextPath = page.next ?? null;
    }
    // A refresh may reuse hydrated items only for unchanged, known snapshots.
    const previous = new Map(this.cachedSnapshot.playlists.map(pl => [pl.id, pl]));
    for (const pl of out) {
      const old = previous.get(pl.id);
      if (old && pl.snapshotId && old.snapshotId === pl.snapshotId && pl.itemsPending && !old.itemsPending) {
        pl.items = old.items;
        pl.itemsPending = false;
      }
    }
    this.cachedSnapshot.playlists = out.map(pl => ({ ...pl }));
    return out;
  }

  private mapPlaylistEntries(entries: RawSpotifyPlaylistEntry[]): PlaylistItem[] {
    return entries
      .map((entry, idx): PlaylistItem | null => {
        // 2026 defensive fallback: entry.item ?? entry.track
        const entity = entry.item ?? entry.track;
        if (!entity) return null;
        const type = String(entity.type ?? 'track');
        if (type === 'episode') {
          const ep = this.mapEpisode(entity, entry.added_at, undefined, false);
          return {
            uid: `live_${ep.id}_${idx}`,
            itemType: 'episode',
            uri: ep.uri,
            addedAt: entry.added_at ?? new Date().toISOString(),
            addedBy: entry.added_by?.id,
            episode: ep,
          };
        }
        const tr = this.mapTrack(entity, entry.added_at);
        return {
          uid: `live_${tr.id}_${idx}`,
          itemType: 'track',
          uri: tr.uri,
          addedAt: entry.added_at ?? new Date().toISOString(),
          addedBy: entry.added_by?.id,
          isLocal: entry.is_local || tr.isLocal,
          track: tr,
        };
      })
      .filter((x): x is PlaylistItem => x !== null);
  }

  // 2026 active endpoint: GET /v1/playlists/{id}/items?additional_types=track,episode
  public async getPlaylistItems(playlistId: string): Promise<PlaylistItem[]> {
    const items = await this.readPlaylistItems(playlistId);
    const cached = this.cachedSnapshot.playlists.find(p => p.id === playlistId);
    if (cached) {
      cached.items = items;
      cached.itemCount = items.length;
      cached.itemsPending = false;
    }
    return items;
  }

  // Validation reads must never change the baseline used to build the preview.
  private async readPlaylistItems(playlistId: string): Promise<PlaylistItem[]> {
    const collected: PlaylistItem[] = [];
    const pages = new Set<string>();
    let total: number | undefined;
    let nextPath: string | null = `/playlists/${encodeURIComponent(playlistId)}/items?additional_types=track,episode&limit=50`;
    while (nextPath) {
      if (pages.has(nextPath)) throw new Error('Spotify repeated a page. Refresh and try again.');
      pages.add(nextPath);
      const page: { items?: RawSpotifyPlaylistEntry[]; next?: string | null; total?: number } =
        await this.request(nextPath);
      if (!Array.isArray(page?.items)) throw new Error('Incomplete playlist response. Refresh before editing.');
      total ??= page.total;
      const rows = page.items;
      if (rows.some(row => !(row?.item ?? row?.track)?.uri)) {
        throw new Error('Spotify returned hidden or empty playlist entries. Editing is disabled to protect the original order.');
      }
      const offset = collected.length;
      collected.push(...this.mapPlaylistEntries(rows).map((item, index) => ({ ...item, uid: 'live_' + item.uri + '_' + (offset + index) })));
      nextPath = page.next ?? null;
    }
    if (total !== undefined && total !== collected.length) {
      throw new Error('Playlist size changed or entries are missing. Refresh before editing.');
    }
    return collected;
  }

  private ownsPlaylist(row: PlaylistVisibility): boolean {
    const owner = row.owner?.account_id ?? row.owner?.id;
    return !!owner && (owner === this.cachedAccountId || owner === this.profileId);
  }

  // The creation response can say private even when both subsequent reads say public.
  private async verifyNewPrivatePlaylist(id: string): Promise<void> {
    const matches = (row: PlaylistVisibility | null | undefined) =>
      row?.id === id && this.ownsPlaylist(row) && row.public === false && row.collaborative === false;
    const error = new Error('Spotify did not confirm a private playlist. No tracks were added. Check privacy in Spotify or undo the empty playlist.');
    const detail = await this.request<PlaylistVisibility>('/playlists/' + encodeURIComponent(id), { cache: 'no-store' });
    if (!matches(detail)) throw error;
    let path: string | null = '/me/playlists?limit=50';
    for (let page = 0; path && page < MAX_PLAYLISTS / 50; page++) {
      const result: { items?: PlaylistVisibility[]; next?: string | null } =
        await this.request(path, { cache: 'no-store' });
      const row = result?.items?.find(item => item?.id === id);
      if (row) {
        if (!matches(row)) throw error;
        return;
      }
      path = result?.next ?? null;
    }
    throw error;
  }

  // 2026 active endpoint: POST /v1/me/playlists (NEVER /users/{id}/playlists)
  public async createPlaylist(input: {
    name: string;
    description?: string;
    isPublic?: boolean;
  }): Promise<Playlist> {
    if (!this.cachedAccountId) await this.getProfile();
    const isPublic = input.isPublic === true;
    const description = input.description ?? 'Created with Soundcheck';
    const created = await this.request<PlaylistVisibility & Record<string, unknown>>('/me/playlists', {
      method: 'POST',
      body: JSON.stringify({
        name: isPublic ? input.name : 'Soundcheck',
        description: isPublic ? description : '',
        public: isPublic,
      }),
    }).catch((err: unknown) => {
      if (wasRejected(err)) throw err;
      throw new Error(`Spotify did not confirm the new playlist. Look for an empty playlist named "${isPublic ? input.name : 'Soundcheck'}" in Spotify before you try again.`);
    });
    const id = String(created.id ?? '');
    if (!id) throw new Error('Spotify did not return the new playlist ID. Refresh before creating another copy.');
    if (!this.ownsPlaylist(created) || this.cachedSnapshot.playlists.some(p => p.id === id) || this.journal?.created.includes(id)) {
      throw new Error('Spotify did not confirm a new playlist owned by you. Check Spotify before retrying.');
    }
    // Record the empty list before the follow-up reads so a partial action has a safe undo.
    this.journal?.created.push(id);
    this.journal?.orders.push({ id, name: isPublic ? input.name : 'Soundcheck', before: [], after: [] });
    if (!isPublic) {
      if (created.public !== false || created.collaborative !== false) {
        throw new Error('Spotify did not confirm private creation. Undo the empty playlist before retrying.');
      }
      await this.verifyNewPrivatePlaylist(id);
      await this.updatePlaylistDetails(id, { name: input.name, description, isPublic: false });
      const order = this.journal?.orders.find(entry => entry.id === id);
      if (order) order.name = input.name;
      await this.verifyNewPrivatePlaylist(id);
    }
    return {
      id,
      uri: String(created.uri ?? `spotify:playlist:${id}`),
      name: input.name,
      description,
      ownerId: this.cachedAccountId,
      ownerName: 'You',
      collaborative: false,
      isPublic: Boolean(created.public),
      readOnly: false,
      snapshotId: String(created.snapshot_id ?? ''),
      items: [],
      spotifyUrl: `https://open.spotify.com/playlist/${id}`,
    };
  }

  public async updatePlaylistDetails(
    playlistId: string,
    input: { name?: string; description?: string; isPublic?: boolean },
  ): Promise<void> {
    await this.request(`/playlists/${encodeURIComponent(playlistId)}`, {
      method: 'PUT',
      body: JSON.stringify({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.isPublic !== undefined ? { public: input.isPublic } : {}),
      }),
    });
  }

  // 2026 active endpoint: POST /v1/playlists/{id}/items
  public async addPlaylistItems(playlistId: string, uris: string[], position?: number): Promise<void> {
    const order = await this.prepareOrder(playlistId);
    await this.appendBatches(playlistId, uris, position, order);
  }

  /** Sends one change to a playlist's items and records the resulting list, so it can be undone. */
  private async writeItems(id: string, method: 'POST' | 'PUT', body: object, order: LiveUndo['orders'][number] | undefined, next: string[]) {
    const record = () => {
      if (order && !this.journal?.orders.includes(order)) this.journal?.orders.push(order);
    };
    try {
      await this.request(`/playlists/${encodeURIComponent(id)}/items`, { method, body: JSON.stringify(body) });
    } catch (err) {
      if (order && !wasRejected(err)) {
        order.maybe = next;
        record();
      }
      throw err;
    }
    if (order) {
      order.after = next;
      record();
    }
  }

  private async appendBatches(id: string, uris: string[], position?: number, order?: LiveUndo['orders'][number]) {
    if (uris.some(uri => uri.startsWith('spotify:local:'))) throw new Error('Spotify cannot add local files.');
    for (const batch of chunkArray(uris, PLAYLIST_CHUNK)) {
      const next = [...(order?.after ?? [])];
      next.splice(position ?? next.length, 0, ...batch);
      await this.writeItems(id, 'POST', { uris: batch, position }, order, next);
      if (position !== undefined) position += batch.length;
    }
  }

  public async removePlaylistItems(id: string, uris: string[], positions?: number[]): Promise<void> {
    // URI-only deletes can erase the first copy too. Write the exact retained sequence.
    const playlist = this.cachedSnapshot.playlists.find(p => p.id === id);
    if (!playlist || playlist.readOnly) throw new Error('Select an editable playlist.');
    if (positions && (positions.length !== uris.length || positions.some((p, i) => playlist.items[p]?.uri !== uris[i]))) {
      throw new Error('Playlist changed. Preview again.');
    }
    const indices = new Set(positions);
    const removed = new Set(uris);
    const retained = playlist.items.filter((item, i) => positions ? !indices.has(i) : !removed.has(item.uri));
    await this.replacePlaylistItems(id, retained.map(item => item.uri));
  }

  // 2026 active endpoint: PUT /v1/playlists/{id}/items
  public async reorderPlaylistItems(
    playlistId: string,
    rangeStart: number,
    insertBefore: number,
    rangeLength = 1,
  ): Promise<void> {
    const order = await this.prepareOrder(playlistId);
    const next = [...(order?.after ?? [])];
    const moved = next.splice(rangeStart, rangeLength);
    next.splice(insertBefore > rangeStart ? insertBefore - rangeLength : insertBefore, 0, ...moved);
    await this.writeItems(playlistId, 'PUT', {
      range_start: rangeStart,
      insert_before: insertBefore,
      range_length: rangeLength,
    }, order, next);
  }

  public async replacePlaylistItems(playlistId: string, uris: string[]): Promise<void> {
    if (uris.some(uri => uri.startsWith('spotify:local:'))) throw new Error('Spotify cannot restore local files.');
    const order = await this.prepareOrder(playlistId);
    const first = uris.slice(0, PLAYLIST_CHUNK);
    await this.writeItems(playlistId, 'PUT', { uris: first }, order, first);
    await this.appendBatches(playlistId, uris.slice(PLAYLIST_CHUNK), undefined, order);
  }

  public async clonePlaylist(playlistId: string, newName: string): Promise<Playlist> {
    const source = this.cachedSnapshot.playlists.find(pl => pl.id === playlistId);
    const items = await this.readPlaylistItems(playlistId);
    if (source && (source.itemsPending || source.items.length !== items.length ||
      items.some((item, index) => item.uri !== source.items[index]?.uri))) {
      throw new Error('Playlist changed. Refresh and preview the copy again.');
    }
    if (items.some(i => i.isLocal || i.track?.isAvailable === false)) throw new Error('Spotify cannot copy every item in this playlist.');
    const created = await this.createPlaylist({
      name: newName,
      description: 'Cloned in Soundcheck',
      isPublic: false,
    });
    const uris = items.filter((i) => !i.isLocal).map((i) => i.uri);
    if (uris.length > 0) {
      await this.addPlaylistItems(created.id, uris);
    }
    return { ...created, items };
  }

  // 2026 Unified Library unfollow playlist: DELETE /v1/me/library?uris=spotify:playlist:{id}
  public async deletePlaylist(playlistId: string): Promise<void> {
    const uri = playlistId.startsWith('spotify:playlist:') ? playlistId : `spotify:playlist:${playlistId}`;
    await this.removeFromLibrary([uri]);
  }

  public async uploadPlaylistCover(playlistId: string, jpegDataUrl: string): Promise<void> {
    const base64Body = jpegDataUrl.includes(',') ? jpegDataUrl.split(',')[1]! : jpegDataUrl;
    const approxBytes = Math.ceil((base64Body.length * 3) / 4);
    if (approxBytes > 256 * 1024) {
      throw new Error('Cover image exceeds Spotify 256 KB JPEG limit.');
    }
    await this.request(`/playlists/${encodeURIComponent(playlistId)}/images`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: base64Body,
    });
  }

  public async getSavedAlbums(onProgress?: (loaded: number) => void): Promise<Album[]> {
    const out: Album[] = [];
    let nextPath: string | null = '/me/albums?limit=50';
    const pages = new Set<string>();
    while (nextPath && out.length < MAX_SAVED_ALBUMS) {
      if (pages.has(nextPath)) throw new Error('Spotify repeated a page. Refresh and try again.');
      pages.add(nextPath);
      const page: {
        items?: { added_at?: string; album?: Record<string, unknown> }[];
        next?: string | null;
      } = await this.request(nextPath);
      for (const r of page.items ?? []) {
        if (!r?.album) continue;
        const a = r.album;
        const id = String(a.id ?? '');
        const artists = Array.isArray(a.artists) ? (a.artists as Record<string, unknown>[]) : [];
        const artistName = String(artists[0]?.name ?? 'Unknown');
        const images = Array.isArray(a.images) ? (a.images as { url?: string }[]) : [];
        out.push({
          id,
          uri: String(a.uri ?? `spotify:album:${id}`),
          name: String(a.name ?? 'Untitled Album'),
          artistId: String(artists[0]?.id ?? 'unknown'),
          artistName,
          releaseYear: Number(String(a.release_date ?? '').slice(0, 4)) || 0,
          totalTracks: Number(a.total_tracks ?? 10),
          saved: true,
          addedAt: r.added_at,
          genres: inferGenresFromMetadata(artistName, String(a.name ?? '')),
          imageUrl: images[0]?.url,
          spotifyUrl: `https://open.spotify.com/album/${id}`,
        });
      }
      if (out.length > MAX_SAVED_ALBUMS) out.length = MAX_SAVED_ALBUMS;
      onProgress?.(out.length);
      nextPath = page.next ?? null;
    }
    this.cachedSnapshot.savedAlbums = out;
    return out;
  }

  public async removeSavedAlbums(uris: string[]): Promise<void> {
    await this.removeFromLibrary(uris);
  }

  public async getFollowedArtists(onProgress?: (loaded: number) => void): Promise<Artist[]> {
    const out: Artist[] = [];
    let nextPath: string | null = '/me/following?type=artist&limit=50';
    const pages = new Set<string>();
    while (nextPath && out.length < MAX_FOLLOWED_ARTISTS) {
      if (pages.has(nextPath)) throw new Error('Spotify repeated a page. Refresh and try again.');
      pages.add(nextPath);
      const page: {
        artists?: { items?: Record<string, unknown>[]; next?: string | null };
      } = await this.request(nextPath);
      for (const a of page.artists?.items ?? []) {
        if (!a) continue;
        out.push(this.mapArtist(a, true));
      }
      if (out.length > MAX_FOLLOWED_ARTISTS) out.length = MAX_FOLLOWED_ARTISTS;
      onProgress?.(out.length);
      nextPath = page.artists?.next ?? null;
    }
    this.cachedSnapshot.followedArtists = out;
    return out;
  }

  public async unfollowArtists(uris: string[]): Promise<void> {
    await this.removeFromLibrary(uris);
  }

  public async getFollowedShows(onProgress?: (loaded: number) => void): Promise<Show[]> {
    const out: Show[] = [];
    let nextPath: string | null = '/me/shows?limit=50';
    const pages = new Set<string>();
    while (nextPath && out.length < MAX_FOLLOWED_SHOWS) {
      if (pages.has(nextPath)) throw new Error('Spotify repeated a page. Refresh and try again.');
      pages.add(nextPath);
      const page: {
        items?: { added_at?: string; show?: Record<string, unknown> }[];
        next?: string | null;
      } = await this.request(nextPath);
      for (const r of page.items ?? []) {
        if (!r?.show) continue;
        const s = r.show;
        const id = String(s.id ?? '');
        const images = Array.isArray(s.images) ? (s.images as { url?: string }[]) : [];
        out.push({
          id,
          uri: String(s.uri ?? `spotify:show:${id}`),
          name: String(s.name ?? 'Untitled Show'),
          publisher: String(s.publisher ?? 'Independent'),
          category: 'Podcast',
          description: String(s.description ?? ''),
          totalEpisodes: Number(s.total_episodes ?? 0),
          lastReleaseDate: '',
          followed: true,
          avgEpisodeMin: 40,
          imageUrl: images[0]?.url,
          spotifyUrl: `https://open.spotify.com/show/${id}`,
        });
      }
      if (out.length > MAX_FOLLOWED_SHOWS) out.length = MAX_FOLLOWED_SHOWS;
      onProgress?.(out.length);
      nextPath = page.next ?? null;
    }
    this.cachedSnapshot.followedShows = out;
    return out;
  }

  public async unfollowShows(uris: string[]): Promise<void> {
    await this.removeFromLibrary(uris);
  }

  public async getSavedEpisodes(onProgress?: (loaded: number) => void): Promise<Episode[]> {
    const out: Episode[] = [];
    let nextPath: string | null = '/me/episodes?limit=50';
    const pages = new Set<string>();
    while (nextPath && out.length < MAX_SAVED_EPISODES) {
      if (pages.has(nextPath)) throw new Error('Spotify repeated a page. Refresh and try again.');
      pages.add(nextPath);
      const page: {
        items?: { added_at?: string; episode?: Record<string, unknown> }[];
        next?: string | null;
      } = await this.request(nextPath);
      for (const r of page.items ?? []) {
        if (r?.episode) out.push(this.mapEpisode(r.episode, r.added_at));
      }
      if (out.length > MAX_SAVED_EPISODES) out.length = MAX_SAVED_EPISODES;
      onProgress?.(out.length);
      nextPath = page.next ?? null;
    }
    this.cachedSnapshot.savedEpisodes = out;
    return out;
  }

  public async removeSavedEpisodes(uris: string[]): Promise<void> {
    await this.removeFromLibrary(uris);
  }

  public async saveEpisodes(uris: string[]): Promise<void> {
    for (const batch of chunkArray(uris, UNIFIED_LIBRARY_CHUNK)) {
      await this.request(`/me/library?uris=${encodeURIComponent(batch.join(','))}`, { method: 'PUT' });
    }
  }

  public async getShowEpisodes(show: Show, limit = 20): Promise<Episode[]> {
    const safeLimit = Math.min(50, Math.max(1, limit));
    const page = await this.request<{
      items?: (Record<string, unknown> | null)[];
    }>(`/shows/${encodeURIComponent(show.id)}/episodes?limit=${safeLimit}`);
    const out: Episode[] = [];
    for (const raw of page?.items ?? []) {
      if (!raw) continue;
      out.push(this.mapEpisode(raw, undefined, show, false));
    }
    return out;
  }

  // Live Analytics endpoints (active in December 2026 Spotify Web API)
  // Note: Spotify's /me/player/recently-played strictly returns music tracks (not podcast episodes);
  // episode detection here is defensive in case Spotify ever includes episode items.
  public async getRecentlyPlayed(): Promise<LiveRecentPlay[]> {
    const page = await this.request<{
      items?: { played_at?: string; track?: Record<string, unknown> | null; item?: Record<string, unknown> | null }[];
    }>('/me/player/recently-played?limit=50');
    const out: LiveRecentPlay[] = [];
    for (const row of page?.items ?? []) {
      const entity = row?.track ?? row?.item;
      if (!entity) continue;
      const playedAt = String(row.played_at ?? '');
      if (String(entity.type ?? 'track') === 'episode') {
        out.push({ playedAt, episode: this.mapEpisode(entity, undefined, undefined, false) });
      } else {
        out.push({ playedAt, track: this.mapTrack(entity) });
      }
    }
    return out;
  }

  public async getTopTracks(timeRange: LiveTopRange): Promise<Track[]> {
    const page = await this.request<{ items?: Record<string, unknown>[] }>(
      `/me/top/tracks?time_range=${encodeURIComponent(timeRange)}&limit=50`,
    );
    return (page?.items ?? []).map((t) => this.mapTrack(t));
  }

  public async getTopArtists(timeRange: LiveTopRange): Promise<Artist[]> {
    const page = await this.request<{ items?: Record<string, unknown>[] }>(
      `/me/top/artists?time_range=${encodeURIComponent(timeRange)}&limit=50`,
    );
    return (page?.items ?? []).map((a) => this.mapArtist(a, false));
  }

  public async getLiveRankings(): Promise<LiveRankings> {
    const [shortTracks, medTracks, longTracks] = await Promise.all([
      safeFetch(() => this.getTopTracks('short_term'), []),
      safeFetch(() => this.getTopTracks('medium_term'), []),
      safeFetch(() => this.getTopTracks('long_term'), []),
    ]);

    const [shortArtists, medArtists, longArtists] = await Promise.all([
      safeFetch(() => this.getTopArtists('short_term'), []),
      safeFetch(() => this.getTopArtists('medium_term'), []),
      safeFetch(() => this.getTopArtists('long_term'), []),
    ]);

    return {
      topTracks: {
        short_term: shortTracks,
        medium_term: medTracks,
        long_term: longTracks,
      },
      topArtists: {
        short_term: shortArtists,
        medium_term: medArtists,
        long_term: longArtists,
      },
    };
  }

  public async getLiveAnalyticsData(
    onProgress?: (progress: LiveSyncProgress) => void,
    followedShows?: Show[],
    rankings?: LiveRankings,
  ): Promise<LiveAnalyticsData> {
    const showsToCheck = (followedShows ?? this.cachedSnapshot.followedShows).slice(0, MAX_SHOW_EPISODE_LOOKUPS);
    const totalSteps = showsToCheck.length > 0 ? 2 : 1;
    const top = rankings ?? await this.getLiveRankings();
    onProgress?.({ stage: 'Loading recently played tracks', completedSteps: 0, totalSteps, itemsLoaded: 0 });
    const recentResult = await safeFetch<LiveRecentPlay[] | null>(() => this.getRecentlyPlayed(), null);
    const recentlyPlayed = recentResult ?? [];

    // Fetch recent episodes for followed shows to read resume_point progress and real release dates
    const showEpisodes: Episode[] = [];
    if (showsToCheck.length > 0) {
      onProgress?.({
        stage: `Checking podcast progress (${showsToCheck.length} followed shows)`,
        completedSteps: 1,
        totalSteps,
        itemsLoaded: recentlyPlayed.length,
      });
      for (const batch of chunkArray(showsToCheck, 3)) {
        const results = await Promise.all(
          batch.map((show) => safeFetch(() => this.getShowEpisodes(show, 20), [])),
        );
        for (const eps of results) showEpisodes.push(...eps);
      }
    }

    const inspectedEpisodes = [...this.cachedSnapshot.savedEpisodes, ...showEpisodes];
    const resumePointsAvailable =
      inspectedEpisodes.length > 0
        ? inspectedEpisodes.some((ep) => ep.hasResumePoint === true)
        : undefined;

    onProgress?.({
      stage: 'Listening stats ready',
      completedSteps: totalSteps,
      totalSteps,
      itemsLoaded: recentlyPlayed.length + showEpisodes.length,
    });

    return {
      recentlyPlayed,
      recentReadFailed: recentResult === null,
      ...top,
      showEpisodes,
      resumePointsAvailable,
      fetchedAt: new Date().toISOString(),
    };
  }

  // 2026 Personal Tier search limit strictly capped at limit=10
  public async searchCatalog(
    query: string,
    types: ('track' | 'episode' | 'artist' | 'show')[] = ['track', 'episode'],
  ): Promise<{ tracks: Track[]; episodes: Episode[] }> {
    const q = encodeURIComponent(query.trim());
    const typeParam = types.join(',');
    const data = await this.request<{
      tracks?: { items?: Record<string, unknown>[] };
      episodes?: { items?: Record<string, unknown>[] };
    }>(`/search?q=${q}&type=${typeParam}&limit=${SEARCH_LIMIT_CAP}`);

    return {
      tracks: (data.tracks?.items ?? []).map((t) => this.mapTrack(t)),
      episodes: (data.episodes?.items ?? []).map((e) => this.mapEpisode(e)),
    };
  }

  // Safe 204 No Content handling on /v1/me/player
  public async getPlaybackState(): Promise<PlaybackState | null> {
    const data = await this.request<Record<string, unknown> | null>('/me/player?additional_types=track,episode');
    if (!data) return null;
    const item = data.item as Record<string, unknown> | undefined;
    if (!item) {
      return {
        isPlaying: Boolean(data.is_playing),
        progressMs: Number(data.progress_ms ?? 0),
      };
    }

    const type = String(item.type ?? 'track') === 'episode' ? 'episode' : 'track';
    const id = String(item.id ?? '');
    const uri = String(item.uri ?? `spotify:${type}:${id}`);
    let subtitle = '';
    let imageUrl: string | undefined;

    if (type === 'episode') {
      const show = (item.show as Record<string, unknown> | undefined) ?? {};
      subtitle = String(show.name ?? 'Podcast');
      const imgs = Array.isArray(item.images) ? (item.images as { url?: string }[]) : [];
      const showImgs = Array.isArray(show.images) ? (show.images as { url?: string }[]) : [];
      imageUrl = imgs[0]?.url ?? showImgs[0]?.url;
    } else {
      const artists = Array.isArray(item.artists) ? (item.artists as Record<string, unknown>[]) : [];
      subtitle = artists.map((a) => String(a.name ?? '')).filter(Boolean).join(', ');
      const album = (item.album as Record<string, unknown> | undefined) ?? {};
      const imgs = Array.isArray(album.images) ? (album.images as { url?: string }[]) : [];
      imageUrl = imgs[0]?.url;
    }

    return {
      isPlaying: Boolean(data.is_playing),
      itemId: id,
      itemUri: uri,
      itemType: type,
      itemTitle: String(item.name ?? ''),
      itemSubtitle: subtitle,
      imageUrl,
      spotifyUrl: `https://open.spotify.com/${type}/${id}`,
      progressMs: Number(data.progress_ms ?? 0),
      durationMs: Number(item.duration_ms ?? 0),
    };
  }

  public captureSnapshot(): LibrarySnapshot {
    return JSON.parse(JSON.stringify(this.cachedSnapshot)) as LibrarySnapshot;
  }

  private async removeFromLibrary(uris: string[]): Promise<void> {
    for (const batch of chunkArray(uris, UNIFIED_LIBRARY_CHUNK)) {
      try {
        await this.request('/me/library?uris=' + encodeURIComponent(batch.join(',')), { method: 'DELETE' });
      } catch (err) {
        // Undo saves these again, which is harmless if they were never removed.
        if (!wasRejected(err) && this.journal) {
          this.journal.removedUris.push(...batch);
          (this.journal.unconfirmedRemovedUris ??= []).push(...batch);
        }
        throw err;
      }
      this.journal?.removedUris.push(...batch);
    }
  }

  private async saveUnifiedLibraryUris(uris: string[]): Promise<void> {
    const valid = uris.filter((u) => !u.startsWith('spotify:local:'));
    for (const batch of chunkArray(valid, UNIFIED_LIBRARY_CHUNK)) {
      await this.request(`/me/library?uris=${encodeURIComponent(batch.join(','))}`, { method: 'PUT' });
    }
  }

  public async restoreSnapshot(snapshot: LibrarySnapshot): Promise<void> {
    // 1. Restore Liked Tracks (re-save removed, remove newly added)
    const beforeTrackUris = new Set(snapshot.likedTracks.map((t) => t.uri));
    const currentTrackUris = new Set(this.cachedSnapshot.likedTracks.map((t) => t.uri));
    const missingTracks = snapshot.likedTracks.filter((t) => !currentTrackUris.has(t.uri)).map((t) => t.uri);
    const extraTracks = this.cachedSnapshot.likedTracks.filter((t) => !beforeTrackUris.has(t.uri)).map((t) => t.uri);
    if (missingTracks.length > 0) await this.saveTracks(missingTracks);
    if (extraTracks.length > 0) await this.removeTracks(extraTracks);

    // 2. Restore Saved Episodes (re-save removed, remove newly added)
    const beforeEpUris = new Set(snapshot.savedEpisodes.map((e) => e.uri));
    const currentEpUris = new Set(this.cachedSnapshot.savedEpisodes.map((e) => e.uri));
    const missingEps = snapshot.savedEpisodes.filter((e) => !currentEpUris.has(e.uri)).map((e) => e.uri);
    const extraEps = this.cachedSnapshot.savedEpisodes.filter((e) => !beforeEpUris.has(e.uri)).map((e) => e.uri);
    if (missingEps.length > 0) await this.saveEpisodes(missingEps);
    if (extraEps.length > 0) await this.removeSavedEpisodes(extraEps);

    // 3. Restore unfollowed Shows, unfollowed Artists, and removed Saved Albums via Unified Library
    const currentShowUris = new Set(this.cachedSnapshot.followedShows.map((s) => s.uri));
    const missingShows = snapshot.followedShows.filter((s) => !currentShowUris.has(s.uri)).map((s) => s.uri);
    if (missingShows.length > 0) await this.saveUnifiedLibraryUris(missingShows);

    const currentArtistUris = new Set(this.cachedSnapshot.followedArtists.map((a) => a.uri));
    const missingArtists = snapshot.followedArtists.filter((a) => !currentArtistUris.has(a.uri)).map((a) => a.uri);
    if (missingArtists.length > 0) await this.saveUnifiedLibraryUris(missingArtists);

    const currentAlbumUris = new Set(this.cachedSnapshot.savedAlbums.map((a) => a.uri));
    const missingAlbums = snapshot.savedAlbums.filter((a) => !currentAlbumUris.has(a.uri)).map((a) => a.uri);
    if (missingAlbums.length > 0) await this.saveUnifiedLibraryUris(missingAlbums);

    // 4. Restore Playlists (re-follow deleted, unfollow newly created, restore modified editable playlists)
    const currentPlById = new Map(this.cachedSnapshot.playlists.map((p) => [p.id, p]));
    const beforePlById = new Map(snapshot.playlists.map((p) => [p.id, p]));

    const deletedPlUris = snapshot.playlists
      .filter((p) => !currentPlById.has(p.id))
      .map((p) => p.uri || `spotify:playlist:${p.id}`);
    if (deletedPlUris.length > 0) {
      await this.saveUnifiedLibraryUris(deletedPlUris);
    }

    for (const currentPl of this.cachedSnapshot.playlists) {
      if (!beforePlById.has(currentPl.id)) {
        await this.deletePlaylist(currentPl.id);
      }
    }

    for (const beforePl of snapshot.playlists) {
      if (beforePl.readOnly) continue;
      const currentPl = currentPlById.get(beforePl.id);
      if (!currentPl) continue;
      const beforeUris = beforePl.items.filter((i) => !i.isLocal).map((i) => i.uri);
      const currentUris = currentPl.items.filter((i) => !i.isLocal).map((i) => i.uri);
      const changed =
        beforeUris.length !== currentUris.length ||
        beforeUris.some((u, idx) => u !== currentUris[idx]);
      if (changed) {
        await this.replacePlaylistItems(beforePl.id, beforeUris);
      }
    }

    this.cachedSnapshot = JSON.parse(JSON.stringify(snapshot)) as LibrarySnapshot;
  }
}
