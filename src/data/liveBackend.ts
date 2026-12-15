import type {
  Album,
  Artist,
  Episode,
  LibrarySnapshot,
  Playlist,
  PlaylistItem,
  Show,
  Track,
  UserProfile,
} from '../types/domain';
import { inferGenresFromMetadata } from '../utils/musicTaxonomy';
import type { ISpotifyBackend, PlaybackState } from './backend';

const API_BASE = 'https://api.spotify.com/v1';
const UNIFIED_LIBRARY_CHUNK = 40; // December 2026 unified /v1/me/library cap
const SEARCH_LIMIT_CAP = 10; // December 2026 Personal Tier search limit cap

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

interface RawSpotifyPlaylistEntry {
  added_at?: string;
  added_by?: { id?: string };
  is_local?: boolean;
  item?: Record<string, unknown> | null;
  track?: Record<string, unknown> | null;
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

/**
 * December 2026 Spotify Web API Personal Tier compliant backend.
 * Uses ONLY active 2026 endpoints:
 * - PUT/DELETE /v1/me/library?uris= & GET /v1/me/library/contains?uris= (<= 40 URIs/call)
 * - POST /v1/me/playlists
 * - GET/POST/PUT/DELETE /v1/playlists/{id}/items?additional_types=track,episode
 * - Defensive entry.item ?? entry.track and playlist.items ?? playlist.tracks
 * - GET /v1/search capped at limit=10
 * - GET /v1/me reading immutable account_id ?? id
 * - Safe 204 No Content on /v1/me/player
 * - Burst 429 (Retry-After, <= 3 retries) vs QUOTA_EXCEEDED 429 (halt immediately)
 */
export class LiveSpotifyBackend implements ISpotifyBackend {
  public readonly mode = 'live' as const;
  private accessToken: string;
  private fetchImpl: typeof fetch;
  private cachedSnapshot: LibrarySnapshot = {
    likedTracks: [],
    playlists: [],
    followedShows: [],
    savedEpisodes: [],
    followedArtists: [],
    savedAlbums: [],
  };
  private cachedAccountId = '';

