import { detectPlaylistDuplicates, musicCoverage } from './managementEngine';
import type {
  ContentFilter,
  DateRangeKey,
  EntityRef,
  LibrarySnapshot,
  LiveAnalyticsData,
  Playlist,
  StreamEvent,
  Track,
} from '../types/domain';
import { buildLiveMediaArtworkMaps, dateRangeToSpotifyTimeRange } from '../data/liveAnalytics';
import { deriveTrackSonic, inferGenresFromMetadata, type SonicVector } from '../utils/musicTaxonomy';

export interface RankedItem {
  id: string;
  uri: string;
  name: string;
  subtitle: string;
  entityType: EntityRef['type'];
  minutes: number;
  streams: number;
  rankDelta: number | null; // positive = moved up, negative = moved down, null = new
  seed: string;
  kind: 'music' | 'podcast';
  imageUrl?: string;
}

export interface HeatmapCell {
  date: string;
  week: number;
  dayOfWeek: number;
  minutes: number;
  streams: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface GenreSeriesPoint {
  period: string;
  totals: Record<string, number>;
}

export interface IcebergTier {
  id: string;
  label: string;
  depthRange: string;
  artists: { id: string; name: string; obscurity: number; minutes: number }[];
}

export interface PlaylistHealthReport {
  playlistId: string;
  name: string;
  score: number;
  itemCount: number;
  musicCount: number;
  podcastCount: number;
  localCount: number;
  duplicateCount: number;
  unavailableCount: number;
  staleCount: number;
  artistDiversityPct: number;
  durationMin: number;
  readOnly: boolean;
}

export interface SkippedLikedTrack {
  track: Track;
  plays: number;
  skips: number;
  skipRate: number;
  avgSecPlayed: number;
}

export interface ForgottenObsession {
  artistName: string;
  artistId: string;
  peakYear: number;
  peakMinutes: number;
  recentMinutes: number;
  signatureTrack: string;
}

export interface AnalyticsSummary {
  liveEstimate: boolean;
  anchorDate: string;
  totalMinutes: number;
  totalStreams: number;
  musicMinutes: number;
  podcastMinutes: number;
  musicSharePct: number;
  podcastSharePct: number;
  uniqueArtists: number;
  uniqueTracks: number;
  uniqueShows: number;
  skipRatePct: number;
  completionRatePct: number;
  shuffleRatePct: number;

  topTracks: RankedItem[];
  recentTracks: RankedItem[];
  topArtists: RankedItem[];
  topAlbums: RankedItem[];
  topGenres: RankedItem[];
  topShows: RankedItem[];
  topEpisodes: RankedItem[];

