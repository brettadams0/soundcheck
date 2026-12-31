export type DataMode = 'sample' | 'empty' | 'export' | 'live';
export type UxMode = 'guided' | 'power';
export type ThemeMode = 'paper' | 'tape';
export type ContentFilter = 'all' | 'music' | 'podcast';
export type DateRangeKey = '30d' | '6m' | '1y' | 'all';
export type RoutePath = '/' | '/analytics' | '/workbench' | '/podcasts' | '/share' | '/data';

export interface UserProfile {
  accountId: string;
  displayName: string;
  avatarUrl?: string;
  country?: string;
  product?: string;
  externalUrl?: string;
}

export interface Track {
  id: string;
  uri: string;
  name: string;
  artistIds: string[];
  artistNames: string[];
  albumId: string;
  albumName: string;
  releaseYear: number;
  durationMs: number;
  isrc?: string;
  genres: string[];
  addedAt?: string;
  explicit?: boolean;
  isLocal?: boolean;
  isAvailable: boolean;
  imageUrl?: string;
  spotifyUrl: string;
  obscurityHint?: number; // 0 (mainstream) to 100 (deep cut), derived resiliently
}

export interface Artist {
  id: string;
  uri: string;
  name: string;
  genres: string[];
  followed: boolean;
  followedAt?: string;
  era?: string;
  obscurityHint: number;
  imageUrl?: string;
  spotifyUrl: string;
}

export interface Album {
  id: string;
  uri: string;
  name: string;
  artistId: string;
  artistName: string;
  releaseYear: number;
  totalTracks: number;
  saved: boolean;
  addedAt?: string;
  genres: string[];
  imageUrl?: string;
  spotifyUrl: string;
}

export interface Show {
  id: string;
  uri: string;
  name: string;
  publisher: string;
  category: string;
  description: string;
  totalEpisodes: number;
  lastReleaseDate: string;
  followed: boolean;
  avgEpisodeMin: number;
  imageUrl?: string;
  spotifyUrl: string;
}

export interface ResumePoint {
  fullyPlayed: boolean;
  resumePositionMs: number;
}

export interface Episode {
  id: string;
  uri: string;
  name: string;
  showId: string;
  showName: string;
  publisher: string;
  description: string;
  releaseDate: string;
  addedAt?: string;
  durationMs: number;
  resumePoint: ResumePoint;
  /** True when the live Spotify API response included a resume_point object (requires user-read-playback-position). */
  hasResumePoint?: boolean;
  saved: boolean;
  imageUrl?: string;
  spotifyUrl: string;
}

export interface PlaylistItem {
  uid: string; // unique row key within playlist
  itemType: 'track' | 'episode';
  uri: string;
  addedAt: string;
  addedBy?: string;
  isLocal?: boolean;
  track?: Track;
  episode?: Episode;
}

export interface Playlist {
  id: string;
  uri: string;
  name: string;
  description: string;
  ownerId: string;
  ownerName: string;
  collaborative: boolean;
  isPublic: boolean;
  readOnly: boolean;
  snapshotId: string;
  coverDataUrl?: string;
  items: PlaylistItem[];
  itemsPending?: boolean;
  itemCount?: number;
  spotifyUrl: string;
}

export interface StreamEvent {
  id: string;
  ts: string; // ISO UTC timestamp
  msPlayed: number;
  contentType: 'music' | 'podcast';
  uri: string;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  episodeName?: string;
  showName?: string;
  platform: 'iOS' | 'macOS' | 'Web' | 'CarPlay' | 'Speaker' | 'Android' | 'Windows' | 'Other';
  reasonStart: string;
  reasonEnd: string;
  shuffle: boolean;
  skipped: boolean;
  durationMs?: number;
  offline?: boolean;
  /** The export row had no Spotify ID; this one was found by artist and title. */
  idFromName?: true;
}

export interface VirtualFolder {
  id: string;
  name: string;
  playlistIds: string[];
}

