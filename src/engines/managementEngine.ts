import type {
  Album,
  Artist,
  Episode,
  LibrarySnapshot,
  LiveRecentPlay,
  Playlist,
  PlaylistItem,
  Show,
  SmartRuleSet,
  StreamEvent,
  Track,
} from '../types/domain';
import { escapeCsvCell } from '../utils/format';
import { deriveTrackSonic } from '../utils/musicTaxonomy';

// ---------------------------------------------------------------------------
// 1. Stale / Old Track Pruner
// ---------------------------------------------------------------------------
export interface StaleTrackCandidate {
  track: Track;
  lastPlayedTs: string | null;
  daysSinceAdded: number;
  playsTotal: number;
}

export function musicCoverage(streams: StreamEvent[]) {
  let earliest = Infinity;
  let latest = -Infinity;
  for (const event of streams) {
    if (event.contentType !== 'music' || !event.uri || event.msPlayed <= 0) continue;
    const time = Date.parse(event.ts);
    if (!Number.isFinite(time)) continue;
    earliest = Math.min(earliest, time);
    latest = Math.max(latest, time);
  }
  return { latest, months: Math.max(0, (latest - earliest) / (30.4 * 86_400_000)) };
}

const songKey = (artist?: string, title?: string) =>
  artist && title ? `${artist.trim().toLowerCase()}|${title.trim().toLowerCase()}` : undefined;

export function recentSongMatches(recent: LiveRecentPlay[]) {
  const uris = new Set<string>();
  const songs = new Set<string>();
  for (const { track } of recent) {
    if (!track) continue;
    uris.add(track.uri);
    const key = songKey(track.artistNames[0], track.name);
    if (key) songs.add(key);
  }
  return (uri: string, track?: Track) => {
    const key = songKey(track?.artistNames[0], track?.name);
    return uris.has(uri) || (key !== undefined && songs.has(key));
  };
}

/**
 * `streams` decides coverage. `otherPlays` (for example plays that have no Spotify ID) and `recent`
 * can protect a like but never make one look older.
 */
export function findStaleLikedTracks(
  likedTracks: Track[],
  streams: StreamEvent[],
  inactiveMonths = 12,
  addedOlderThanMonths = 6,
  recent: LiveRecentPlay[] = [],
  otherPlays: StreamEvent[] = [],
): StaleTrackCandidate[] {
  const { latest: anchorMs, months } = musicCoverage(streams);
  if (months < inactiveMonths || !Number.isFinite(anchorMs)) return [];
  const inactiveCutoff = anchorMs - inactiveMonths * 30.4 * 86_400_000;
  const addedCutoff = anchorMs - addedOlderThanMonths * 30.4 * 86_400_000;

  const lastPlayed = new Map<string, string>();
  const playCounts = new Map<string, number>();
  for (const ev of streams) {
    if (ev.contentType !== 'music' || !Number.isFinite(Date.parse(ev.ts)) || ev.msPlayed <= 0) continue;
    playCounts.set(ev.uri, (playCounts.get(ev.uri) ?? 0) + 1);
    const existing = lastPlayed.get(ev.uri);
    if (!existing || Date.parse(ev.ts) > Date.parse(existing)) lastPlayed.set(ev.uri, ev.ts);
  }

  // Spotify can log a play under another ID for the same song, so a recent play of the name counts too.
  const matchesRecent = recentSongMatches(recent);
  const recentArchiveSongs = new Set<string | undefined>();
  for (const ev of [...streams, ...otherPlays]) {
    if (ev.contentType === 'music' && ev.msPlayed > 0 && Date.parse(ev.ts) >= inactiveCutoff) {
      recentArchiveSongs.add(songKey(ev.artistName, ev.trackName));
    }
  }
  recentArchiveSongs.delete(undefined);
  return likedTracks
    .filter(track => !matchesRecent(track.uri, track) && !recentArchiveSongs.has(songKey(track.artistNames[0], track.name)))
    .map((track) => {
      const addedMs = track.addedAt ? new Date(track.addedAt).getTime() : anchorMs;
      const lp = lastPlayed.get(track.uri) ?? null;
      const lpMs = lp ? new Date(lp).getTime() : 0;
      const daysSinceAdded = Math.max(0, Math.round((anchorMs - addedMs) / 86_400_000));
      if (!Number.isFinite(addedMs) || track.isAvailable === false || track.isLocal || !track.uri || track.uri.startsWith('spotify:local:') || addedMs > addedCutoff) return null;
      if (lpMs >= inactiveCutoff) return null;
      return {
        track,
        lastPlayedTs: lp,
        daysSinceAdded,
        playsTotal: playCounts.get(track.uri) ?? 0,
      };
    })
    .filter((x): x is StaleTrackCandidate => x !== null)
    .sort((a, b) => b.daysSinceAdded - a.daysSinceAdded);
}

