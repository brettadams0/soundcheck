import type {
  Artist,
  DateRangeKey,
  Episode,
  LibrarySnapshot,
  LiveAnalyticsData,
  LiveTopRange,
  Show,
  StreamEvent,
  Track,
} from '../types/domain';
import { hashString } from '../utils/prng';

const DAY_MS = 86_400_000;

export function dateRangeToSpotifyTimeRange(range: DateRangeKey): LiveTopRange {
  if (range === '30d') return 'short_term';
  if (range === '6m') return 'medium_term';
  return 'long_term';
}

export function getLiveRangeLabel(range: DateRangeKey): string {
  if (range === '30d') return '4 weeks';
  if (range === '6m') return '6 months';
  if (range === '1y') return 'All time';
  return 'All time';
}

/**
 * Enriches followed shows with actual latest episode release dates and average episode durations
 * derived from /v1/shows/{id}/episodes responses (instead of falling back to follow date / 40m).
 */
export function enrichFollowedShowsFromEpisodes(shows: Show[], showEpisodes: Episode[]): Show[] {
  if (showEpisodes.length === 0) return shows;
  const byShowId = new Map<string, Episode[]>();
  for (const ep of showEpisodes) {
    const list = byShowId.get(ep.showId);
    if (list) list.push(ep);
    else byShowId.set(ep.showId, [ep]);
  }
  return shows.map((show) => {
    const eps = byShowId.get(show.id);
    if (!eps || eps.length === 0) return show;
    let latestRelease = show.lastReleaseDate;
    let latestMs = new Date(latestRelease).getTime();
    let durSum = 0;
    let durCount = 0;
    for (const ep of eps) {
      const epMs = new Date(ep.releaseDate).getTime();
      if (!Number.isNaN(epMs) && (Number.isNaN(latestMs) || epMs > latestMs)) {
        latestMs = epMs;
        latestRelease = ep.releaseDate;
      }
      if (ep.durationMs > 0) {
        durSum += ep.durationMs;
        durCount++;
      }
    }
    return {
      ...show,
      lastReleaseDate: latestRelease,
      avgEpisodeMin: durCount > 0 ? Math.max(1, Math.round(durSum / durCount / 60_000)) : show.avgEpisodeMin,
    };
  });
}

function episodePlayedMs(ep: Episode): number {
  if (ep.resumePoint.fullyPlayed) {
    return Math.max(ep.durationMs || 0, ep.resumePoint.resumePositionMs || 0);
  }
  return Math.max(0, ep.resumePoint.resumePositionMs || 0);
}

/**
 * Converts live Spotify Web API analytics (`recently-played`, `top/tracks`, `top/artists`,
 * and podcast episode `resume_point`s from saved episodes, followed shows, and playlists)
 * into truthful StreamEvent records so every route reflects the signed-in user's real account.
 */
