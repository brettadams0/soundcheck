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
import type { ISpotifyBackend, PlaybackState } from './backend';

function cloneSnapshot(snap: LibrarySnapshot): LibrarySnapshot {
  return JSON.parse(JSON.stringify(snap)) as LibrarySnapshot;
}

export class DemoLocalBackend implements ISpotifyBackend {
  public readonly mode: 'demo' | 'export';
  private profile: UserProfile;
  private state: LibrarySnapshot;
  private catalogTracks: Map<string, Track>;
  private catalogEpisodes: Map<string, Episode>;
  private uidCounter = 10_000;

  constructor(profile: UserProfile, initial: LibrarySnapshot, mode: 'demo' | 'export' = 'demo') {
    this.mode = mode;
    this.profile = { ...profile };
    this.state = cloneSnapshot(initial);
    this.catalogTracks = new Map();
    this.catalogEpisodes = new Map();
    this.indexCatalog(initial);
  }

  private indexCatalog(snap: LibrarySnapshot): void {
    for (const t of snap.catalogTracks ?? []) this.catalogTracks.set(t.uri, t);
    for (const t of snap.likedTracks) this.catalogTracks.set(t.uri, t);
    for (const e of snap.savedEpisodes) this.catalogEpisodes.set(e.uri, e);
    for (const pl of snap.playlists) {
      for (const item of pl.items) {
        if (item.track) this.catalogTracks.set(item.track.uri, item.track);
        if (item.episode) this.catalogEpisodes.set(item.episode.uri, item.episode);
      }
    }
  }

  public async getProfile(): Promise<UserProfile> {
    return { ...this.profile };
  }

  public async getLikedTracks(): Promise<Track[]> {
    return [...this.state.likedTracks];
  }

  public async saveTracks(uris: string[]): Promise<void> {
    const existing = new Set(this.state.likedTracks.map((t) => t.uri));
    for (const uri of uris) {
      if (existing.has(uri)) continue;
      const found = this.catalogTracks.get(uri);
      if (found) {
        this.state.likedTracks.unshift({ ...found, addedAt: new Date().toISOString() });
        existing.add(uri);
      }
    }
  }

  public async removeTracks(uris: string[]): Promise<void> {
    const removeSet = new Set(uris);
    this.state.likedTracks = this.state.likedTracks.filter((t) => !removeSet.has(t.uri));
  }

  public async getPlaylists(): Promise<Playlist[]> {
    return this.state.playlists.map((p) => ({ ...p, items: [...p.items] }));
  }

  public async getPlaylistItems(playlistId: string): Promise<PlaylistItem[]> {
    const pl = this.state.playlists.find((p) => p.id === playlistId);
    return pl ? [...pl.items] : [];
  }

  public async createPlaylist(input: {
    name: string;
    description?: string;
    isPublic?: boolean;
  }): Promise<Playlist> {
    const id = `pl_custom_${crypto.randomUUID()}`;
    const playlist: Playlist = {
      id,
      uri: `spotify:playlist:${id}`,
      name: input.name.trim() || 'Untitled Mix',
      description: input.description ?? 'Created in Soundcheck Studio.',
      ownerId: this.profile.accountId,
      ownerName: this.profile.displayName,
      collaborative: false,
      isPublic: input.isPublic ?? false,
      readOnly: false,
      snapshotId: `snap_${this.uidCounter}`,
      items: [],
      spotifyUrl: `https://open.spotify.com/playlist/${id}`,
    };
    this.state.playlists.unshift(playlist);
    return { ...playlist, items: [] };
  }

  public async updatePlaylistDetails(
    playlistId: string,
    input: { name?: string; description?: string; isPublic?: boolean },
  ): Promise<void> {
    const pl = this.state.playlists.find((p) => p.id === playlistId);
    if (!pl) throw new Error('Playlist not found');
    if (pl.readOnly) throw new Error('This playlist is read-only. Clone it first to make edits.');
    if (typeof input.name === 'string') pl.name = input.name.trim() || pl.name;
    if (typeof input.description === 'string') pl.description = input.description;
    if (typeof input.isPublic === 'boolean') pl.isPublic = input.isPublic;
    pl.snapshotId = `snap_${++this.uidCounter}`;
  }