// ---------------------------------------------------------------------------
// 2. 3-Layer Duplicate Detector (Exact URI + ISRC + Fuzzy Normalized)
// ---------------------------------------------------------------------------
export interface DuplicateMatch {
  layer: 'exact' | 'isrc' | 'fuzzy';
  keepIndex: number;
  removeIndex: number;
  keepUri: string;
  removeUri: string;
  title: string;
  artist: string;
  reason: string;
}

export function normalizeFuzzyKey(title: string, artist: string): string {
  const cleanTitle = title
    .toLowerCase()
    .replace(/\(([^)]*(remaster|deluxe|anniversary)[^)]*)\)/gi, '')
    .replace(/-\s*(?:\d{4}\s+)?(remaster|deluxe).*$/i, '')
    // Drop only the credit: "Song feat. X - Remix" must not match "Song".
    .replace(/\s*[([](?:feat(?:uring)?|ft)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+(?:feat(?:uring)?|ft)\.?\s+.*?(?=\s+-\s|\s*[([]|$)/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const cleanArtist = artist
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return `${cleanArtist}::${cleanTitle}`;
}

export function detectTrackDuplicates(tracks: Track[]): DuplicateMatch[] {
  // A like is keyed by URI. Removing a repeated URI would also remove the kept copy.
  return detectPlaylistDuplicates(tracks.map((track, index) => ({
    track, uri: track.uri, uid: String(index), addedAt: track.addedAt ?? '', itemType: 'track',
  }))).filter(match => match.layer !== 'exact');
}

export function detectPlaylistDuplicates(items: PlaylistItem[]): DuplicateMatch[] {
  const seenUri = new Map<string, number>();
  const seenIsrc = new Map<string, number>();
  const seenFuzzy = new Map<string, number>();
  const matches: DuplicateMatch[] = [];

  items.forEach((item, idx) => {
    if (item.isLocal || item.track?.isLocal || !item.uri || item.uri.startsWith('spotify:local:')) return;
    const tr = item.track;
    const isrc = tr?.isrc?.trim().toUpperCase();
    const ep = item.episode;
    const title = tr?.name ?? ep?.name ?? item.uri;
    const artist = tr?.artistNames[0] ?? ep?.showName ?? 'Unknown';

    if (seenUri.has(item.uri)) {
      matches.push({
        layer: 'exact',
        keepIndex: seenUri.get(item.uri)!,
        removeIndex: idx,
        keepUri: item.uri,
        removeUri: item.uri,
        title,
        artist,
        reason: 'Same Spotify ID',
      });
      return;
    }
    // Even if a possible edition is excluded, further repeats of its URI are exact matches.
    seenUri.set(item.uri, idx);
    if (isrc && seenIsrc.has(isrc)) {
      const keepIdx = seenIsrc.get(isrc)!;
      matches.push({
        layer: 'isrc',
        keepIndex: keepIdx,
        removeIndex: idx,
        keepUri: items[keepIdx]!.uri,
        removeUri: item.uri,
        title,
        artist,
        reason: `Same recording code (${isrc})`,
      });
      return;
    }
    if (isrc) seenIsrc.set(isrc, idx);
    if (tr && tr.name && artist !== 'Unknown' && artist !== 'Unknown Artist') {
      const fKey = normalizeFuzzyKey(tr.name, artist);
      if (!fKey.startsWith('::') && !fKey.endsWith('::') && seenFuzzy.has(fKey)) {
        const keepIdx = seenFuzzy.get(fKey)!;
        matches.push({
          layer: 'fuzzy',
          keepIndex: keepIdx,
          removeIndex: idx,
          keepUri: items[keepIdx]!.uri,
          removeUri: item.uri,
          title,
          artist,
          reason: `Similar title and artist to "${items[keepIdx]!.track?.name ?? ''}"`,
        });
        return;
      }
      seenFuzzy.set(fKey, idx);
    }

  });

  return matches;
}

// ---------------------------------------------------------------------------
// 3. "Perfect Fit" Music & Podcast Recommenders (0–100% Fit Score + Why Chips)
// ---------------------------------------------------------------------------
export interface FitRecommendation<T> {
  item: T;
  fitScore: number; // 0-100
  reasons: string[];
}

// History-only archives contain tracks but no liked-song list. Use that
// catalog for building local playlists, never for removals.
export function playlistSource(library: LibrarySnapshot): Track[] {
  return library.likedTracks.length ? library.likedTracks : library.catalogTracks ?? library.likedTracks;
}

export function recommendPerfectFitMusic(
  targetPlaylist: Playlist,
  library: LibrarySnapshot,
  streams: StreamEvent[],
): FitRecommendation<Track>[] {
  const existingUris = new Set(targetPlaylist.items.map((i) => i.uri));
  const seedTracks = targetPlaylist.items.map((i) => i.track).filter((t): t is Track => Boolean(t));
  if (seedTracks.length === 0) return [];

  const genreWeights = new Map<string, number>();
  const artistSet = new Set<string>();
  const years: number[] = [];
  let sonicSum = [0, 0, 0, 0, 0];

  for (const t of seedTracks) {
    for (const g of t.genres) genreWeights.set(g, (genreWeights.get(g) ?? 0) + 1);
    for (const a of t.artistNames) artistSet.add(a);
    if (t.releaseYear) years.push(t.releaseYear);
    const s = deriveTrackSonic({ genres: t.genres, releaseYear: t.releaseYear, durationMs: t.durationMs });
    sonicSum = sonicSum.map((v, idx) => v + s[idx]!);
  }
  const avgYear = years.reduce((sum, year) => sum + year, 0) / years.length; // NaN when no year is known
  const avgSonic = sonicSum.map((v) => v / seedTracks.length);

  // Personal completion affinity per track
  const trackCompletion = new Map<string, { plays: number; completed: number }>();
  for (const ev of streams) {
    if (ev.contentType !== 'music' || ev.id.startsWith('live_rp_')) continue;
    const cur = trackCompletion.get(ev.uri) ?? { plays: 0, completed: 0 };
    cur.plays += 1;
    if (!ev.skipped) cur.completed += 1;
    trackCompletion.set(ev.uri, cur);
  }

  return playlistSource(library)
    .filter((t) => !existingUris.has(t.uri) && t.isAvailable && !t.isLocal)
    .map((track) => {
      const reasons: string[] = [];
      let score = 25;

      const sharedGenres = track.genres.filter((g) => genreWeights.has(g));
      if (sharedGenres.length > 0) {
        score += Math.min(34, sharedGenres.length * 18);
        reasons.push(`Shared genre: ${sharedGenres[0]}`);
      }

      if (track.artistNames.some((a) => artistSet.has(a))) {
        score += 14;
        reasons.push(`Artist already on tape`);
      }

      const yearDiff = Math.abs(track.releaseYear - avgYear);
      if (track.releaseYear && yearDiff <= 6) {
        score += 12;
        reasons.push(`${track.releaseYear} era match`);
      }

      const vec = deriveTrackSonic({ genres: track.genres, releaseYear: track.releaseYear, durationMs: track.durationMs });
      const dist = vec.reduce((acc, v, i) => acc + Math.abs(v - avgSonic[i]!), 0) / 5;
      const sonicSim = Math.max(0, 100 - dist);
      score += Math.round(sonicSim * 0.16);
      if (sonicSim >= 82) reasons.push(`Sonic profile ${Math.round(sonicSim)}% aligned`);

      const comp = trackCompletion.get(track.uri);
      if (comp && comp.plays >= 3 && comp.completed / comp.plays >= 0.85) {
        score += 8;
        reasons.push(`${Math.round((comp.completed / comp.plays) * 100)}% not skipped`);
      }

      return {
        item: track,
        fitScore: Math.max(32, Math.min(99, Math.round(score))),
        reasons: reasons.slice(0, 3),
      };
    })
    .filter((r) => r.reasons.length > 0)
    .sort((a, b) => b.fitScore - a.fitScore)
    .slice(0, 12);
}

export function recommendPerfectFitPodcasts(
  library: LibrarySnapshot,
  streams: StreamEvent[],
): FitRecommendation<Episode>[] {
  const showAffinity = new Map<string, { streams: number; completed: number; avgMin: number }>();
  for (const ev of streams) {
    if (!ev.ts || ev.contentType !== 'podcast' || !ev.showName) continue;
    const cur = showAffinity.get(ev.showName) ?? { streams: 0, completed: 0, avgMin: 0 };
    cur.streams += 1;
    if (!ev.skipped) cur.completed += 1;
    cur.avgMin = (cur.avgMin * (cur.streams - 1) + (ev.durationMs ?? ev.msPlayed) / 60_000) / cur.streams;
    showAffinity.set(ev.showName, cur);
  }

  return library.savedEpisodes
    .filter((ep) => !ep.resumePoint.fullyPlayed)
    .map((ep) => {
      const reasons: string[] = [];
      let score = 40;
      const aff = showAffinity.get(ep.showName);
      if (aff && aff.streams >= 5) {
        const compRate = aff.completed / aff.streams;
        score += Math.round(compRate * 28);
        reasons.push(`${Math.round(compRate * 100)}% completion on ${ep.showName}`);
      }
      const progressKnown = ep.hasResumePoint !== false && ep.durationMs > 0;
      const remMin = Math.round((ep.durationMs - ep.resumePoint.resumePositionMs) / 60_000);
      if (progressKnown && remMin >= 18 && remMin <= 55) {
        score += 18;
        reasons.push(`${remMin}m commute sweet spot`);
      }
      if (progressKnown && ep.resumePoint.resumePositionMs > ep.durationMs * 0.25) {
        score += 12;
        reasons.push(`Already ${Math.round((ep.resumePoint.resumePositionMs / ep.durationMs) * 100)}% in`);
      }
      const ageDays = Math.round((Date.now() - new Date(ep.releaseDate).getTime()) / 86_400_000);
      if (ageDays <= 14) {
        score += 10;
        reasons.push('Fresh release');
      }
      return {
        item: ep,
        fitScore: Math.max(35, Math.min(99, score)),
        reasons: reasons.slice(0, 3),
      };
    })
    .sort((a, b) => b.fitScore - a.fitScore)
    .slice(0, 8);
}

// ---------------------------------------------------------------------------
// 4. True Fisher-Yates Shuffle with Artist Spread
// ---------------------------------------------------------------------------
export function trueShuffleWithArtistSpread(
  items: PlaylistItem[],
  rng: () => number = Math.random,
): PlaylistItem[] {
  const pool = [...items];
  // Fisher-Yates unbiased shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }

  // Greedy spread pass so the same artist/show doesn't appear back-to-back whenever avoidable
  const result: PlaylistItem[] = [];
  const remaining = [...pool];
  const getKey = (item: PlaylistItem) =>
    item.track?.artistNames[0] ?? item.episode?.showName ?? item.uri;

  while (remaining.length > 0) {
    const lastKey = result.length > 0 ? getKey(result[result.length - 1]!) : null;
    const pickIdx = remaining.findIndex((candidate) => getKey(candidate) !== lastKey);
    const chosenIdx = pickIdx >= 0 ? pickIdx : 0;
    result.push(remaining.splice(chosenIdx, 1)[0]!);
  }
  return result;
}

// ---------------------------------------------------------------------------
// 5. Smart Rule Builder Evaluator
// ---------------------------------------------------------------------------
export function evaluateSmartRules(
  tracks: Track[],
  streams: StreamEvent[],
  rules: SmartRuleSet,
): Track[] {
  const playMap = new Map<string, { plays: number; skips: number }>();
  for (const ev of streams) {
    if (ev.contentType !== 'music') continue;
    const cur = playMap.get(ev.uri) ?? { plays: 0, skips: 0 };
    cur.plays += 1;
    if (ev.skipped) cur.skips += 1;
    playMap.set(ev.uri, cur);
  }

  const testCond = (track: Track, cond: SmartRuleSet['conditions'][number]): boolean => {
    const stats = playMap.get(track.uri) ?? { plays: 0, skips: 0 };
    const skipRatePct = stats.plays > 0 ? 100 * stats.skips / stats.plays : 0;
    const val = cond.value.trim();

    const textMatch = (haystack: string): boolean => {
      if (cond.operator === 'regex') {
        try {
          return new RegExp(val, 'i').test(haystack);
        } catch {
          return false;
        }
      }
      if (cond.operator === 'equals') return haystack.toLowerCase() === val.toLowerCase();
      return haystack.toLowerCase().includes(val.toLowerCase());
    };

    switch (cond.field) {
      case 'artist':
        return track.artistNames.some(textMatch);
      case 'title':
        return textMatch(track.name);
      case 'genre':
        return track.genres.some(textMatch);
      case 'releaseYear': {
        if (!track.releaseYear) return false;
        const n = Number(val);
        if (!val || !Number.isFinite(n)) return false;
        if (cond.operator === 'gt') return track.releaseYear > n;
        if (cond.operator === 'lt') return track.releaseYear < n;
        return track.releaseYear === n;
      }
      case 'durationSec': {
        if (!track.durationMs) return false;
        const sec = track.durationMs / 1000;
        const n = Number(val);
        if (!val || !Number.isFinite(n)) return false;
        if (cond.operator === 'gt') return sec > n;
        if (cond.operator === 'lt') return sec < n;
        return Math.round(sec) === n;
      }
      case 'plays': {
        const n = Number(val);
        if (!val || !Number.isFinite(n)) return false;
        if (cond.operator === 'gt') return stats.plays > n;
        if (cond.operator === 'lt') return stats.plays < n;
        return stats.plays === n;
      }
      case 'skipRate': {
        if (!stats.plays) return false;
        const n = Number(val);
        if (!val || !Number.isFinite(n)) return false;
        if (cond.operator === 'gt') return skipRatePct > n;
        if (cond.operator === 'lt') return skipRatePct < n;
        return skipRatePct === n;
      }
      case 'available':
        return val.toLowerCase() === 'true' ? track.isAvailable : !track.isAvailable;
      case 'contentType':
        return val.toLowerCase() === 'music';
      default:
        return true;
    }
  };

  const matched = tracks.filter((tr) => {
    if (rules.conditions.length === 0) return true;
    return rules.combinator === 'AND'
      ? rules.conditions.every((c) => testCond(tr, c))
      : rules.conditions.some((c) => testCond(tr, c));
  });

  return rules.limit ? matched.slice(0, rules.limit) : matched;
}

// ---------------------------------------------------------------------------
// 6. Playlist Merge, Split, Diff & Orphan/Unavailable/Hygiene Audits
// ---------------------------------------------------------------------------
export function diffPlaylists(a: Playlist, b: Playlist): {
  onlyInA: PlaylistItem[];
  onlyInB: PlaylistItem[];
  shared: PlaylistItem[];
} {
  const setA = new Set(a.items.map((i) => i.uri));
  const setB = new Set(b.items.map((i) => i.uri));
  return {
    onlyInA: a.items.filter((i) => !setB.has(i.uri)),
    onlyInB: b.items.filter((i) => !setA.has(i.uri)),
    shared: a.items.filter((i) => setB.has(i.uri)),
  };
}

export function splitPlaylistBuckets(
  playlist: Playlist,
  mode: 'genre' | 'decade' | 'contentType',
): Record<string, PlaylistItem[]> {
  const buckets: Record<string, PlaylistItem[]> = {};
  for (const item of playlist.items) {
    let key = 'Other';
    if (mode === 'contentType') {
      key = item.itemType === 'episode' ? 'Podcast Episodes' : 'Music Tracks';
    } else if (mode === 'decade') {
      key = item.track && !item.track.releaseYear ? 'Unknown decade' : item.track ? `${Math.floor(item.track.releaseYear / 10) * 10}s` : 'Podcasts';
    } else {
      key = item.track?.genres[0]
        ? item.track.genres[0].replace(/\b\w/g, (c) => c.toUpperCase())
        : item.itemType === 'episode'
          ? 'Podcasts'
          : 'Unclassified';
    }
    (buckets[key] ??= []).push(item);
  }
  return buckets;
}

export function findOrphanedLikes(likedTracks: Track[], playlists: Playlist[]): Track[] {
  const inAnyPlaylist = new Set<string>();
  for (const pl of playlists) {
    for (const item of pl.items) inAnyPlaylist.add(item.uri);
  }
  return likedTracks.filter((t) => !inAnyPlaylist.has(t.uri));
}

export function findUnavailableItems(library: LibrarySnapshot): {
  likedUnavailable: Track[];
  playlistUnavailable: { playlistId: string; playlistName: string; item: PlaylistItem }[];
} {
  const likedUnavailable = library.likedTracks.filter((t) => !t.isAvailable);
  const playlistUnavailable: { playlistId: string; playlistName: string; item: PlaylistItem }[] = [];
  for (const pl of library.playlists) {
    if (pl.readOnly) continue;
    for (const item of pl.items) {
      if (item.track && !item.track.isAvailable) {
        playlistUnavailable.push({ playlistId: pl.id, playlistName: pl.name, item });
      }
    }
  }
  return { likedUnavailable, playlistUnavailable };
}

/**
 * Lists follows and saves with no play. `artistsChecked` and `albumsChecked` are false when the history
 * covers less than a year, because a short history makes nearly everything look unplayed.
 * Pass `now` for a live library: its history must also be recent.
 */
export function auditArtistsAndAlbums(
  library: LibrarySnapshot,
  streams: StreamEvent[],
  now?: number,
): {
  unplayedArtists: Artist[];
  unplayedAlbums: Album[];
  artistsChecked: boolean;
  albumsChecked: boolean;
} {
  const covers = (events: StreamEvent[]) => {
    const { months, latest } = musicCoverage(events);
    return months >= 12 && (now === undefined || now - latest <= 30 * 86_400_000);
  };
  const plays = streams.filter(ev => ev.contentType === 'music' && ev.msPlayed > 0);
  // Account Data history has no album names.
  const albumPlays = plays.filter(ev => ev.albumName);
  const artistsChecked = covers(plays);
  const albumsChecked = covers(albumPlays);
  const playedArtists = new Set(plays.map(ev => ev.artistName?.toLowerCase()));
  const playedAlbums = new Set(albumPlays.map(ev => ev.albumName!.toLowerCase()));
  return {
    artistsChecked,
    albumsChecked,
    unplayedArtists: artistsChecked ? library.followedArtists.filter(a => !playedArtists.has(a.name.toLowerCase())) : [],
    unplayedAlbums: albumsChecked ? library.savedAlbums.filter(a => !playedAlbums.has(a.name.toLowerCase())) : [],
  };
}

// ---------------------------------------------------------------------------
// 7. Musical Journey ("Sonic Bridge" / Boil the Frog) Builder
// ---------------------------------------------------------------------------
export function buildSonicBridge(
  startTrack: Track,
  endTrack: Track,
  catalog: Track[],
  steps = 8,
): { track: Track; stepNote: string }[] {
  const startVec = deriveTrackSonic({
    genres: startTrack.genres,
    releaseYear: startTrack.releaseYear,
    durationMs: startTrack.durationMs,
  });
  const endVec = deriveTrackSonic({
    genres: endTrack.genres,
    releaseYear: endTrack.releaseYear,
    durationMs: endTrack.durationMs,
  });

  const used = new Set<string>([startTrack.uri, endTrack.uri]);
  const pool = catalog.filter((t) => !used.has(t.uri) && t.isAvailable && !t.isLocal);
  const path: { track: Track; stepNote: string }[] = [
    { track: startTrack, stepNote: `Start · ${startTrack.genres[0] ?? 'origin'}` },
  ];

  const middleSteps = Math.max(1, steps - 2);
  for (let i = 1; i <= middleSteps; i++) {
    const t = i / (middleSteps + 1);
    const targetVec = startVec.map((sv, idx) => sv * (1 - t) + endVec[idx]! * t);
    const targetYear = startTrack.releaseYear * (1 - t) + endTrack.releaseYear * t;

    let bestIdx = -1;
    let bestScore = Infinity;
    pool.forEach((cand, idx) => {
      if (used.has(cand.uri)) return;
      const cv = deriveTrackSonic({ genres: cand.genres, releaseYear: cand.releaseYear, durationMs: cand.durationMs });
      const sonicDist = cv.reduce((acc, v, k) => acc + Math.abs(v - targetVec[k]!), 0) / 5;
      const yearDist = cand.releaseYear && startTrack.releaseYear && endTrack.releaseYear ? Math.abs(cand.releaseYear - targetYear) * 0.4 : 0;
      const totalDist = sonicDist + yearDist;
      if (totalDist < bestScore) {
        bestScore = totalDist;
        bestIdx = idx;
      }
    });

    if (bestIdx >= 0) {
      const picked = pool[bestIdx]!;
      used.add(picked.uri);
      path.push({
        track: picked,
        stepNote: `Bridge ${i}/${middleSteps} · ${picked.genres[0] ?? 'transition'} (${picked.releaseYear || 'year unknown'})`,
      });
    }
  }

  path.push({ track: endTrack, stepNote: `Destination · ${endTrack.genres[0] ?? 'target'}` });
  return path;
}

// ---------------------------------------------------------------------------
// 8. Podcast Management Algorithms (Sweeper, Backlog Pivot, Dormancy, Commute Packer)
// ---------------------------------------------------------------------------
export interface CategorizedEpisodes {
  finished: Episode[];
  abandoned: Episode[]; // <10% or >90% started
  staleOver6Mo: Episode[];
  inProgress: Episode[];
  unplayed: Episode[];
  unknown: Episode[];
}

export function categorizeSavedEpisodes(
  episodes: Episode[],
  anchorIso = new Date().toISOString(),
): CategorizedEpisodes {
  const anchorMs = new Date(anchorIso).getTime();
  const sixMonthsMs = 183 * 86_400_000;

  const finished: Episode[] = [];
  const abandoned: Episode[] = [];
  const staleOver6Mo: Episode[] = [];
  const inProgress: Episode[] = [];
  const unplayed: Episode[] = [];
  const unknown: Episode[] = [];

  for (const ep of episodes) {
    const ratio = ep.durationMs > 0 ? ep.resumePoint.resumePositionMs / ep.durationMs : 0;
    if (ep.hasResumePoint === false) {
      unknown.push(ep);
      continue;
    }
    const ageMs = anchorMs - new Date(ep.releaseDate).getTime();
    if (ageMs > sixMonthsMs && !ep.resumePoint.fullyPlayed) staleOver6Mo.push(ep);

    if (ep.resumePoint.fullyPlayed) {
      finished.push(ep);
    } else if (ratio > 0 && (ratio < 0.1 || ratio > 0.9)) {
      abandoned.push(ep);
    } else if (ratio >= 0.1 && ratio <= 0.9) {
      inProgress.push(ep);
    } else {
      unplayed.push(ep);
    }
  }

  return { finished, abandoned, staleOver6Mo, inProgress, unplayed, unknown };
}

export function groupBacklogByShow(episodes: Episode[], shows: Show[]): {
  showId: string;
  showName: string;
  publisher: string;
  episodes: Episode[];
  remainingMinutes: number;
  /** Some episodes have no known length or progress, so `remainingMinutes` is not the real figure. */
  estimated: boolean;
}[] {
  const showLookup = new Map(shows.map((s) => [s.id, s]));
  const groups = new Map<string, Episode[]>();
  for (const ep of episodes) {
    if (ep.resumePoint.fullyPlayed) continue;
    groups.set(ep.showId, [...(groups.get(ep.showId) ?? []), ep]);
  }
  return Array.from(groups.entries())
    .map(([showId, eps]) => {
      const show = showLookup.get(showId);
      const remMs = eps.reduce((acc, e) => acc + Math.max(0, e.durationMs - e.resumePoint.resumePositionMs), 0);
      return {
        showId,
        showName: show?.name ?? eps[0]?.showName ?? 'Podcast',
        publisher: show?.publisher ?? eps[0]?.publisher ?? '',
        episodes: eps,
        remainingMinutes: Math.round(remMs / 60_000),
        estimated: eps.some(e => e.hasResumePoint === false || !e.durationMs),
      };
    })
    .sort((a, b) => b.remainingMinutes - a.remainingMinutes);
}

export function auditDormantShows(
  shows: Show[],
  streams: StreamEvent[],
  inactiveDays = 180,
  anchorIso = new Date().toISOString(),
): { show: Show; daysSinceRelease: number | null; daysSinceListen: number | null; isDormant: boolean }[] {
  const anchorMs = new Date(anchorIso).getTime();
  const lastListenByShow = new Map<string, number>();
  for (const ev of streams) {
    if (!ev.ts || ev.contentType !== 'podcast' || !ev.showName) continue;
    const ms = new Date(ev.ts).getTime();
    const key = ev.showName.toLowerCase();
    if (!lastListenByShow.has(key) || ms > lastListenByShow.get(key)!) {
      lastListenByShow.set(key, ms);
    }
  }

  return shows
    .map((show) => {
      const daysSinceRelease = !Number.isFinite(Date.parse(show.lastReleaseDate)) ? null : Math.max(
        0,
        Math.round((anchorMs - new Date(show.lastReleaseDate).getTime()) / 86_400_000),
      );
      const lastMs = lastListenByShow.get(show.name.toLowerCase());
      const daysSinceListen = lastMs ? Math.max(0, Math.round((anchorMs - lastMs) / 86_400_000)) : null;
      const isDormant =
        daysSinceRelease !== null && daysSinceRelease >= inactiveDays && (daysSinceListen === null || daysSinceListen >= inactiveDays);
      return { show, daysSinceRelease, daysSinceListen, isDormant };
    })
    .sort((a, b) => (b.daysSinceRelease ?? -1) - (a.daysSinceRelease ?? -1));
}

export interface CommuteItem {
  uri: string;
  title: string;
  subtitle: string;
  type: 'track' | 'episode';
  remainingMs: number;
}

/**
 * Commute Duration Packer: packs unplayed/in-progress podcast episodes and/or music tracks
 * using exact remaining time (`durationMs - resumePositionMs`) to hit the user's commute length.
 */
export function packCommuteQueue(params: {
  targetMinutes: number;
  mode: 'podcast' | 'music' | 'mixed';
  episodes: Episode[];
  tracks: Track[];
}): { items: CommuteItem[]; totalMinutes: number; deltaMinutes: number } {
  const targetMs = Math.max(5, params.targetMinutes) * 60_000;
  const toleranceMs = 3 * 60_000;
  const chosen: CommuteItem[] = [];
  let accMs = 0;

  const epPool = params.episodes
    .filter((e) => !e.resumePoint.fullyPlayed)
    .map((e) => ({
      uri: e.uri,
      title: e.name,
      subtitle: e.showName,
      type: 'episode' as const,
      remainingMs: Math.max(0, e.durationMs - e.resumePoint.resumePositionMs),
    }))
    .filter(e => e.remainingMs > 0);

  const trackPool = params.tracks
    .filter((t) => t.isAvailable && !t.isLocal && t.durationMs > 0)
    .map((t) => ({
      uri: t.uri,
      title: t.name,
      subtitle: t.artistNames.join(', '),
      type: 'track' as const,
      remainingMs: t.durationMs,
    }));

  if (params.mode === 'podcast' || params.mode === 'mixed') {
    const podCap = params.mode === 'mixed' ? targetMs * 0.72 : targetMs + toleranceMs;
    // Prefer fitting episodes descending so we pack cleanly without excessive tiny scraps
    const descEps = [...epPool].sort((a, b) => b.remainingMs - a.remainingMs);
    for (const ep of descEps) {
      if (accMs + ep.remainingMs <= podCap) {
        chosen.push(ep);
        accMs += ep.remainingMs;
      }
      if (accMs >= targetMs - 120_000) break;
    }
  }

  if (params.mode === 'music' || params.mode === 'mixed') {
    for (const tr of trackPool) {
      if (accMs + tr.remainingMs <= targetMs + 90_000) {
        chosen.push(tr);
        accMs += tr.remainingMs;
      }
      if (accMs >= targetMs - 60_000) break;
    }
  }

  const totalMinutes = Math.round((accMs / 60_000) * 10) / 10;
  return {
    items: chosen,
    totalMinutes,
    deltaMinutes: Math.round((totalMinutes - params.targetMinutes) * 10) / 10,
  };
}

// ---------------------------------------------------------------------------
// 9. Export & Re-Import Serializers (CSV / JSON / Markdown)
// ---------------------------------------------------------------------------
export function exportPlaylistAsCsv(playlist: Playlist): string {
  const header = ['Position', 'Type', 'Title', 'Artist_or_Show', 'Album_or_Publisher', 'Duration_Sec', 'URI', 'Added_At'].join(',');
  const rows = playlist.items.map((item, idx) => {
    const title = item.track?.name ?? item.episode?.name ?? item.uri;
    const creator = item.track?.artistNames.join('; ') ?? item.episode?.showName ?? '';
    const container = item.track?.albumName ?? item.episode?.publisher ?? '';
    const dur = Math.round((item.track?.durationMs ?? item.episode?.durationMs ?? 0) / 1000);
    return [
      idx + 1,
      item.itemType,
      escapeCsvCell(title),
      escapeCsvCell(creator),
      escapeCsvCell(container),
      dur,
      escapeCsvCell(item.uri),
      escapeCsvCell(item.addedAt),
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

export function exportPlaylistAsMarkdown(playlist: Playlist): string {
  const lines = [
    `# ${playlist.name}`,
    '',
    playlist.description || '_Exported from Soundcheck Studio._',
    '',
    `| # | Type | Title | Artist / Show | URI |`,
    `|---|------|-------|---------------|-----|`,
  ];
  playlist.items.forEach((item, idx) => {
    const title = (item.track?.name ?? item.episode?.name ?? item.uri).replace(/\|/g, '\\|');
    const creator = (item.track?.artistNames.join(', ') ?? item.episode?.showName ?? '').replace(/\|/g, '\\|');
    lines.push(`| ${idx + 1} | ${item.itemType} | ${title} | ${creator} | \`${item.uri}\` |`);
  });
  return lines.join('\n');
}

export function parseReimportUris(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  // A Soundcheck JSON item repeats its URI inside the track/episode object.
  // Keep one URI per row, including intentional repeats in different rows.
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const data = JSON.parse(trimmed);
      const rows = Array.isArray(data) ? data : data.items;
      if (!Array.isArray(rows)) return [];
      return rows.map(row => typeof row === 'string' ? row : row?.uri ?? row?.track?.uri ?? row?.episode?.uri)
        .filter(uri => typeof uri === 'string' && /^spotify:(track|episode):[A-Za-z0-9_]+$/.test(uri));
    } catch {
      return [];
    }
  }
  return Array.from(trimmed.matchAll(/(?:spotify:(track|episode):|https:\/\/open\.spotify\.com\/(track|episode)\/)([A-Za-z0-9_]+)/g),
    m => `spotify:${m[1] ?? m[2]}:${m[3]}`);
}