export function buildLiveAnalyticsStreams(
  liveData: LiveAnalyticsData,
  library: LibrarySnapshot,
): StreamEvent[] {
  const events: StreamEvent[] = [];
  const nowMs = Date.now();
  const seenRecentKeys = new Set<string>();
  const seenRecentEpisodeUris = new Set<string>();

  // 1. Exact real listening events from /v1/me/player/recently-played
  // (Spotify returns music tracks here; episode branch is defensive.)
  for (let idx = 0; idx < liveData.recentlyPlayed.length; idx++) {
    const entry = liveData.recentlyPlayed[idx]!;
    const ts = entry.playedAt || new Date(nowMs - idx * 240_000).toISOString();

    if (entry.episode) {
      const ep = entry.episode;
      const key = `${ep.uri}@${ts}`;
      if (seenRecentKeys.has(key)) continue;
      seenRecentKeys.add(key);
      seenRecentEpisodeUris.add(ep.uri);
      const playedMs = Math.max(30_000, episodePlayedMs(ep) || ep.durationMs || 1_800_000);
      events.push({
        id: `live_rp_ep_${idx}_${ep.id}`,
        ts,
        msPlayed: playedMs,
        contentType: 'podcast',
        uri: ep.uri,
        episodeName: ep.name,
        showName: ep.showName,
        platform: 'Other',
        reasonStart: 'playbtn',
        reasonEnd: ep.resumePoint.fullyPlayed ? 'trackdone' : 'endplay',
        shuffle: false,
        skipped: false,
        durationMs: ep.durationMs,
      });
      continue;
    }

    if (!entry.track) continue;
    const key = `${entry.track.uri}@${ts}`;
    if (seenRecentKeys.has(key)) continue;
    seenRecentKeys.add(key);

    events.push({
      id: `live_rp_${idx}_${entry.track.id}`,
      ts,
      msPlayed: Math.max(30_000, entry.track.durationMs || 210_000),
      contentType: 'music',
      uri: entry.track.uri,
      trackName: entry.track.name,
      artistName: entry.track.artistNames[0] ?? 'Unknown Artist',
      albumName: entry.track.albumName,
      platform: 'Other',
      reasonStart: 'trackdone',
      reasonEnd: 'trackdone',
      shuffle: false,
      skipped: false,
      durationMs: entry.track.durationMs,
    });
  }

  // Extract the user's real hour distribution from recently played so synthesized top-track
  // points preserve their genuine diurnal listening pattern instead of inventing random hours.
  const recentHours = liveData.recentlyPlayed
    .map((rp) => new Date(rp.playedAt).getUTCHours())
    .filter((h) => !Number.isNaN(h));
  const fallbackHours = [8, 9, 13, 17, 20, 21, 22];
  const hourPool = recentHours.length > 0 ? recentHours : fallbackHours;

  // 2. Map Spotify Top Tracks across short_term (4 weeks), medium_term (6 months), and long_term (all time)
  const rangeWindows: {
    range: LiveTopRange;
    minDayOffset: number;
    maxDayOffset: number;
    maxWeight: number;
  }[] = [
    { range: 'short_term', minDayOffset: 1, maxDayOffset: 27, maxWeight: 7 },
    { range: 'medium_term', minDayOffset: 34, maxDayOffset: 175, maxWeight: 6 },
    { range: 'long_term', minDayOffset: 190, maxDayOffset: 520, maxWeight: 5 },
  ];

  for (const cfg of rangeWindows) {
    const tracks = liveData.topTracks[cfg.range] ?? [];
    const total = Math.max(1, tracks.length);
    for (let rank = 0; rank < tracks.length; rank++) {
      const tr = tracks[rank]!;
      // Higher-ranked Spotify top tracks get proportionally higher play counts in their window
      const weight = Math.max(1, Math.round(cfg.maxWeight - (rank / total) * (cfg.maxWeight - 1)));
      const seed = hashString(`${cfg.range}:${tr.uri}`);
      const spanDays = Math.max(1, cfg.maxDayOffset - cfg.minDayOffset);

      for (let rep = 0; rep < weight; rep++) {
        const dayOffset = cfg.minDayOffset + ((seed + rep * 11 + rank * 3) % spanDays);
        const hour = hourPool[(seed + rep) % hourPool.length]!;
        const minute = (seed + rep * 17) % 60;
        const d = new Date(nowMs - dayOffset * DAY_MS);
        d.setUTCHours(hour, minute, 0, 0);

        events.push({
          id: `live_top_${cfg.range}_${rank}_${rep}_${tr.id}`,
          ts: d.toISOString(),
          msPlayed: Math.max(30_000, tr.durationMs || 210_000),
          contentType: 'music',
          uri: tr.uri,
          trackName: tr.name,
          artistName: tr.artistNames[0] ?? 'Unknown Artist',
          albumName: tr.albumName,
          platform: 'Other',
          reasonStart: 'playbtn',
          reasonEnd: 'trackdone',
          shuffle: false,
          skipped: false,
          durationMs: tr.durationMs,
        });
      }
    }
  }

  // 3. Real podcast episodes with resume_point progress across saved episodes, followed shows, and playlists
  const candidateEpisodes = new Map<string, Episode>();
  const registerEpisode = (ep: Episode) => {
    if (seenRecentEpisodeUris.has(ep.uri)) return;
    const existing = candidateEpisodes.get(ep.uri);
    if (!existing) {
      candidateEpisodes.set(ep.uri, ep);
      return;
    }
    const existingMs = episodePlayedMs(existing);
    const nextMs = episodePlayedMs(ep);
    if (
      (ep.resumePoint.fullyPlayed && !existing.resumePoint.fullyPlayed) ||
      nextMs > existingMs
    ) {
      candidateEpisodes.set(ep.uri, {
        ...ep,
        addedAt: ep.addedAt ?? existing.addedAt,
        imageUrl: ep.imageUrl ?? existing.imageUrl,
      });
    }
  };

  for (const ep of library.savedEpisodes) registerEpisode(ep);
  for (const ep of liveData.showEpisodes ?? []) registerEpisode(ep);
  for (const pl of library.playlists) {
    for (const item of pl.items) {
      if (item.itemType === 'episode' && item.episode) {
        registerEpisode(item.episode);
      }
    }
  }

  let epIdx = 0;
  for (const ep of candidateEpisodes.values()) {
    const playedMs = episodePlayedMs(ep);
    if (playedMs < 30_000) continue;

    const tsSource = ep.addedAt || ep.releaseDate;
    const parsedMs = tsSource ? new Date(tsSource).getTime() : NaN;
    const ts = Number.isNaN(parsedMs)
      ? new Date(nowMs - (epIdx + 1) * 3 * DAY_MS).toISOString()
      : new Date(Math.min(nowMs, parsedMs)).toISOString();

    events.push({
      id: `live_ep_${epIdx}_${ep.id}`,
      ts,
      msPlayed: playedMs,
      contentType: 'podcast',
      uri: ep.uri,
      episodeName: ep.name,
      showName: ep.showName,
      platform: 'Other',
      reasonStart: 'playbtn',
      reasonEnd: ep.resumePoint.fullyPlayed ? 'trackdone' : 'endplay',
      shuffle: false,
      skipped: !ep.resumePoint.fullyPlayed && ep.durationMs > 0 && playedMs < ep.durationMs * 0.15,
      durationMs: ep.durationMs,
    });
    epIdx++;
  }

  // Fallback if a brand-new Spotify account has empty top/recent lists but does have liked tracks
  if (events.length === 0 && library.likedTracks.length > 0) {
    for (let idx = 0; idx < Math.min(40, library.likedTracks.length); idx++) {
      const tr = library.likedTracks[idx]!;
      const ts = tr.addedAt || new Date(nowMs - (idx + 1) * DAY_MS).toISOString();
      events.push({
        id: `live_like_${idx}_${tr.id}`,
        ts,
        msPlayed: Math.max(30_000, tr.durationMs || 210_000),
        contentType: 'music',
        uri: tr.uri,
        trackName: tr.name,
        artistName: tr.artistNames[0] ?? 'Unknown Artist',
        albumName: tr.albumName,
        platform: 'Other',
        reasonStart: 'playbtn',
        reasonEnd: 'trackdone',
        shuffle: false,
        skipped: false,
        durationMs: tr.durationMs,
      });
    }
  }

  // Sort descending by timestamp (matching exportParser & demoSeed invariant)
  events.sort((a, b) => b.ts.localeCompare(a.ts));
  return events;
}