  private buildItemFromUri(uri: string): PlaylistItem {
    const ep = this.catalogEpisodes.get(uri);
    if (ep || uri.startsWith('spotify:episode:')) {
      return {
        uid: `pi_${++this.uidCounter}`,
        itemType: 'episode',
        uri,
        addedAt: new Date().toISOString(),
        addedBy: this.profile.accountId,
        episode: ep,
      };
    }
    const tr = this.catalogTracks.get(uri);
    return {
      uid: `pi_${++this.uidCounter}`,
      itemType: 'track',
      uri,
      addedAt: new Date().toISOString(),
      addedBy: this.profile.accountId,
      isLocal: uri.startsWith('spotify:local:'),
      track: tr,
    };
  }

  public async addPlaylistItems(playlistId: string, uris: string[], position?: number): Promise<void> {
    const pl = this.state.playlists.find((p) => p.id === playlistId);
    if (!pl) throw new Error('Playlist not found');
    if (pl.readOnly) throw new Error('This playlist is read-only. Clone it first.');
    const newItems = uris.map((u) => this.buildItemFromUri(u));
    if (typeof position === 'number' && position >= 0 && position <= pl.items.length) {
      pl.items.splice(position, 0, ...newItems);
    } else {
      pl.items.push(...newItems);
    }
    pl.snapshotId = `snap_${++this.uidCounter}`;
  }

  public async removePlaylistItems(
    playlistId: string,
    uris: string[],
    positions?: number[],
  ): Promise<void> {
    const pl = this.state.playlists.find((p) => p.id === playlistId);
    if (!pl) throw new Error('Playlist not found');
    if (pl.readOnly) throw new Error('This playlist is read-only. Clone it first.');
    if (positions && positions.length > 0) {
      const posSet = new Set(positions);
      pl.items = pl.items.filter((_, idx) => !posSet.has(idx));
    } else {
      const uriSet = new Set(uris);
      pl.items = pl.items.filter((item) => !uriSet.has(item.uri));
    }
    pl.snapshotId = `snap_${++this.uidCounter}`;
  }

  public async reorderPlaylistItems(
    playlistId: string,
    rangeStart: number,
    insertBefore: number,
    rangeLength = 1,
  ): Promise<void> {
    const pl = this.state.playlists.find((p) => p.id === playlistId);
    if (!pl) throw new Error('Playlist not found');
    if (pl.readOnly) throw new Error('This playlist is read-only.');
    if (rangeStart < 0 || rangeStart >= pl.items.length) return;
    const moved = pl.items.splice(rangeStart, rangeLength);
    const adjusted = insertBefore > rangeStart ? insertBefore - moved.length : insertBefore;
    const clamped = Math.max(0, Math.min(pl.items.length, adjusted));
    pl.items.splice(clamped, 0, ...moved);
    pl.snapshotId = `snap_${++this.uidCounter}`;
  }

  public async replacePlaylistItems(playlistId: string, uris: string[]): Promise<void> {
    const pl = this.state.playlists.find((p) => p.id === playlistId);
    if (!pl) throw new Error('Playlist not found');
    if (pl.readOnly) throw new Error('This playlist is read-only.');
    // Keep the row of each song that stays, so a new order does not reset its added date.
    const kept = new Map<string, PlaylistItem[]>();
    for (const item of pl.items) {
      const copies = kept.get(item.uri);
      if (copies) copies.push(item);
      else kept.set(item.uri, [item]);
    }
    for (const copies of kept.values()) copies.reverse();
    pl.items = uris.map((uri) => {
      return kept.get(uri)?.pop() ?? this.buildItemFromUri(uri);
    });
    pl.snapshotId = `snap_${++this.uidCounter}`;
  }

  public async clonePlaylist(playlistId: string, newName: string): Promise<Playlist> {
    const src = this.state.playlists.find((p) => p.id === playlistId);
    if (!src) throw new Error('Source playlist not found');
    const created = await this.createPlaylist({
      name: newName,
      description: `Cloned from "${src.name}" in Soundcheck.`,
      isPublic: false,
    });
    const target = this.state.playlists.find((p) => p.id === created.id)!;
    target.items = src.items.map((item) => ({ ...item, uid: `pi_${++this.uidCounter}` }));
    target.coverDataUrl = src.coverDataUrl;
    return { ...target, items: [...target.items] };
  }

