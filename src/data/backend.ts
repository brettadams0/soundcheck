import type {
  Album,
  Artist,
  Episode,
  LibrarySnapshot,
  LiveAnalyticsData,
  LiveRecentPlay,
  LiveSyncProgress,
  LiveTopRange,
  Playlist,
  PlaylistItem,
  Show,
  Track,
  UserProfile,
} from '../types/domain';

export interface PlaybackState {
  isPlaying: boolean;
  itemId?: string;
  itemUri?: string;
  itemType?: 'track' | 'episode';
  itemTitle?: string;
  itemSubtitle?: string;
  imageUrl?: string;
  spotifyUrl?: string;
  progressMs?: number;
  durationMs?: number;
}

/**
 * Shared Spotify backend contract implemented identically by DemoLocalBackend and LiveSpotifyBackend.
 * Strictly aligned with December 2026 Spotify Web API Personal Tier active endpoints.
 */
export interface ISpotifyBackend {
  readonly mode: 'demo' | 'export' | 'live';

  // 1. Profile
  getProfile(): Promise<UserProfile>;

  // 2–4. Liked Tracks (Unified Library)
  getLikedTracks(onProgress?: (loaded: number) => void): Promise<Track[]>;
  saveTracks(uris: string[]): Promise<void>;
  removeTracks(uris: string[]): Promise<void>;

  // 5–14. Playlists (2026 /playlists/{id}/items & /me/playlists)
  getPlaylists(onProgress?: (loaded: number) => void): Promise<Playlist[]>;
  getPlaylistItems(playlistId: string): Promise<PlaylistItem[]>;
  createPlaylist(input: { name: string; description?: string; isPublic?: boolean }): Promise<Playlist>;
  updatePlaylistDetails(playlistId: string, input: { name?: string; description?: string; isPublic?: boolean }): Promise<void>;
  addPlaylistItems(playlistId: string, uris: string[], position?: number): Promise<void>;
  removePlaylistItems(playlistId: string, uris: string[], positions?: number[]): Promise<void>;
  reorderPlaylistItems(playlistId: string, rangeStart: number, insertBefore: number, rangeLength?: number): Promise<void>;
  replacePlaylistItems(playlistId: string, uris: string[]): Promise<void>;
  clonePlaylist(playlistId: string, newName: string): Promise<Playlist>;
  deletePlaylist(playlistId: string): Promise<void>;

  // 15. Cover Upload (<256KB JPEG)
  uploadPlaylistCover(playlistId: string, jpegDataUrl: string): Promise<void>;

  // 16–17. Saved Albums
  getSavedAlbums(onProgress?: (loaded: number) => void): Promise<Album[]>;
  removeSavedAlbums(uris: string[]): Promise<void>;

  // 18–19. Followed Artists
  getFollowedArtists(onProgress?: (loaded: number) => void): Promise<Artist[]>;
  unfollowArtists(uris: string[]): Promise<void>;

  // 20–23. Followed Shows, Saved Episodes, Search, Playback & Snapshots
  getFollowedShows(onProgress?: (loaded: number) => void): Promise<Show[]>;
  unfollowShows(uris: string[]): Promise<void>;
  getSavedEpisodes(onProgress?: (loaded: number) => void): Promise<Episode[]>;
  removeSavedEpisodes(uris: string[]): Promise<void>;
  saveEpisodes(uris: string[]): Promise<void>;
  searchCatalog(query: string, types?: ('track' | 'episode' | 'artist' | 'show')[]): Promise<{
    tracks: Track[];
    episodes: Episode[];
  }>;
  getPlaybackState(): Promise<PlaybackState | null>;
  captureSnapshot(): LibrarySnapshot;
  restoreSnapshot(snapshot: LibrarySnapshot): Promise<void>;

  // Optional Live Analytics endpoints (active on LiveSpotifyBackend)
  getShowEpisodes?(show: Show, limit?: number): Promise<Episode[]>;
  getRecentlyPlayed?(): Promise<LiveRecentPlay[]>;
  getTopTracks?(timeRange: LiveTopRange): Promise<Track[]>;
  getTopArtists?(timeRange: LiveTopRange): Promise<Artist[]>;
  getLiveAnalyticsData?(
    onProgress?: (progress: LiveSyncProgress) => void,
    followedShows?: Show[],
  ): Promise<LiveAnalyticsData>;
}