  constructor(accessToken: string, fetchImpl: typeof fetch = fetch) {
    this.accessToken = accessToken;
    this.fetchImpl = fetchImpl;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    attempt = 0,
  ): Promise<T> {
    const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.accessToken}`,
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
      throw new SpotifyApiError('Spotify session expired. Reconnect in Data Hub.', 401, 'UNAUTHORIZED');
    }

    if (resp.status === 403) {
      const txt = await resp.text();
      throw new SpotifyApiError(
        `Access denied (HTTP 403). Spotify Personal Tier apps only allow the app owner + 5 allowlisted users. Use BYO Client ID or Local Export Analyzer instead. ${txt.slice(0, 120)}`,
        403,
        'ALLOWLIST_403',
      );
    }

    if (resp.status === 429) {
      const text = await resp.text();
      // Distinguish hard QUOTA_EXCEEDED 429 from transient burst rate-limit
      if (text.toUpperCase().includes('QUOTA_EXCEEDED')) {
        throw new SpotifyApiError(
          'Spotify Personal Tier daily quota exceeded (QUOTA_EXCEEDED). Operations halted immediately.',
          429,
          'QUOTA_EXCEEDED',
        );
      }
      if (attempt < 3) {
        const retrySec = Number(resp.headers.get('Retry-After') || '1');
        const waitMs = Math.min(5000, Math.max(250, retrySec * 1000));
        await new Promise((r) => setTimeout(r, waitMs));
        return this.request<T>(path, init, attempt + 1);
      }
      throw new SpotifyApiError('Spotify rate limit persisted after 3 retries.', 429, 'RATE_LIMIT');
    }

    if (!resp.ok) {
      const txt = await resp.text();
      throw new SpotifyApiError(`Spotify API error ${resp.status}: ${txt.slice(0, 180)}`, resp.status, 'HTTP_ERROR');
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
    const releaseDate = String(album.release_date ?? '2024');
    const releaseYear = Number(releaseDate.slice(0, 4)) || 2024;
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
      durationMs: Number(raw.duration_ms ?? 210_000),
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

  private mapEpisode(raw: Record<string, unknown>, addedAt?: string): Episode {
    const id = String(raw.id ?? raw.uri ?? Math.random());
    const show = (raw.show as Record<string, unknown> | undefined) ?? {};
    const rp = (raw.resume_point as Record<string, unknown> | undefined) ?? {};
    const images = Array.isArray(raw.images) ? (raw.images as { url?: string }[]) : [];

    return {
      id,
      uri: String(raw.uri ?? `spotify:episode:${id}`),
      name: String(raw.name ?? 'Untitled Episode'),
      showId: String(show.id ?? 'unknown_show'),
      showName: String(show.name ?? 'Podcast'),
      publisher: String(show.publisher ?? 'Independent'),
      description: String(raw.description ?? ''),
      releaseDate: String(raw.release_date ?? new Date().toISOString()),
      addedAt,
      durationMs: Number(raw.duration_ms ?? 1_800_000),
      resumePoint: {
        fullyPlayed: Boolean(rp.fully_played),
        resumePositionMs: Number(rp.resume_position_ms ?? 0),
      },
      saved: true,
      imageUrl: images[0]?.url,
      spotifyUrl: `https://open.spotify.com/episode/${id}`,
    };
  }

  public async getProfile(): Promise<UserProfile> {
    const data = await this.request<Record<string, unknown>>('/me');
    // 2026 compliance: read immutable account_id first, falling back to id
    const accountId = String(data.account_id ?? data.id ?? 'spotify_user');
    this.cachedAccountId = accountId;
    return {
      accountId,
      displayName: String(data.display_name ?? accountId),
      country: typeof data.country === 'string' ? data.country : undefined,
      product: typeof data.product === 'string' ? data.product : undefined,
      externalUrl: (data.external_urls as { spotify?: string } | undefined)?.spotify,
    };
  }

  public async getLikedTracks(): Promise<Track[]> {
    const out: Track[] = [];
    let nextPath: string | null = '/me/tracks?limit=50';
    while (nextPath && out.length < 500) {
      const page: { items?: { added_at?: string; track?: Record<string, unknown> }[]; next?: string | null } =
        await this.request(nextPath);
      for (const row of page.items ?? []) {
        if (row.track) out.push(this.mapTrack(row.track, row.added_at));
      }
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
  public async removeTracks(uris: string[]): Promise<void> {
    for (const batch of chunkArray(uris, UNIFIED_LIBRARY_CHUNK)) {
      const qs = encodeURIComponent(batch.join(','));
      await this.request(`/me/library?uris=${qs}`, { method: 'DELETE' });
    }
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

  public async getPlaylists(): Promise<Playlist[]> {
    const out: Playlist[] = [];
    let nextPath: string | null = '/me/playlists?limit=50';
    while (nextPath && out.length < 100) {
      const page: { items?: Record<string, unknown>[]; next?: string | null } =
        await this.request(nextPath);
      for (const raw of page.items ?? []) {
        const id = String(raw.id ?? '');
        const owner = (raw.owner as Record<string, unknown> | undefined) ?? {};
        const ownerId = String(owner.account_id ?? owner.id ?? '');
        const collaborative = Boolean(raw.collaborative);
        const readOnly = Boolean(this.cachedAccountId && ownerId !== this.cachedAccountId && !collaborative);
        const images = Array.isArray(raw.images) ? (raw.images as { url?: string }[]) : [];
        // Defensive playlist.items ?? playlist.tracks check
        const container = (raw.items ?? raw.tracks) as { items?: RawSpotifyPlaylistEntry[] } | undefined;
        const inlineItems = Array.isArray(container?.items)
          ? this.mapPlaylistEntries(container.items)
          : [];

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
          spotifyUrl: `https://open.spotify.com/playlist/${id}`,
        });
      }
      nextPath = page.next ?? null;
    }
    this.cachedSnapshot.playlists = out;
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
          const ep = this.mapEpisode(entity, entry.added_at);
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
    const collected: PlaylistItem[] = [];
    let nextPath: string | null = `/playlists/${encodeURIComponent(playlistId)}/items?additional_types=track,episode&limit=100`;
    while (nextPath && collected.length < 1000) {
      const page: { items?: RawSpotifyPlaylistEntry[]; next?: string | null } =
        await this.request(nextPath);
      collected.push(...this.mapPlaylistEntries(page.items ?? []));
      nextPath = page.next ?? null;
    }
    return collected;
  }

  // 2026 active endpoint: POST /v1/me/playlists (NEVER /users/{id}/playlists)
  public async createPlaylist(input: {
    name: string;
    description?: string;
    isPublic?: boolean;
  }): Promise<Playlist> {
    const created = await this.request<Record<string, unknown>>('/me/playlists', {
      method: 'POST',
      body: JSON.stringify({
        name: input.name,
        description: input.description ?? 'Created with Soundcheck',
        public: input.isPublic ?? false,
      }),
    });
    const id = String(created.id ?? '');
    return {
      id,
      uri: String(created.uri ?? `spotify:playlist:${id}`),
      name: String(created.name ?? input.name),
      description: String(created.description ?? input.description ?? ''),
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
    const safeUris = uris.filter((u) => !u.startsWith('spotify:local:'));
    for (const batch of chunkArray(safeUris, 100)) {
      await this.request(`/playlists/${encodeURIComponent(playlistId)}/items`, {
        method: 'POST',
        body: JSON.stringify({
          uris: batch,
          ...(typeof position === 'number' ? { position } : {}),
        }),
      });
    }
  }

  // 2026 active endpoint: DELETE /v1/playlists/{id}/items
  public async removePlaylistItems(
    playlistId: string,
    uris: string[],
    positions?: number[],
  ): Promise<void> {
    const items =
      positions && positions.length > 0
        ? uris.map((uri, i) => ({ uri, positions: [positions[i]!] }))
        : uris.map((uri) => ({ uri }));
    for (const batch of chunkArray(items, 100)) {
      await this.request(`/playlists/${encodeURIComponent(playlistId)}/items`, {
        method: 'DELETE',
        body: JSON.stringify({ items: batch }),
      });
    }
  }

  // 2026 active endpoint: PUT /v1/playlists/{id}/items
  public async reorderPlaylistItems(
    playlistId: string,
    rangeStart: number,
    insertBefore: number,
    rangeLength = 1,
  ): Promise<void> {
    await this.request(`/playlists/${encodeURIComponent(playlistId)}/items`, {
      method: 'PUT',
      body: JSON.stringify({
        range_start: rangeStart,
        insert_before: insertBefore,
        range_length: rangeLength,
      }),
    });
  }

  // 2026 active endpoint: PUT /v1/playlists/{id}/items
  public async replacePlaylistItems(playlistId: string, uris: string[]): Promise<void> {
    const safeUris = uris.filter((u) => !u.startsWith('spotify:local:'));
    const first = safeUris.slice(0, 100);
    await this.request(`/playlists/${encodeURIComponent(playlistId)}/items`, {
      method: 'PUT',
      body: JSON.stringify({ uris: first }),
    });
    if (safeUris.length > 100) {
      await this.addPlaylistItems(playlistId, safeUris.slice(100));
    }
  }

  public async clonePlaylist(playlistId: string, newName: string): Promise<Playlist> {
    const items = await this.getPlaylistItems(playlistId);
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
    await this.request(`/me/library?uris=${encodeURIComponent(uri)}`, { method: 'DELETE' });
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

  public async getSavedAlbums(): Promise<Album[]> {
    const page = await this.request<{ items?: { added_at?: string; album?: Record<string, unknown> }[] }>(
      '/me/albums?limit=50',
    );
    const out: Album[] = (page.items ?? [])
      .filter((r) => Boolean(r.album))
      .map((r) => {
        const a = r.album!;
        const id = String(a.id ?? '');
        const artists = Array.isArray(a.artists) ? (a.artists as Record<string, unknown>[]) : [];
        const artistName = String(artists[0]?.name ?? 'Unknown');
        const images = Array.isArray(a.images) ? (a.images as { url?: string }[]) : [];
        return {
          id,
          uri: String(a.uri ?? `spotify:album:${id}`),
          name: String(a.name ?? 'Untitled Album'),
          artistId: String(artists[0]?.id ?? 'unknown'),
          artistName,
          releaseYear: Number(String(a.release_date ?? '2024').slice(0, 4)) || 2024,
          totalTracks: Number(a.total_tracks ?? 10),
          saved: true,
          addedAt: r.added_at,
          genres: inferGenresFromMetadata(artistName, String(a.name ?? '')),
          imageUrl: images[0]?.url,
          spotifyUrl: `https://open.spotify.com/album/${id}`,
        };
      });
    this.cachedSnapshot.savedAlbums = out;
    return out;
  }

  public async removeSavedAlbums(uris: string[]): Promise<void> {
    for (const batch of chunkArray(uris, UNIFIED_LIBRARY_CHUNK)) {
      await this.request(`/me/library?uris=${encodeURIComponent(batch.join(','))}`, { method: 'DELETE' });
    }
  }

  public async getFollowedArtists(): Promise<Artist[]> {
    const page = await this.request<{ artists?: { items?: Record<string, unknown>[] } }>(
      '/me/following?type=artist&limit=50',
    );
    const out: Artist[] = (page.artists?.items ?? []).map((a) => {
      const id = String(a.id ?? '');
      const name = String(a.name ?? 'Unknown Artist');
      const images = Array.isArray(a.images) ? (a.images as { url?: string }[]) : [];
      // 2026 compliance: never assume Artist.genres or popularity exist on Personal Tier
      const rawGenres = Array.isArray(a.genres) ? (a.genres as string[]) : [];
      return {
        id,
        uri: String(a.uri ?? `spotify:artist:${id}`),
        name,
        genres: inferGenresFromMetadata(name, '', rawGenres),
        followed: true,
        obscurityHint: 52,
        imageUrl: images[0]?.url,
        spotifyUrl: `https://open.spotify.com/artist/${id}`,
      };
    });
    this.cachedSnapshot.followedArtists = out;
    return out;
  }

  public async unfollowArtists(uris: string[]): Promise<void> {
    for (const batch of chunkArray(uris, UNIFIED_LIBRARY_CHUNK)) {
      await this.request(`/me/library?uris=${encodeURIComponent(batch.join(','))}`, { method: 'DELETE' });
    }
  }

  public async getFollowedShows(): Promise<Show[]> {
    const page = await this.request<{ items?: { show?: Record<string, unknown> }[] }>('/me/shows?limit=50');
    const out: Show[] = (page.items ?? [])
      .filter((r) => Boolean(r.show))
      .map((r) => {
        const s = r.show!;
        const id = String(s.id ?? '');
        const images = Array.isArray(s.images) ? (s.images as { url?: string }[]) : [];
        return {
          id,
          uri: String(s.uri ?? `spotify:show:${id}`),
          name: String(s.name ?? 'Untitled Show'),
          publisher: String(s.publisher ?? 'Independent'),
          category: 'Podcast',
          description: String(s.description ?? ''),
          totalEpisodes: Number(s.total_episodes ?? 0),
          lastReleaseDate: new Date().toISOString(),
          followed: true,
          avgEpisodeMin: 40,
          imageUrl: images[0]?.url,
          spotifyUrl: `https://open.spotify.com/show/${id}`,
        };
      });
    this.cachedSnapshot.followedShows = out;
    return out;
  }

  public async unfollowShows(uris: string[]): Promise<void> {
    for (const batch of chunkArray(uris, UNIFIED_LIBRARY_CHUNK)) {
      await this.request(`/me/library?uris=${encodeURIComponent(batch.join(','))}`, { method: 'DELETE' });
    }
  }

  public async getSavedEpisodes(): Promise<Episode[]> {
    const page = await this.request<{ items?: { added_at?: string; episode?: Record<string, unknown> }[] }>(
      '/me/episodes?limit=50',
    );
    const out = (page.items ?? [])
      .filter((r) => Boolean(r.episode))
      .map((r) => this.mapEpisode(r.episode!, r.added_at));
    this.cachedSnapshot.savedEpisodes = out;
    return out;
  }

  public async removeSavedEpisodes(uris: string[]): Promise<void> {
    for (const batch of chunkArray(uris, UNIFIED_LIBRARY_CHUNK)) {
      await this.request(`/me/library?uris=${encodeURIComponent(batch.join(','))}`, { method: 'DELETE' });
    }
  }

  public async saveEpisodes(uris: string[]): Promise<void> {
    for (const batch of chunkArray(uris, UNIFIED_LIBRARY_CHUNK)) {
      await this.request(`/me/library?uris=${encodeURIComponent(batch.join(','))}`, { method: 'PUT' });
    }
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
    return {
      isPlaying: Boolean(data.is_playing),
      itemTitle: item ? String(item.name ?? '') : undefined,
      itemSubtitle: undefined,
      progressMs: Number(data.progress_ms ?? 0),
      durationMs: item ? Number(item.duration_ms ?? 0) : undefined,
    };
  }

  public captureSnapshot(): LibrarySnapshot {
    return JSON.parse(JSON.stringify(this.cachedSnapshot)) as LibrarySnapshot;
  }

  public async restoreSnapshot(snapshot: LibrarySnapshot): Promise<void> {
    // Re-save removed tracks/episodes via unified library
    const currentTrackUris = new Set(this.cachedSnapshot.likedTracks.map((t) => t.uri));
    const missingTracks = snapshot.likedTracks.filter((t) => !currentTrackUris.has(t.uri)).map((t) => t.uri);
    if (missingTracks.length > 0) await this.saveTracks(missingTracks);

    const currentEpUris = new Set(this.cachedSnapshot.savedEpisodes.map((e) => e.uri));
    const missingEps = snapshot.savedEpisodes.filter((e) => !currentEpUris.has(e.uri)).map((e) => e.uri);
    if (missingEps.length > 0) await this.saveEpisodes(missingEps);

    this.cachedSnapshot = JSON.parse(JSON.stringify(snapshot)) as LibrarySnapshot;
  }
}