  polarClock: { hour: number; musicMin: number; podcastMin: number; totalMin: number }[];
  chronotype: { label: string; peakHour: number; summary: string };
  heatmap: HeatmapCell[];
  streaks: {
    currentDays: number;
    longestDays: number;
    bingeDay: { date: string; streams: number; minutes: number };
    introTrack: { name: string; artist: string; uri: string; count: number } | null;
  };
  devices: { platform: string; streams: number; minutes: number; sharePct: number }[];
  mostSkippedYetLiked: SkippedLikedTrack[];
  discovery: {
    monthlyNewArtists: { month: string; count: number }[];
    topGenresList: string[];
    genreEvolution: GenreSeriesPoint[];
    forgottenObsessions: ForgottenObsession[];
  };
  eraTimeline: { decade: string; minutes: number; sharePct: number }[];
  listeningAge: number;
  obscurityIndex: number;
  iceberg: IcebergTier[];
  sonicRadar: SonicVector;
  podcastAnalytics: {
    completionFunnel: { stage: string; count: number; pct: number }[];
    lengthHistogram: { bucket: string; count: number; avgCompletionPct: number }[];
    backlogHours: number;
    weeklyPodcastHours: number;
    weeksToClearBacklog: number;
    finishedEpisodesCount: number;
    inProgressCount: number;
    unknownCount: number;
    abandonedCount: number;
  };
  playlistHealth: PlaylistHealthReport[];
}

export interface EntityDetailStats {
  title: string;
  subtitle: string;
  type: EntityRef['type'];
  spotifyUrl: string;
  seed: string;
  kind: 'music' | 'podcast';
  imageUrl?: string;
  totalStreams: number;
  totalMinutes: number;
  skipRatePct: number;
  firstPlayed: string | null;
  lastPlayed: string | null;
  monthlySparkline: { month: string; minutes: number }[];
  playlistsContaining: { id: string; name: string }[];
  metadataBadges: string[];
  description?: string;
  durationMs?: number;
}

export function getRangeCutoff(anchorMs: number, range: DateRangeKey): number {
  const DAY = 86_400_000;
  if (range === '30d') return anchorMs - 30 * DAY;
  if (range === '6m') return anchorMs - 183 * DAY;
  if (range === '1y') return anchorMs - 365 * DAY;
  return 0;
}

export function filterStreams(
  streams: StreamEvent[],
  dateRange: DateRangeKey,
  contentFilter: ContentFilter,
): StreamEvent[] {
  if (streams.length === 0) return [];
  const anchorMs = new Date(streams[0]!.ts).getTime();
  const cutoff = getRangeCutoff(anchorMs, dateRange);
  return streams.filter((ev) => {
    if (contentFilter !== 'all' && ev.contentType !== contentFilter) return false;
    if (cutoff > 0 && new Date(ev.ts).getTime() < cutoff) return false;
    return true;
  });
}

function buildRanked(
  events: StreamEvent[],
  priorEvents: StreamEvent[],
  extractor: (ev: StreamEvent) => {
    key: string;
    id: string;
    uri: string;
    name: string;
    subtitle: string;
    entityType: EntityRef['type'];
    kind: 'music' | 'podcast';
    imageUrl?: string;
  } | null,
  limit = 25,
): RankedItem[] {
  const tally = (list: StreamEvent[]) => {
    const map = new Map<
      string,
      {
        id: string;
        uri: string;
        name: string;
        subtitle: string;
        entityType: EntityRef['type'];
        kind: 'music' | 'podcast';
        imageUrl?: string;
        ms: number;
        streams: number;
      }
    >();
    for (const ev of list) {
      const info = extractor(ev);
      if (!info) continue;
      const cur = map.get(info.key);
      if (cur) {
        cur.ms += ev.msPlayed;
        cur.streams += 1;
        if (!cur.imageUrl && info.imageUrl) cur.imageUrl = info.imageUrl;
      } else {
        map.set(info.key, { ...info, ms: ev.msPlayed, streams: 1 });
      }
    }
    return map;
  };

  const currentMap = tally(events);
  const priorMap = tally(priorEvents);

  const priorOrder = Array.from(priorMap.entries())
    .sort((a, b) => b[1].ms - a[1].ms)
    .map(([k]) => k);
  const priorRankLookup = new Map<string, number>();
  priorOrder.forEach((k, idx) => priorRankLookup.set(k, idx + 1));

  return Array.from(currentMap.entries())
    .sort((a, b) => b[1].ms - a[1].ms)
    .slice(0, limit)
    .map(([key, row], idx) => {
      const prevRank = priorRankLookup.get(key);
      const rankDelta = prevRank !== undefined ? prevRank - (idx + 1) : null;
      return {
        id: row.id,
        uri: row.uri,
        name: row.name,
        subtitle: row.subtitle,
        entityType: row.entityType,
        minutes: Math.round((row.ms / 60_000) * 10) / 10,
        streams: row.streams,
        rankDelta,
        seed: row.id,
        kind: row.kind,
        imageUrl: row.imageUrl,
      };
    });
}

function recentPlaylistPlays(streams: StreamEvent[]) {
  const { latest, months } = musicCoverage(streams);
  if (months < 12) return null;
  const recent = new Set<string>();
  for (const event of streams) {
    if (event.msPlayed > 0 && Date.parse(event.ts) >= latest - 365 * 86_400_000) recent.add(event.uri);
  }
  return recent;
}

export function computePlaylistHealth(
  playlist: Playlist,
  streams: StreamEvent[],
  playedRecently = recentPlaylistPlays(streams),
): PlaylistHealthReport {
  const artistSet = new Set<string>();
  const duplicateCount = detectPlaylistDuplicates(playlist.items).filter(match => match.layer !== 'fuzzy').length;
  let unavailableCount = 0;
  let staleCount = 0;
  let musicCount = 0;
  let podcastCount = 0;
  let localCount = 0;
  let totalMs = 0;

  for (const item of playlist.items) {
    if (item.isLocal) localCount++;
    if (item.itemType === 'episode') {
      podcastCount++;
      totalMs += item.episode?.durationMs ?? 1_800_000;
    } else {
      musicCount++;
      const tr = item.track;
      totalMs += tr?.durationMs ?? 210_000;
      if (tr) {
        if (!tr.isAvailable) unavailableCount++;
        if (tr.artistNames[0]) artistSet.add(tr.artistNames[0]);
        if (playedRecently && !playedRecently.has(item.uri)) staleCount++;
      }
    }
  }

  const total = Math.max(1, playlist.items.length);
  const artistDiversityPct = Math.round((artistSet.size / Math.max(1, musicCount)) * 100);
  const dupePenalty = Math.min(35, (duplicateCount / total) * 140);
  const unavailPenalty = Math.min(25, (unavailableCount / total) * 120);
  const stalePenalty = Math.min(20, (staleCount / total) * 28);
  const diversityBonus = artistDiversityPct >= 55 ? 6 : 0;
  const rawScore = 100 - dupePenalty - unavailPenalty - stalePenalty + diversityBonus;

  return {
    playlistId: playlist.id,
    name: playlist.name,
    score: Math.max(18, Math.min(100, Math.round(rawScore))),
    itemCount: playlist.items.length,
    musicCount,
    podcastCount,
    localCount,
    duplicateCount,
    unavailableCount,
    staleCount,
    artistDiversityPct: Math.min(100, artistDiversityPct),
    durationMin: Math.round(totalMs / 60_000),
    readOnly: playlist.readOnly,
  };
}

export function computeAnalytics(
  allStreams: StreamEvent[],
  library: LibrarySnapshot,
  dateRange: DateRangeKey,
  contentFilter: ContentFilter,
  liveData: LiveAnalyticsData | null = null,
  useLiveTopRankings = false,
): AnalyticsSummary {
  // Live ranges select Spotify affinity rankings. Recent plays and undated
  // progress describe the same limited sample for all three ranges.
  const streams = filterStreams(allStreams, useLiveTopRankings ? 'all' : dateRange, contentFilter);
  const anchorIso = allStreams[0]?.ts || new Date().toISOString();
  const anchorMs = new Date(anchorIso).getTime();

  // Split filtered streams into current half vs prior half for period-over-period rank deltas
  const midIdx = Math.floor(streams.length / 2);
  const olderHalf = streams.slice(midIdx);

  // Lookup maps from library + live Spotify top/recent metadata
  const mediaMaps = buildLiveMediaArtworkMaps(liveData, library);
  const trackByUri = new Map<string, Track>(mediaMaps.extraTracksByUri);
  const artistByName = new Map<string, { id: string; genres: string[]; obscurity: number; imageUrl?: string }>();
  for (const [key, art] of mediaMaps.extraArtistsByName.entries()) {
    artistByName.set(key, {
      id: art.id,
      genres: art.genres,
      obscurity: art.obscurityHint,
      imageUrl: art.imageUrl,
    });
  }
  const showByName = new Map<string, { id: string; publisher: string }>();
  for (const s of library.followedShows) {
    showByName.set(s.name.toLowerCase(), { id: s.id, publisher: s.publisher });
  }
  const allKnownEpisodes = [...library.savedEpisodes, ...(liveData?.showEpisodes ?? [])];

  let totalMs = 0;
  let musicMs = 0;
  let podcastMs = 0;
  let skippedCount = 0;
  let shuffleCount = 0;
  const uniqueArtists = new Set<string>();
  const uniqueTracks = new Set<string>();
  const uniqueShows = new Set<string>();

  const polarClock = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    musicMin: 0,
    podcastMin: 0,
    totalMin: 0,
  }));

  const deviceMap = new Map<string, { streams: number; ms: number }>();
  const dayMap = new Map<string, { streams: number; ms: number; firstMusic?: { name: string; artist: string; uri: string; ts: string } }>();

  for (const ev of streams) {
    totalMs += ev.msPlayed;
    if (ev.contentType === 'music') {
      musicMs += ev.msPlayed;
      if (ev.artistName) uniqueArtists.add(ev.artistName);
      if (ev.trackName) uniqueTracks.add(ev.uri);
    } else {
      podcastMs += ev.msPlayed;
      if (ev.showName) uniqueShows.add(ev.showName);
    }
    if (ev.skipped) skippedCount++;
    if (ev.shuffle) shuffleCount++;
    if (!ev.ts) continue;

    const d = new Date(ev.ts);
    const hr = d.getUTCHours();
    const min = ev.msPlayed / 60_000;
    const slot = polarClock[hr]!;
    if (ev.contentType === 'music') slot.musicMin += min;
    else slot.podcastMin += min;
    slot.totalMin += min;

    const dev = deviceMap.get(ev.platform) ?? { streams: 0, ms: 0 };
    dev.streams += 1;
    dev.ms += ev.msPlayed;
    deviceMap.set(ev.platform, dev);

    const dayKey = ev.ts.slice(0, 10);
    const dayEntry = dayMap.get(dayKey) ?? { streams: 0, ms: 0 };
    dayEntry.streams += 1;
    dayEntry.ms += ev.msPlayed;
    if (ev.contentType === 'music' && ev.trackName) {
      if (!dayEntry.firstMusic || ev.ts < dayEntry.firstMusic.ts) {
        dayEntry.firstMusic = {
          name: ev.trackName,
          artist: ev.artistName ?? 'Unknown',
          uri: ev.uri,
          ts: ev.ts,
        };
      }
    }
    dayMap.set(dayKey, dayEntry);
  }

  const totalMinutes = Math.round(totalMs / 60_000);
  const musicMinutes = Math.round(musicMs / 60_000);
  const podcastMinutes = Math.round(podcastMs / 60_000);
  const musicSharePct = totalMs > 0 ? Math.round((musicMs / totalMs) * 100) : 0;
  const podcastSharePct = totalMs > 0 ? 100 - musicSharePct : 0;
  const skipRatePct = streams.length > 0 ? Math.round((skippedCount / streams.length) * 100) : 0;
  const completionRatePct = streams.length ? 100 - skipRatePct : 0;
  const shuffleRatePct = streams.length > 0 ? Math.round((shuffleCount / streams.length) * 100) : 0;

  // Chronotype classification
  const peakSlot = polarClock.reduce((best, cur) => (cur.totalMin > best.totalMin ? cur : best), polarClock[0]!);
  const lateNightMin = [21, 22, 23, 0, 1, 2].reduce((a, h) => a + polarClock[h]!.totalMin, 0);
  const morningMin = [6, 7, 8, 9, 10].reduce((a, h) => a + polarClock[h]!.totalMin, 0);
  const totalClockMin = Math.max(1, polarClock.reduce((a, h) => a + h.totalMin, 0));

  let chronotype = {
    label: 'All-Day Spinner',
    peakHour: peakSlot.hour,
    summary: 'Steady rotation from morning briefing through evening wind-down.',
  };
  if (!dayMap.size) {
    chronotype = { label: 'No dated plays', peakHour: 0, summary: 'Import listening history to see when you listen.' };
  } else if (lateNightMin / totalClockMin >= 0.34) {
    chronotype = {
      label: 'Twilight Tape Archivist',
      peakHour: peakSlot.hour,
      summary: `${Math.round((lateNightMin / totalClockMin) * 100)}% of your listening happens between 21:00 and 03:00 UTC, peaking around ${peakSlot.hour}:00.`,
    };
  } else if (morningMin / totalClockMin >= 0.32) {
    chronotype = {
      label: 'Early-Bird Commuter',
      peakHour: peakSlot.hour,
      summary: `${Math.round((morningMin / totalClockMin) * 100)}% of dated listening falls between 06:00 and 11:00 UTC.`,
    };
  }

  // 52-Week Activity Heatmap (anchored to latest event date)
  const heatmap: HeatmapCell[] = [];
  const totalDays = 52 * 7;
  const firstWeekday = new Date(anchorMs - (totalDays - 1) * 86_400_000).getUTCDay();
  const rawDayMinutes: number[] = [];
  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(anchorMs - i * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    rawDayMinutes.push(Math.round((dayMap.get(key)?.ms ?? 0) / 60_000));
  }
  const maxDayMin = Math.max(15, ...rawDayMinutes);
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(anchorMs - (totalDays - 1 - i) * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    const entry = dayMap.get(key);
    const minutes = Math.round((entry?.ms ?? 0) / 60_000);
    const ratio = minutes / maxDayMin;
    const level: 0 | 1 | 2 | 3 | 4 =
      minutes === 0 ? 0 : ratio < 0.25 ? 1 : ratio < 0.5 ? 2 : ratio < 0.78 ? 3 : 4;
    heatmap.push({
      date: key,
      week: Math.floor((i + firstWeekday) / 7),
      dayOfWeek: d.getUTCDay(),
      minutes,
      streams: entry?.streams ?? 0,
      level,
    });
  }

  // Streaks, Binge Day & Intro Track
  const activeDates = Array.from(dayMap.keys()).sort();
  let longestDays = 0;
  let run = 0;
  let prevDayMs = 0;
  for (const ds of activeDates) {
    const ms = new Date(`${ds}T00:00:00Z`).getTime();
    if (prevDayMs && ms - prevDayMs === 86_400_000) run += 1;
    else run = 1;
    if (run > longestDays) longestDays = run;
    prevDayMs = ms;
  }

  let currentDays = 0;
  for (let offset = 0; offset < 365; offset++) {
    const k = new Date(anchorMs - offset * 86_400_000).toISOString().slice(0, 10);
    if (dayMap.has(k)) currentDays++;
    else break;
  }

  let bingeDay = { date: anchorIso.slice(0, 10), streams: 0, minutes: 0 };
  const introCounts = new Map<string, { name: string; artist: string; uri: string; count: number }>();
  for (const [date, entry] of dayMap.entries()) {
    const mins = Math.round(entry.ms / 60_000);
    if (mins > bingeDay.minutes) {
      bingeDay = { date, streams: entry.streams, minutes: mins };
    }
    if (entry.firstMusic) {
      const cur = introCounts.get(entry.firstMusic.uri) ?? {
        name: entry.firstMusic.name,
        artist: entry.firstMusic.artist,
        uri: entry.firstMusic.uri,
        count: 0,
      };
      cur.count += 1;
      introCounts.set(entry.firstMusic.uri, cur);
    }
  }
  const introTrack =
    Array.from(introCounts.values()).sort((a, b) => b.count - a.count)[0] ?? null;

  // Top Rankings (all 6 entity types)
  // Match the complete recent sample before limiting the rows shown in the UI.
  // A shorter track can fall outside a duration-based top 25 even with repeats.
  const sampleLimit = useLiveTopRankings ? streams.length : 25;
  const streamTopTracks = buildRanked(streams, olderHalf, (ev) => {
    if (ev.contentType !== 'music' || !ev.trackName) return null;
    const libTrack = trackByUri.get(ev.uri);
    return {
      key: ev.uri,
      id: libTrack?.id ?? ev.uri,
      uri: ev.uri,
      name: ev.trackName,
      subtitle: ev.artistName ?? 'Unknown Artist',
      entityType: 'track',
      kind: 'music',
      imageUrl: libTrack?.imageUrl ?? mediaMaps.trackImageByUri.get(ev.uri),
    };
  }, sampleLimit);

  const streamTopArtists = buildRanked(streams, olderHalf, (ev) => {
    if (ev.contentType !== 'music' || !ev.artistName) return null;
    const info = artistByName.get(ev.artistName.toLowerCase());
    const id = info?.id ?? `art_${ev.artistName.toLowerCase().replace(/\s+/g, '_')}`;
    return {
      key: ev.artistName.toLowerCase(),
      id,
      uri: `spotify:artist:${id}`,
      name: ev.artistName,
      subtitle: info?.genres.slice(0, 2).join(' · ') || 'Artist',
      entityType: 'artist',
      kind: 'music',
      imageUrl: info?.imageUrl ?? mediaMaps.artistImageByName.get(ev.artistName.toLowerCase()),
    };
  }, sampleLimit);

  const liveSpotifyRange = dateRangeToSpotifyTimeRange(dateRange);
  const liveTrackList = useLiveTopRankings && contentFilter !== 'podcast' ? (liveData?.topTracks[liveSpotifyRange] ?? []) : [];
  const liveArtistList = useLiveTopRankings && contentFilter !== 'podcast' ? (liveData?.topArtists[liveSpotifyRange] ?? []) : [];

  const streamTrackLookup = new Map(streamTopTracks.map((t) => [t.uri, t]));
  const topTracks: RankedItem[] =
    useLiveTopRankings
      ? liveTrackList.slice(0, 50).map((tr) => {
          const matched = streamTrackLookup.get(tr.uri);
          const estStreams = matched?.streams ?? 0;
          const estMin = matched?.minutes ?? 0;
          return {
            id: tr.id,
            uri: tr.uri,
            name: tr.name,
            subtitle: tr.artistNames.join(', '),
            entityType: 'track',
            minutes: estMin,
            streams: estStreams,
            rankDelta: matched?.rankDelta ?? 0,
            seed: tr.id,
            kind: 'music',
            imageUrl: tr.imageUrl ?? mediaMaps.trackImageByUri.get(tr.uri),
          };
        })
      : streamTopTracks;

  const streamArtistLookup = new Map(streamTopArtists.map((a) => [a.name.toLowerCase(), a]));
  const topArtists: RankedItem[] =
    useLiveTopRankings
      ? liveArtistList.slice(0, 25).map((art) => {
          const matched = streamArtistLookup.get(art.name.toLowerCase());
          const estStreams = matched?.streams ?? 0;
          const estMin = matched?.minutes ?? 0;
          return {
            id: art.id,
            uri: art.uri,
            name: art.name,
            subtitle: art.genres.slice(0, 2).join(' · ') || 'Artist',
            entityType: 'artist',
            minutes: estMin,
            streams: estStreams,
            rankDelta: matched?.rankDelta ?? 0,
            seed: art.id,
            kind: 'music',
            imageUrl: art.imageUrl ?? mediaMaps.artistImageByName.get(art.name.toLowerCase()),
          };
        })
      : streamTopArtists;

  const topAlbums = buildRanked(streams, olderHalf, (ev) => {
    if (ev.contentType !== 'music' || !ev.albumName) return null;
    const tr = trackByUri.get(ev.uri);
    const id = tr?.albumId ?? `alb_${ev.albumName.toLowerCase().replace(/\s+/g, '_')}`;
    const albKey = `${ev.artistName ?? ''}::${ev.albumName}`.toLowerCase();
    return {
      key: albKey,
      id,
      uri: `spotify:album:${id}`,
      name: ev.albumName,
      subtitle: ev.artistName ?? 'Unknown Artist',
      entityType: 'album',
      kind: 'music',
      imageUrl: tr?.imageUrl ?? mediaMaps.albumImageByKey.get(albKey),
    };
  });

  const topShows = buildRanked(streams, olderHalf, (ev) => {
    if (ev.contentType !== 'podcast' || !ev.showName) return null;
    const showInfo = showByName.get(ev.showName.toLowerCase());
    const id = showInfo?.id ?? `show_${ev.showName.toLowerCase().replace(/\s+/g, '_')}`;
    return {
      key: ev.showName.toLowerCase(),
      id,
      uri: `spotify:show:${id}`,
      name: ev.showName,
      subtitle: showInfo?.publisher || 'Podcast Show',
      entityType: 'show',
      kind: 'podcast',
      imageUrl: mediaMaps.showImageByName.get(ev.showName.toLowerCase()),
    };
  });

  const topEpisodes = buildRanked(streams, olderHalf, (ev) => {
    if (ev.contentType !== 'podcast' || !ev.episodeName) return null;
    const ep = allKnownEpisodes.find((e) => e.uri === ev.uri || e.name === ev.episodeName);
    return {
      key: `${ev.showName ?? ''}::${ev.episodeName}`.toLowerCase(),
      id: ep?.id ?? ev.uri,
      uri: ev.uri,
      name: ev.episodeName,
      subtitle: ev.showName ?? 'Podcast',
      entityType: 'episode',
      kind: 'podcast',
      imageUrl: ep?.imageUrl ?? mediaMaps.episodeImageByUri.get(ev.uri) ?? (ev.showName ? mediaMaps.showImageByName.get(ev.showName.toLowerCase()) : undefined),
    };
  });

  // Genres ranking + streamgraph evolution + Era Timeline
  const genreTotals = new Map<string, { ms: number; streams: number }>();
  const quarterGenreMap = new Map<string, Record<string, number>>();
  const decadeMap = new Map<string, number>();
  let weightedYearSum = 0;
  let weightedYearMs = 0;

  for (const ev of streams) {
    if (ev.contentType !== 'music') continue;
    const tr = trackByUri.get(ev.uri);
    const artInfo = ev.artistName ? artistByName.get(ev.artistName.toLowerCase()) : undefined;
    const genres = tr?.genres.length
      ? tr.genres
      : artInfo?.genres.length
        ? artInfo.genres
        : inferGenresFromMetadata(ev.artistName ?? '', ev.albumName ?? '');

    const d = new Date(ev.ts);
    const q = `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
    const qBucket = quarterGenreMap.get(q) ?? {};

    for (const g of genres) {
      const cur = genreTotals.get(g) ?? { ms: 0, streams: 0 };
      cur.ms += ev.msPlayed / genres.length;
      cur.streams += 1;
      genreTotals.set(g, cur);
      qBucket[g] = (qBucket[g] ?? 0) + ev.msPlayed / 60_000 / genres.length;
    }
    quarterGenreMap.set(q, qBucket);

    if (!tr?.releaseYear) {
      decadeMap.set('Unknown', (decadeMap.get('Unknown') ?? 0) + ev.msPlayed / 60_000);
      continue;
    }
    const releaseYear = tr.releaseYear;
    const decade = `${Math.floor(releaseYear / 10) * 10}s`;
    decadeMap.set(decade, (decadeMap.get(decade) ?? 0) + ev.msPlayed / 60_000);
    weightedYearSum += releaseYear * ev.msPlayed;
    weightedYearMs += ev.msPlayed;
  }

  const topGenres: RankedItem[] = Array.from(genreTotals.entries())
    .sort((a, b) => b[1].ms - a[1].ms)
    .slice(0, 12)
    .map(([genre, v]) => ({
      id: `genre_${genre}`,
      uri: `genre:${genre}`,
      name: genre.replace(/\b\w/g, (c) => c.toUpperCase()),
      subtitle: `${Math.round((v.ms / Math.max(1, musicMs)) * 100)}% of music time`,
      entityType: 'artist',
      minutes: Math.round(v.ms / 60_000),
      streams: v.streams,
      rankDelta: 0,
      seed: genre,
      kind: 'music',
    }));

  const topGenresList = Array.from(genreTotals.entries())
    .sort((a, b) => b[1].ms - a[1].ms)
    .slice(0, 5)
    .map(([g]) => g);

  const genreEvolution: GenreSeriesPoint[] = Array.from(quarterGenreMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12)
    .map(([period, totals]) => {
      const filtered: Record<string, number> = {};
      for (const g of topGenresList) filtered[g] = Math.round(totals[g] ?? 0);
      return { period, totals: filtered };
    });

  // Era timeline & Listening Age
  const totalDecadeMin = Math.max(1, Array.from(decadeMap.values()).reduce((a, b) => a + b, 0));
  const eraTimeline = Array.from(decadeMap.keys()).sort().map((decade) => {
    const minutes = Math.round(decadeMap.get(decade) ?? 0);
    return {
      decade,
      minutes,
      sharePct: Math.round((minutes / totalDecadeMin) * 100),
    };
  });
  const avgReleaseYear = weightedYearMs > 0 ? weightedYearSum / weightedYearMs : 2018;
  // Classic Listening Age heuristic: people form musical anchor around age 18-20
  const listeningAge = weightedYearMs ? Math.round(new Date().getUTCFullYear() - avgReleaseYear + 19) : 0;

  // Most Skipped Yet Liked (actionable list)
  const likedUriSet = new Set(library.likedTracks.map((t) => t.uri));
  const likedSkipStats = new Map<string, { plays: number; skips: number; totalMs: number }>();
  for (const ev of allStreams) {
    if (ev.contentType !== 'music' || !likedUriSet.has(ev.uri)) continue;
    const cur = likedSkipStats.get(ev.uri) ?? { plays: 0, skips: 0, totalMs: 0 };
    cur.plays += 1;
    if (ev.skipped) cur.skips += 1;
    cur.totalMs += ev.msPlayed;
    likedSkipStats.set(ev.uri, cur);
  }
  const mostSkippedYetLiked: SkippedLikedTrack[] = library.likedTracks
    .map((track) => {
      const st = likedSkipStats.get(track.uri);
      if (!st || st.plays < 3) return null;
      const skipRate = st.skips / st.plays;
      if (skipRate < 0.35) return null;
      return {
        track,
        plays: st.plays,
        skips: st.skips,
        skipRate,
        avgSecPlayed: Math.round(st.totalMs / st.plays / 1000),
      };
    })
    .filter((x): x is SkippedLikedTrack => x !== null)
    .sort((a, b) => b.skipRate - a.skipRate || b.skips - a.skips)
    .slice(0, 12);

  // Discovery rate & Forgotten Obsessions
  const chronoMusic = [...allStreams].filter((s) => s.contentType === 'music').reverse();
  const seenArtistsGlobal = new Set<string>();
  const monthlyDiscovery = new Map<string, number>();
  const artistYearMins = new Map<string, Map<number, number>>();
  const artistTopTrack = new Map<string, string>();

  for (const ev of chronoMusic) {
    if (!ev.artistName) continue;
    const month = ev.ts.slice(0, 7);
    const year = Number(ev.ts.slice(0, 4));
    if (!seenArtistsGlobal.has(ev.artistName)) {
      seenArtistsGlobal.add(ev.artistName);
      monthlyDiscovery.set(month, (monthlyDiscovery.get(month) ?? 0) + 1);
    }
    const yMap = artistYearMins.get(ev.artistName) ?? new Map<number, number>();
    yMap.set(year, (yMap.get(year) ?? 0) + ev.msPlayed / 60_000);
    artistYearMins.set(ev.artistName, yMap);
    if (ev.trackName && !artistTopTrack.has(ev.artistName)) {
      artistTopTrack.set(ev.artistName, ev.trackName);
    }
  }

  const monthlyNewArtists = Array.from(monthlyDiscovery.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12)
    .map(([month, count]) => ({ month, count }));

  const recentYear = new Date(anchorMs).getUTCFullYear();
  const forgottenObsessions: ForgottenObsession[] = [];
  for (const [artistName, yMap] of artistYearMins.entries()) {
    let peakYear = recentYear;
    let peakMinutes = 0;
    for (const [yr, mins] of yMap.entries()) {
      if (yr <= recentYear - 2 && mins > peakMinutes) {
        peakMinutes = mins;
        peakYear = yr;
      }
    }
    const recentMinutes = Math.round(yMap.get(recentYear) ?? 0);
    if (peakMinutes >= 45 && recentMinutes <= peakMinutes * 0.25) {
      const info = artistByName.get(artistName.toLowerCase());
      forgottenObsessions.push({
        artistName,
        artistId: info?.id ?? `art_${artistName.toLowerCase().replace(/\s+/g, '_')}`,
        peakYear,
        peakMinutes: Math.round(peakMinutes),
        recentMinutes,
        signatureTrack: artistTopTrack.get(artistName) ?? 'Top Cut',
      });
    }
  }
  forgottenObsessions.sort((a, b) => b.peakMinutes - a.peakMinutes);

  // The legacy taste-code field now measures personal rotation beyond the
  // five most played artists. Spotify does not supply global popularity here.
  const topFiveMs = streamTopArtists.slice(0, 5).reduce((sum, a) => sum + a.minutes * 60000, 0);
  const obscurityIndex = musicMs ? Math.max(0, Math.round(100 * (1 - topFiveMs / musicMs))) : 0;
  const artistRows = topArtists.map((artist, index) => ({
    id: artist.id, name: artist.name, obscurity: index + 1, minutes: Math.round(artist.minutes),
  }));
  const tierDefs = [
    ['sky', 'Above the Waterline', 1, 5],
    ['surface', 'Sunlit Surface', 6, 9],
    ['shallows', 'The Shallows', 10, 13],
    ['twilight', 'Twilight Zone', 14, 17],
    ['midnight', 'Midnight Shelf', 18, 21],
    ['abyss', 'The Abyss', 22, 25],
  ] as const;
  const iceberg: IcebergTier[] = tierDefs.map(([id, label, first, last]) => ({
    id, label, depthRange: `Ranks ${first}–${last}`, artists: artistRows.slice(first - 1, last),
  }));

  // Resilient 6-axis Sonic Radar (ZERO deprecated /audio-features calls)
  const lateNightRatio = lateNightMin / totalClockMin;
  let sonicAcc = [0, 0, 0, 0, 0];
  let sonicWeight = 0;
  for (const ev of streams) {
    if (ev.contentType !== 'music') continue;
    const tr = trackByUri.get(ev.uri);
    const vec = deriveTrackSonic({
      genres: tr?.genres ?? inferGenresFromMetadata(ev.artistName ?? ''),
      releaseYear: tr?.releaseYear ?? 2020,
      durationMs: tr?.durationMs ?? ev.msPlayed,
      lateNightRatio,
    });
    const w = Math.max(1, ev.msPlayed / 60_000);
    sonicAcc = sonicAcc.map((v, i) => v + vec[i]! * w);
    sonicWeight += w;
  }
  const avgSonic =
    sonicWeight > 0 ? sonicAcc.map((v) => Math.round(v / sonicWeight)) : [60, 68, 58, 52, 70];
  const eclecticism = Math.min(
    98,
    Math.round(35 + genreTotals.size * 3.8 + (uniqueArtists.size / Math.max(1, streams.length / 40)) * 8),
  );
  const sonicRadar: SonicVector = {
    energy: avgSonic[0]!,
    warmth: avgSonic[1]!,
    tempoFeel: avgSonic[2]!,
    acousticness: avgSonic[3]!,
    depth: avgSonic[4]!,
    eclecticism,
  };

  // Dedicated Podcast Analytics
  const podcastStreams = streams.filter((s) => s.contentType === 'podcast');
  const podCount = podcastStreams.length;
  const podTotal = Math.max(1, podCount);
  const isPodCompleted = (s: StreamEvent): boolean => {
    if (useLiveTopRankings) return s.reasonEnd === 'trackdone';
    if (s.skipped) return false;
    if (s.durationMs !== undefined && s.durationMs > 0) {
      return s.msPlayed >= s.durationMs * 0.85 || (s.reasonEnd === 'trackdone' && s.msPlayed >= s.durationMs * 0.7);
    }
    // Export history omits episode durationMs: trust non-skipped trackdone (>= 60s) or >= 25.5m
    return (s.reasonEnd === 'trackdone' && s.msPlayed >= 60_000) || s.msPlayed >= 1_530_000;
  };
  const podDone = podcastStreams.filter((s) => isPodCompleted(s)).length;
  const pod75 = podcastStreams.filter((s) =>
    isPodCompleted(s) ||
    (s.durationMs !== undefined && s.durationMs > 0
      ? s.msPlayed >= s.durationMs * 0.75
      : s.msPlayed >= 1_350_000),
  ).length;
  const pod25 = podcastStreams.filter((s) =>
    isPodCompleted(s) ||
    (s.durationMs !== undefined && s.durationMs > 0
      ? s.msPlayed >= s.durationMs * 0.25
      : s.msPlayed >= 300_000),
  ).length;

  const lengthBuckets = [
    { bucket: '<25m', min: 0, max: 25, count: 0, compSum: 0 },
    { bucket: '25–45m', min: 25, max: 45, count: 0, compSum: 0 },
    { bucket: '45–75m', min: 45, max: 75, count: 0, compSum: 0 },
    { bucket: '75m+', min: 75, max: 999, count: 0, compSum: 0 },
  ];
  for (const s of podcastStreams) {
    const durMin = (s.durationMs ?? s.msPlayed) / 60_000;
    const comp = isPodCompleted(s)
      ? 1
      : Math.min(1, s.msPlayed / Math.max(1, s.durationMs ?? Math.max(s.msPlayed, 1_800_000)));
    const b = lengthBuckets.find((x) => durMin >= x.min && durMin < x.max) ?? lengthBuckets[3]!;
    b.count += 1;
    b.compSum += comp;
  }

  let backlogMs = 0;
  let finishedEpisodesCount = 0;
  let inProgressCount = 0;
  let unknownCount = 0;
  let abandonedCount = 0;
  for (const ep of library.savedEpisodes) {
    if (ep.hasResumePoint === false) {
      unknownCount++;
      backlogMs += ep.durationMs;
      continue;
    }
    const ratio = ep.durationMs > 0 ? ep.resumePoint.resumePositionMs / ep.durationMs : 0;
    if (ep.resumePoint.fullyPlayed) {
      finishedEpisodesCount++;
    } else {
      backlogMs += Math.max(0, ep.durationMs - ep.resumePoint.resumePositionMs);
      if (ratio > 0 && (ratio < 0.1 || ratio > 0.9)) abandonedCount++;
      else if (ratio >= 0.1 && ratio <= 0.9) inProgressCount++;
    }
  }
  const backlogHours = Math.round((backlogMs / 3_600_000) * 10) / 10;
  const maxRangeWeeks = dateRange === '30d' ? 4.3 : dateRange === '6m' ? 26 : dateRange === '1y' ? 52 : 200;
  const oldestPodMs = podcastStreams.length > 0 ? new Date(podcastStreams[podcastStreams.length - 1]!.ts).getTime() : anchorMs;
  const newestPodMs = podcastStreams.length > 0 ? new Date(podcastStreams[0]!.ts).getTime() : anchorMs;
  const observedWeeks = Math.max(1, (newestPodMs - oldestPodMs) / (7 * 86_400_000));
  const spanWeeks = Math.min(maxRangeWeeks, Math.max(1, observedWeeks));
  const weeklyPodcastHours =
    !useLiveTopRankings && podcastMinutes > 0
      ? Math.max(0.1, Math.round((podcastMinutes / 60 / spanWeeks) * 10) / 10)
      : 0;
  const weeksToClearBacklog =
    weeklyPodcastHours > 0 ? Math.round((backlogHours / weeklyPodcastHours) * 10) / 10 : 0;

  const devices = Array.from(deviceMap.entries())
    .map(([platform, v]) => ({
      platform,
      streams: v.streams,
      minutes: Math.round(v.ms / 60_000),
      sharePct: Math.round((v.ms / Math.max(1, totalMs)) * 100),
    }))
    .sort((a, b) => b.minutes - a.minutes);

  const recentPlays = useLiveTopRankings ? null : recentPlaylistPlays(allStreams);
  const playlistHealth = library.playlists.filter(pl => !pl.itemsPending)
    .map(pl => computePlaylistHealth(pl, allStreams, recentPlays));

  return {
    liveEstimate: useLiveTopRankings,
    anchorDate: anchorIso,
    totalMinutes,
    totalStreams: streams.length,
    musicMinutes,
    podcastMinutes,
    musicSharePct,
    podcastSharePct,
    uniqueArtists: uniqueArtists.size,
    uniqueTracks: uniqueTracks.size,
    uniqueShows: uniqueShows.size,
    skipRatePct,
    completionRatePct,
    shuffleRatePct,
    topTracks,
    recentTracks: useLiveTopRankings ? [...streamTopTracks].sort((a, b) => b.streams - a.streams) : [],
    topArtists,
    topAlbums,
    topGenres,
    topShows,
    topEpisodes,
    polarClock: polarClock.map((p) => ({
      hour: p.hour,
      musicMin: Math.round(p.musicMin),
      podcastMin: Math.round(p.podcastMin),
      totalMin: Math.round(p.totalMin),
    })),
    chronotype,
    heatmap,
    streaks: {
      currentDays,
      longestDays,
      bingeDay,
      introTrack,
    },
    devices,
    mostSkippedYetLiked,
    discovery: {
      monthlyNewArtists,
      topGenresList,
      genreEvolution,
      forgottenObsessions: forgottenObsessions.slice(0, 6),
    },
    eraTimeline,
    listeningAge,
    obscurityIndex,
    iceberg,
    sonicRadar,
    podcastAnalytics: {
      completionFunnel: [
        { stage: 'Started', count: podCount, pct: podCount > 0 ? 100 : 0 },
        { stage: 'Past 25%', count: pod25, pct: podCount > 0 ? Math.round((pod25 / podTotal) * 100) : 0 },
        { stage: 'Past 75%', count: pod75, pct: podCount > 0 ? Math.round((pod75 / podTotal) * 100) : 0 },
        { stage: 'Completed', count: podDone, pct: podCount > 0 ? Math.round((podDone / podTotal) * 100) : 0 },
      ],
      lengthHistogram: lengthBuckets.map((b) => ({
        bucket: b.bucket,
        count: b.count,
        avgCompletionPct: b.count > 0 ? Math.round((b.compSum / b.count) * 100) : 0,
      })),
      backlogHours,
      weeklyPodcastHours,
      weeksToClearBacklog,
      finishedEpisodesCount,
      inProgressCount,
      unknownCount,
      abandonedCount,
    },
    playlistHealth,
  };
}

export function computeEntityStats(
  ref: EntityRef,
  streams: StreamEvent[],
  library: LibrarySnapshot,
  liveData: LiveAnalyticsData | null = null,
): EntityDetailStats {
  const mediaMaps = buildLiveMediaArtworkMaps(liveData, library);
  let title = ref.id;
  let subtitle = '';
  let spotifyUrl = 'https://open.spotify.com/';
  let kind: 'music' | 'podcast' = 'music';
  let imageUrl: string | undefined;
  let metadataBadges: string[] = [];
  let description: string | undefined;
  let durationMs: number | undefined;
  let matchingEvents: StreamEvent[] = [];
  let playlistsContaining: { id: string; name: string }[] = [];

  if (ref.type === 'track') {
    const tr =
      library.likedTracks.find((t) => t.id === ref.id || t.uri === ref.id) ??
      library.playlists.flatMap((p) => p.items).find((i) => i.track?.id === ref.id || i.uri === ref.id)?.track ??
      Array.from(mediaMaps.extraTracksByUri.values()).find((t) => t.id === ref.id || t.uri === ref.id);
    title = tr?.name ?? ref.id;
    subtitle = tr ? `${tr.artistNames.join(', ')} · ${tr.albumName}` : 'Track';
    spotifyUrl = tr?.spotifyUrl ?? spotifyUrl;
    durationMs = tr?.durationMs;
    imageUrl = tr?.imageUrl ?? (tr ? mediaMaps.trackImageByUri.get(tr.uri) : mediaMaps.trackImageByUri.get(ref.id));
    metadataBadges = [
      ...(tr?.genres ?? []),
      tr?.releaseYear ? `${tr.releaseYear}` : '',
      tr?.isrc ? `ISRC ${tr.isrc}` : '',
      tr && !tr.isAvailable ? 'Unavailable' : '',
    ].filter(Boolean);
    // A matching title and artist can describe several distinct Spotify recordings.
    const uri = tr?.uri ?? ref.id;
    matchingEvents = streams.filter(ev => ev.contentType === 'music' && (
      ev.uri === uri || ev.uri === ref.id ||
      (!liveData && tr && !ev.uri && ev.trackName === tr.name && ev.artistName === tr.artistNames[0])
    ));
    playlistsContaining = library.playlists
      .filter((p) => p.items.some((i) => i.uri === tr?.uri || i.uri === ref.id))
      .map((p) => ({ id: p.id, name: p.name }));
  } else if (ref.type === 'artist') {
    const art =
      library.followedArtists.find((a) => a.id === ref.id || a.name.toLowerCase() === ref.id.toLowerCase()) ??
      Array.from(mediaMaps.extraArtistsByName.values()).find(
        (a) => a.id === ref.id || a.name.toLowerCase() === ref.id.toLowerCase(),
      );
    title = art?.name ?? ref.id.replace(/^art_/, '');
    subtitle = art?.genres.join(' · ') || 'Artist';
    spotifyUrl = art?.spotifyUrl ?? spotifyUrl;
    imageUrl = art?.imageUrl ?? mediaMaps.artistImageByName.get(title.toLowerCase());
    metadataBadges = [
      ...(art?.genres ?? []),
      art?.era ? `${art.era} Era` : '',
    ].filter(Boolean);
    matchingEvents = streams.filter(
      (ev) => ev.contentType === 'music' && ev.artistName?.toLowerCase() === title.toLowerCase(),
    );
    playlistsContaining = library.playlists
      .filter((p) => p.items.some((i) => i.track?.artistNames.some((n) => n.toLowerCase() === title.toLowerCase())))
      .map((p) => ({ id: p.id, name: p.name }));
  } else if (ref.type === 'album') {
    const alb = library.savedAlbums.find((a) => a.id === ref.id || a.name.toLowerCase() === ref.id.toLowerCase());
    const matchedTrack = Array.from(mediaMaps.extraTracksByUri.values()).find((t) => t.albumId === ref.id);
    title = alb?.name ?? matchedTrack?.albumName ?? ref.id;
    subtitle = alb
      ? `${alb.artistName} · ${alb.releaseYear || 'Year unknown'}`
      : matchedTrack
        ? `${matchedTrack.artistNames[0]} · ${matchedTrack.releaseYear || 'Year unknown'}`
        : 'Album';
    spotifyUrl = alb?.spotifyUrl ?? spotifyUrl;
    imageUrl = alb?.imageUrl ?? matchedTrack?.imageUrl;
    metadataBadges = alb ? [...alb.genres, `${alb.totalTracks} tracks`] : [];
    matchingEvents = streams.filter(
      (ev) => ev.contentType === 'music' && ev.albumName?.toLowerCase() === title.toLowerCase(),
    );
  } else if (ref.type === 'show') {
    kind = 'podcast';
    const show = library.followedShows.find((s) => s.id === ref.id || s.name.toLowerCase() === ref.id.toLowerCase());
    const fallbackStreamShow = !show
      ? streams.find(
          (ev) =>
            ev.contentType === 'podcast' &&
            ev.showName &&
            (`show_${ev.showName.toLowerCase().replace(/\s+/g, '_')}` === ref.id ||
              ev.showName.toLowerCase() === ref.id.toLowerCase()),
        )?.showName
      : undefined;
    title = show?.name ?? fallbackStreamShow ?? ref.id;
    subtitle = show ? `${show.publisher} · ${show.category}` : 'Podcast Show';
    spotifyUrl = show?.spotifyUrl ?? spotifyUrl;
    imageUrl = show?.imageUrl ?? mediaMaps.showImageByName.get(title.toLowerCase());
    description = show?.description;
    metadataBadges = show ? [
      show.category,
      show.avgEpisodeMin ? `~${show.avgEpisodeMin}m avg` : '',
      show.totalEpisodes ? `${show.totalEpisodes} episodes` : '',
    ].filter(Boolean) : [];
    matchingEvents = streams.filter(
      (ev) => ev.contentType === 'podcast' && ev.showName?.toLowerCase() === title.toLowerCase(),
    );
  } else if (ref.type === 'episode') {
    kind = 'podcast';
    const ep =
      library.savedEpisodes.find((e) => e.id === ref.id || e.uri === ref.id) ??
      liveData?.showEpisodes?.find((e) => e.id === ref.id || e.uri === ref.id) ??
      library.playlists.flatMap(p => p.items).find(i => i.episode?.id === ref.id || i.episode?.uri === ref.id)?.episode;
    const played = ep ? undefined : streams.find(ev => ev.contentType === 'podcast' && ev.uri === ref.id && ev.episodeName);
    title = ep?.name ?? played?.episodeName ?? ref.id;
    subtitle = ep ? `${ep.showName} · ${ep.publisher}` : played?.showName ?? 'Podcast Episode';
    spotifyUrl = ep?.spotifyUrl ?? spotifyUrl;
    durationMs = ep?.durationMs || undefined;
    imageUrl = ep?.imageUrl ?? mediaMaps.episodeImageByUri.get(ep?.uri ?? ref.id);
    description = ep?.description;
    if (ep) {
      const pct = Math.round((ep.resumePoint.resumePositionMs / Math.max(1, ep.durationMs)) * 100);
      metadataBadges = [
        ep.hasResumePoint === false ? 'Progress unavailable' : ep.resumePoint.fullyPlayed ? 'Finished' : `${pct}% played`,
        durationMs ? `${Math.round(durationMs / 60_000)} min` : '',
      ].filter(Boolean);
    }
    matchingEvents = streams.filter(
      (ev) => ev.contentType === 'podcast' && (ev.uri === (ep?.uri ?? ref.id) || (ep && ev.episodeName === ep.name)),
    );
    playlistsContaining = library.playlists
      .filter((p) => p.items.some((i) => i.uri === ep?.uri))
      .map((p) => ({ id: p.id, name: p.name }));
  } else if (ref.type === 'playlist') {
    const pl = library.playlists.find((p) => p.id === ref.id);
    title = pl?.name ?? ref.id;
    subtitle = pl ? `By ${pl.ownerName} · ${pl.itemsPending ? 'Tracks not loaded' : pl.items.length + ' items'}` : 'Playlist';
    spotifyUrl = pl?.spotifyUrl ?? spotifyUrl;
    imageUrl = pl?.coverDataUrl;
    description = pl?.description;
    const health = pl && !pl.itemsPending ? computePlaylistHealth(pl, streams) : null;
    metadataBadges = health
      ? [`Health ${health.score}/100`, `${health.durationMin} min`, pl?.readOnly ? 'Read-Only' : 'Editable']
      : [];
    const uris = new Set((pl?.items ?? []).map((i) => i.uri));
    matchingEvents = streams.filter((ev) => uris.has(ev.uri));
  }

  const totalMs = matchingEvents.reduce((acc, ev) => acc + ev.msPlayed, 0);
  const skips = matchingEvents.filter((ev) => ev.skipped).length;
  const sorted = matchingEvents.filter(event => event.ts).sort((a, b) => a.ts.localeCompare(b.ts));

  const monthMap = new Map<string, number>();
  for (const ev of sorted) {
    const m = ev.ts.slice(0, 7);
    monthMap.set(m, (monthMap.get(m) ?? 0) + ev.msPlayed / 60_000);
  }
  const monthlySparkline = Array.from(monthMap.entries())
    .slice(-12)
    .map(([month, mins]) => ({ month, minutes: Math.round(mins) }));

  return {
    title,
    subtitle,
    type: ref.type,
    spotifyUrl,
    seed: ref.id,
    kind,
    imageUrl,
    totalStreams: matchingEvents.length,
    totalMinutes: Math.round(totalMs / 60_000),
    skipRatePct: matchingEvents.length > 0 ? Math.round((skips / matchingEvents.length) * 100) : 0,
    firstPlayed: sorted[0]?.ts ?? null,
    lastPlayed: sorted[sorted.length - 1]?.ts ?? null,
    monthlySparkline,
    playlistsContaining,
    metadataBadges,
    description,
    durationMs,
  };
}