  public async deletePlaylist(playlistId: string): Promise<void> {
    this.state.playlists = this.state.playlists.filter((p) => p.id !== playlistId);
  }

  public async uploadPlaylistCover(playlistId: string, jpegDataUrl: string): Promise<void> {
    const pl = this.state.playlists.find((p) => p.id === playlistId);
    if (!pl) throw new Error('Playlist not found');
    if (pl.readOnly) throw new Error('This playlist is read-only.');
    // Validate <256KB base64 JPEG limit per Spotify spec
    const base64Body = jpegDataUrl.split(',')[1] ?? jpegDataUrl;
    const approxBytes = Math.ceil((base64Body.length * 3) / 4);
    if (approxBytes > 256 * 1024) {
      throw new Error('Cover image exceeds Spotify 256 KB JPEG limit.');
    }
    pl.coverDataUrl = jpegDataUrl;
  }

  public async getSavedAlbums(): Promise<Album[]> {
    return [...this.state.savedAlbums];
  }

  public async removeSavedAlbums(uris: string[]): Promise<void> {
    const set = new Set(uris);
    this.state.savedAlbums = this.state.savedAlbums.filter((a) => !set.has(a.uri));
  }

  public async getFollowedArtists(): Promise<Artist[]> {
    return [...this.state.followedArtists];
  }

  public async unfollowArtists(uris: string[]): Promise<void> {
    const set = new Set(uris);
    this.state.followedArtists = this.state.followedArtists.filter((a) => !set.has(a.uri));
  }

  public async getFollowedShows(): Promise<Show[]> {
    return [...this.state.followedShows];
  }

  public async unfollowShows(uris: string[]): Promise<void> {
    const set = new Set(uris);
    this.state.followedShows = this.state.followedShows.filter((s) => !set.has(s.uri));
  }

  public async getSavedEpisodes(): Promise<Episode[]> {
    return [...this.state.savedEpisodes];
  }

  public async removeSavedEpisodes(uris: string[]): Promise<void> {
    const set = new Set(uris);
    this.state.savedEpisodes = this.state.savedEpisodes.filter((e) => !set.has(e.uri));
  }

  public async saveEpisodes(uris: string[]): Promise<void> {
    const existing = new Set(this.state.savedEpisodes.map((e) => e.uri));
    for (const uri of uris) {
      if (existing.has(uri)) continue;
      const found = this.catalogEpisodes.get(uri);
      if (found) {
        this.state.savedEpisodes.unshift({ ...found, saved: true, addedAt: new Date().toISOString() });
        existing.add(uri);
      }
    }
  }

  public async searchCatalog(
    query: string,
    types: ('track' | 'episode' | 'artist' | 'show')[] = ['track', 'episode'],
  ): Promise<{ tracks: Track[]; episodes: Episode[] }> {
    const q = query.trim().toLowerCase();
    const tracks = types.includes('track')
      ? Array.from(this.catalogTracks.values())
          .filter(
            (t) =>
              !q ||
              t.name.toLowerCase().includes(q) ||
              t.artistNames.some((a) => a.toLowerCase().includes(q)) ||
              t.genres.some((g) => g.toLowerCase().includes(q)),
          )
          .slice(0, 10)
      : [];
    const episodes = types.includes('episode')
      ? Array.from(this.catalogEpisodes.values())
          .filter(
            (e) =>
              !q ||
              e.name.toLowerCase().includes(q) ||
              e.showName.toLowerCase().includes(q),
          )
          .slice(0, 10)
      : [];
    return { tracks, episodes };
  }

  public async getPlaybackState(): Promise<PlaybackState | null> {
    const first = this.state.likedTracks[0];
    return first
      ? {
          isPlaying: false,
          itemTitle: first.name,
          itemSubtitle: first.artistNames.join(', '),
          progressMs: 42_000,
          durationMs: first.durationMs,
        }
      : null;
  }

  public captureSnapshot(): LibrarySnapshot {
    return cloneSnapshot(this.state);
  }

  public async restoreSnapshot(snapshot: LibrarySnapshot): Promise<void> {
    this.state = cloneSnapshot(snapshot);
    this.indexCatalog(this.state);
  }
}