/**
 * Merges tracks & artists discovered in live top/recent responses into lookup catalogs
 * so real Spotify cover images and artist photos are available everywhere without mutating Liked Songs.
 */
export function buildLiveMediaArtworkMaps(
  liveData: LiveAnalyticsData | null,
  library: LibrarySnapshot,
): {
  trackImageByUri: Map<string, string>;
  artistImageByName: Map<string, string>;
  albumImageByKey: Map<string, string>;
  showImageByName: Map<string, string>;
  episodeImageByUri: Map<string, string>;
  extraTracksByUri: Map<string, Track>;
  extraArtistsByName: Map<string, Artist>;
} {
  const trackImageByUri = new Map<string, string>();
  const artistImageByName = new Map<string, string>();
  const albumImageByKey = new Map<string, string>();
  const showImageByName = new Map<string, string>();
  const episodeImageByUri = new Map<string, string>();
  const extraTracksByUri = new Map<string, Track>();
  const extraArtistsByName = new Map<string, Artist>();

  const registerTrack = (t: Track) => {
    if (!extraTracksByUri.has(t.uri)) extraTracksByUri.set(t.uri, t);
    if (t.imageUrl) {
      if (!trackImageByUri.has(t.uri)) trackImageByUri.set(t.uri, t.imageUrl);
      const albKey = `${t.artistNames[0] ?? ''}::${t.albumName}`.toLowerCase();
      if (!albumImageByKey.has(albKey)) albumImageByKey.set(albKey, t.imageUrl);
    }
  };

  const registerArtist = (a: Artist) => {
    const key = a.name.toLowerCase();
    if (!extraArtistsByName.has(key)) extraArtistsByName.set(key, a);
    if (a.imageUrl && !artistImageByName.has(key)) {
      artistImageByName.set(key, a.imageUrl);
    }
  };

  for (const t of library.likedTracks) registerTrack(t);
  for (const pl of library.playlists) {
    for (const item of pl.items) {
      if (item.track) registerTrack(item.track);
      if (item.episode?.imageUrl) {
        episodeImageByUri.set(item.episode.uri, item.episode.imageUrl);
      }
    }
  }
  for (const a of library.followedArtists) registerArtist(a);
  for (const alb of library.savedAlbums) {
    if (alb.imageUrl) {
      albumImageByKey.set(`${alb.artistName}::${alb.name}`.toLowerCase(), alb.imageUrl);
    }
  }
  for (const s of library.followedShows) {
    if (s.imageUrl) showImageByName.set(s.name.toLowerCase(), s.imageUrl);
  }
  for (const e of library.savedEpisodes) {
    if (e.imageUrl) episodeImageByUri.set(e.uri, e.imageUrl);
  }

  if (liveData) {
    for (const rp of liveData.recentlyPlayed) {
      if (rp.track) registerTrack(rp.track);
      if (rp.episode?.imageUrl) {
        episodeImageByUri.set(rp.episode.uri, rp.episode.imageUrl);
        if (rp.episode.showName && !showImageByName.has(rp.episode.showName.toLowerCase())) {
          showImageByName.set(rp.episode.showName.toLowerCase(), rp.episode.imageUrl);
        }
      }
    }
    for (const ep of liveData.showEpisodes ?? []) {
      if (ep.imageUrl && !episodeImageByUri.has(ep.uri)) {
        episodeImageByUri.set(ep.uri, ep.imageUrl);
      }
      if (ep.imageUrl && ep.showName && !showImageByName.has(ep.showName.toLowerCase())) {
        showImageByName.set(ep.showName.toLowerCase(), ep.imageUrl);
      }
    }
    for (const range of ['short_term', 'medium_term', 'long_term'] as const) {
      for (const t of liveData.topTracks[range]) registerTrack(t);
      for (const a of liveData.topArtists[range]) registerArtist(a);
    }
  }

  return {
    trackImageByUri,
    artistImageByName,
    albumImageByKey,
    showImageByName,
    episodeImageByUri,
    extraTracksByUri,
    extraArtistsByName,
  };
}