export interface DryRunDiffItem {
  op: 'add' | 'remove' | 'move' | 'update';
  label: string;
  detail: string;
  uri?: string;
}

export interface DryRunPlan {
  title: string;
  summary: string;
  targetName: string;
  warnings: string[];
  diffs: DryRunDiffItem[];
  actionType: string;
}

export interface LibrarySnapshot {
  // Track metadata from listening history and playlists does not imply a like.
  catalogTracks?: Track[];
  likedTracks: Track[];
  playlists: Playlist[];
  followedShows: Show[];
  savedEpisodes: Episode[];
  followedArtists: Artist[];
  savedAlbums: Album[];
}

export interface LiveUndo {
  removedUris: string[];
  unconfirmedRemovedUris?: string[];
  created: string[];
  orders: {
    id: string;
    name?: string;
    before: string[];
    after: string[];
    /** The list if a write whose reply never arrived did reach Spotify. */
    maybe?: string[];
    /** An undo started rewriting this list and has not finished. */
    restoring?: boolean;
  }[];
}

export interface ActionRecord {
  scope?: string;
  liveUndo?: LiveUndo;
  id: string;
  timestamp: string;
  title: string;
  summary: string;
  actionType: string;
  itemsAffected: number;
  beforeSnapshot: LibrarySnapshot;
  undone: boolean;
}

export interface ImportSummary {
  importedAt: string;
  sourceFiles: string[];
  totalEventsRaw: number;
  totalEventsKept: number;
  duplicatesRemoved: number;
  musicEvents: number;
  podcastEvents: number;
  piiFieldsStripped: Record<string, number>;
  inferencesCount: number;
  /** JSON files that could not be parsed. Missing history makes "unplayed" lists too long. */
  unreadableFiles?: string[];
  /** Absent on archives saved when imports still treated every played item as saved. */
  savedItemsVerified?: true;
  dateMin: string;
  dateMax: string;
}

export interface EntityRef {
  type: 'track' | 'artist' | 'album' | 'show' | 'episode' | 'playlist';
  id: string;
}

export interface SmartRuleCondition {
  id: string;
  field:
    | 'artist'
    | 'title'
    | 'genre'
    | 'releaseYear'
    | 'durationSec'
    | 'plays'
    | 'skipRate'
    | 'contentType'
    | 'available';
  operator: 'contains' | 'equals' | 'gt' | 'lt' | 'regex' | 'is';
  value: string;
}

export interface SmartRuleSet {
  combinator: 'AND' | 'OR';
  conditions: SmartRuleCondition[];
  limit?: number;
}

export interface TasteCodePayload {
  v: 1;
  name: string;
  chronotype: string;
  persona: string;
  musicSharePct: number;
  obscurityScore: number;
  topArtists: string[];
  topGenres: string[];
  topShows: string[];
  sonic: [number, number, number, number, number, number];
}


export interface AuthState {
  status: 'disconnected' | 'connected' | 'allowlist_blocked' | 'error';
  clientId: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  errorMessage?: string;
}

export type LiveTopRange = 'short_term' | 'medium_term' | 'long_term';

export interface LiveRecentPlay {
  playedAt: string;
  track?: Track;
  episode?: Episode;
}

export interface LiveRankings {
  topTracks: Record<LiveTopRange, Track[]>;
  topArtists: Record<LiveTopRange, Artist[]>;
}

export interface LiveAnalyticsData extends LiveRankings {
  recentlyPlayed: LiveRecentPlay[];
  recentReadFailed?: boolean;
  /** Recent episodes fetched from followed shows (/v1/shows/{id}/episodes) to inspect resume_point progress. */
  showEpisodes?: Episode[];
  /** Whether Spotify included resume_point objects on fetched live episodes (false indicates missing user-read-playback-position scope). */
  resumePointsAvailable?: boolean;
  fetchedAt: string;
}

export interface LiveSyncProgress {
  stage: string;
  completedSteps: number;
  totalSteps: number;
  itemsLoaded: number;
}

export type LiveAnalyticsScope = 'live_api' | 'hybrid_export';
