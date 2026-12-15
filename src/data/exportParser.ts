import { unzipSync, strFromU8 } from 'fflate';
import type {
  Episode,
  ImportSummary,
  LibrarySnapshot,
  Playlist,
  PlaylistItem,
  Show,
  StreamEvent,
  Track,
} from '../types/domain';
import { inferSkipped, stripPiiRecord } from '../utils/pii';
import { inferGenresFromMetadata } from '../utils/musicTaxonomy';

export interface ParsedExportResult {
  streams: StreamEvent[];
  library: LibrarySnapshot;
  inferences: string[];
  summary: ImportSummary;
}

export interface RawFileInput {
  name: string;
  bytes: Uint8Array;
}

function normalizePlatform(raw: unknown): StreamEvent['platform'] {
  const s = String(raw ?? '').toLowerCase();
  if (s.includes('ios') || s.includes('iphone') || s.includes('ipad')) return 'iOS';
  if (s.includes('osx') || s.includes('mac')) return 'macOS';
  if (s.includes('carplay') || s.includes('car')) return 'CarPlay';
  if (s.includes('android')) return 'Android';
  if (s.includes('windows') || s.includes('win32')) return 'Windows';
  if (s.includes('web') || s.includes('chrome') || s.includes('safari')) return 'Web';
  if (s.includes('sonos') || s.includes('speaker') || s.includes('cast') || s.includes('echo')) return 'Speaker';
  return 'Other';
}

function makeSlugId(prefix: string, text: string): string {
  const clean = text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32);
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return `${prefix}_${clean || 'item'}_${Math.abs(hash).toString(36)}`;
}

function parseJsonSafe(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Pure parser for Spotify Extended Streaming History & 1-Year Account Data exports.
 * Supports `.zip` archives (`my_spotify_data.zip`) AND loose `.json` files.
 * - Immediately strips all PII fields (`ip_addr`, `ip_addr_decrypted`, `user_agent_decrypted`, `username`, etc.)
 * - Deduplicates overlapping timestamps across multiple JSON shards
 * - Applies verified 2015-2022 skipped-track heuristic
 */
export function parseSpotifyExportBuffers(files: RawFileInput[]): ParsedExportResult {
  const jsonEntries: { name: string; text: string }[] = [];

  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      const unzipped = unzipSync(file.bytes);
      for (const [entryPath, data] of Object.entries(unzipped)) {
        if (entryPath.toLowerCase().endsWith('.json') && !entryPath.startsWith('__MACOSX/')) {
          jsonEntries.push({ name: entryPath, text: strFromU8(data) });
        }
      }
    } else if (lower.endsWith('.json')) {
      jsonEntries.push({ name: file.name, text: strFromU8(file.bytes) });
    }
  }

  const piiFieldsStripped: Record<string, number> = {};
  const sourceFiles: string[] = [];
  const dedupeMap = new Map<string, StreamEvent>();
  let totalEventsRaw = 0;

  const likedTracksMap = new Map<string, Track>();
  const showsMap = new Map<string, Show>();
  const episodesMap = new Map<string, Episode>();
  const playlists: Playlist[] = [];
  const inferences: string[] = [];

  const registerTrackFromStream = (
    uri: string,
    trackName: string,
    artistName: string,
    albumName: string,
    ts: string,
    msPlayed: number,
  ) => {
    if (likedTracksMap.has(uri)) return;
    const id = uri.includes(':') ? uri.split(':').pop()! : makeSlugId('trk', `${artistName}_${trackName}`);
    const artistId = makeSlugId('art', artistName);
    likedTracksMap.set(uri, {
      id,
      uri,
      name: trackName,
      artistIds: [artistId],
      artistNames: [artistName],
      albumId: makeSlugId('alb', `${artistName}_${albumName}`),
      albumName: albumName || 'Unknown Album',
      releaseYear: Number(ts.slice(0, 4)) || 2024,
      durationMs: Math.max(180_000, msPlayed),
      genres: inferGenresFromMetadata(artistName, albumName),
      addedAt: ts,
      isAvailable: true,
      spotifyUrl: uri.startsWith('spotify:track:')
        ? `https://open.spotify.com/track/${id}`
        : 'https://open.spotify.com/',
    });
  };

  for (const entry of jsonEntries) {
    const baseName = entry.name.split('/').pop() ?? entry.name;
    const lower = baseName.toLowerCase();
    const parsed = parseJsonSafe(entry.text);
    if (!parsed) continue;
    sourceFiles.push(baseName);

    // 1. Inferences.json
    if (lower.includes('inferences') && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = stripPiiRecord(parsed as Record<string, unknown>, piiFieldsStripped);
      if (Array.isArray(obj.inferences)) {
        for (const inf of obj.inferences) {
          if (typeof inf === 'string') inferences.push(inf);
        }
      }
      continue;
    }

    // 2. YourLibrary.json
    if (lower.includes('yourlibrary') && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = stripPiiRecord(parsed as Record<string, unknown>, piiFieldsStripped);
      if (Array.isArray(obj.tracks)) {
        for (const rawT of obj.tracks as Record<string, unknown>[]) {
          const clean = stripPiiRecord(rawT, piiFieldsStripped);
          const artist = String(clean.artist ?? 'Unknown Artist');
          const track = String(clean.track ?? 'Unknown Track');
          const album = String(clean.album ?? 'Single');
          const uri = String(clean.uri ?? `spotify:track:${makeSlugId('trk', `${artist}_${track}`)}`);
          registerTrackFromStream(uri, track, artist, album, new Date().toISOString(), 210_000);
        }
      }
      if (Array.isArray(obj.shows)) {
        for (const rawS of obj.shows as Record<string, unknown>[]) {
          const clean = stripPiiRecord(rawS, piiFieldsStripped);
          const name = String(clean.name ?? 'Podcast');
          const id = makeSlugId('show', name);
          showsMap.set(id, {
            id,
            uri: `spotify:show:${id}`,
            name,
            publisher: String(clean.publisher ?? 'Podcast'),
            category: 'Podcast',
            description: String(clean.description ?? ''),
            totalEpisodes: 40,
            lastReleaseDate: new Date().toISOString(),
            followed: true,
            avgEpisodeMin: 38,
            spotifyUrl: 'https://open.spotify.com/',
          });
        }
      }
      if (Array.isArray(obj.episodes)) {
        for (const rawE of obj.episodes as Record<string, unknown>[]) {
          const clean = stripPiiRecord(rawE, piiFieldsStripped);
          const name = String(clean.name ?? 'Episode');
          const showName = String(clean.show ?? 'Podcast');
          const id = makeSlugId('ep', `${showName}_${name}`);
          episodesMap.set(id, {
            id,
            uri: `spotify:episode:${id}`,
            name,
            showId: makeSlugId('show', showName),
            showName,
            publisher: showName,
            description: '',
            releaseDate: new Date().toISOString(),
            durationMs: 2_100_000,
            resumePoint: { fullyPlayed: false, resumePositionMs: 0 },
            saved: true,
            spotifyUrl: 'https://open.spotify.com/',
          });
        }
      }
      continue;
    }

    // 3. Playlist*.json
    if (lower.startsWith('playlist') && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = stripPiiRecord(parsed as Record<string, unknown>, piiFieldsStripped);
      const rawPlaylists = Array.isArray(obj.playlists) ? (obj.playlists as Record<string, unknown>[]) : [];
      for (const rp of rawPlaylists) {
        const cleanP = stripPiiRecord(rp, piiFieldsStripped);
        const name = String(cleanP.name ?? 'Imported Playlist');
        const id = makeSlugId('pl', `${name}_${playlists.length}`);
        const rawItems = Array.isArray(cleanP.items) ? (cleanP.items as Record<string, unknown>[]) : [];
        const items: PlaylistItem[] = [];
        rawItems.forEach((ri, idx) => {
          const tr = ri.track as Record<string, unknown> | undefined;
          const ep = ri.episode as Record<string, unknown> | undefined;
          if (tr) {
            const artist = String(tr.artistName ?? 'Unknown');
            const title = String(tr.trackName ?? 'Untitled');
            const uri = String(tr.trackUri ?? `spotify:track:${makeSlugId('trk', `${artist}_${title}`)}`);
            registerTrackFromStream(uri, title, artist, String(tr.albumName ?? 'Album'), String(ri.addedDate ?? new Date().toISOString()), 210_000);
            const trackObj = likedTracksMap.get(uri);
            items.push({
              uid: `${id}_${idx}`,
              itemType: 'track',
              uri,
              addedAt: String(ri.addedDate ?? new Date().toISOString()),
              track: trackObj,
            });
          } else if (ep) {
            const epName = String(ep.episodeName ?? 'Episode');
            const showName = String(ep.showName ?? 'Podcast');
            const uri = String(ep.episodeUri ?? `spotify:episode:${makeSlugId('ep', `${showName}_${epName}`)}`);
            items.push({
              uid: `${id}_${idx}`,
              itemType: 'episode',
              uri,
              addedAt: String(ri.addedDate ?? new Date().toISOString()),
            });
          }
        });
        playlists.push({
          id,
          uri: `spotify:playlist:${id}`,
          name,
          description: String(cleanP.description ?? 'Imported from Spotify Account Data.'),
          ownerId: 'export_owner',
          ownerName: 'You (Export)',
          collaborative: false,
          isPublic: false,
          readOnly: false,
          snapshotId: `exp_${playlists.length}`,
          items,
          spotifyUrl: 'https://open.spotify.com/',
        });
      }
      continue;
    }

    // 4. Marquee.json (segment labels treated as artist hints/inferences)
    if (lower.includes('marquee') && Array.isArray(parsed)) {
      for (const row of parsed as Record<string, unknown>[]) {
        const clean = stripPiiRecord(row, piiFieldsStripped);
        if (typeof clean.segment === 'string' && typeof clean.artistName === 'string') {
          inferences.push(`${clean.segment}: ${clean.artistName}`);
        }
      }
      continue;
    }

    // 5. Streaming History arrays (Extended Audio/Video, endsong_*, 1-Year music/podcast)
    if (Array.isArray(parsed)) {
      for (const rawRow of parsed as Record<string, unknown>[]) {
        if (!rawRow || typeof rawRow !== 'object') continue;
        totalEventsRaw++;
        const clean = stripPiiRecord(rawRow, piiFieldsStripped);

        // Extended Streaming History format (`ts`, `ms_played`, `master_metadata_*`, `episode_name`)
        if ('ts' in clean && 'ms_played' in clean) {
          const ts = String(clean.ts ?? '');
          const msPlayed = Number(clean.ms_played ?? 0);
          if (!ts || Number.isNaN(msPlayed)) continue;

          const episodeName = typeof clean.episode_name === 'string' ? clean.episode_name : undefined;
          const showName = typeof clean.episode_show_name === 'string' ? clean.episode_show_name : undefined;
          const trackName = typeof clean.master_metadata_track_name === 'string' ? clean.master_metadata_track_name : undefined;
          const artistName = typeof clean.master_metadata_album_artist_name === 'string' ? clean.master_metadata_album_artist_name : undefined;
          const albumName = typeof clean.master_metadata_album_album_name === 'string' ? clean.master_metadata_album_album_name : undefined;

          const isPodcast = Boolean(episodeName || clean.spotify_episode_uri);
          const contentType: 'music' | 'podcast' = isPodcast ? 'podcast' : 'music';
          const uri = isPodcast
            ? String(clean.spotify_episode_uri ?? `spotify:episode:${makeSlugId('ep', `${showName}_${episodeName}`)}`)
            : String(clean.spotify_track_uri ?? `spotify:track:${makeSlugId('trk', `${artistName}_${trackName}`)}`);

          if (!isPodcast && !trackName) continue;
          if (isPodcast && !episodeName) continue;

          const skipped = inferSkipped({
            skipped: typeof clean.skipped === 'boolean' ? clean.skipped : null,
            reasonEnd: typeof clean.reason_end === 'string' ? clean.reason_end : null,
            msPlayed,
            contentType,
          });

          const dedupeKey = `${ts}|${uri}|${msPlayed}`;
          if (!dedupeMap.has(dedupeKey)) {
            dedupeMap.set(dedupeKey, {
              id: `imp_${dedupeMap.size + 1}`,
              ts,
              msPlayed,
              contentType,
              uri,
              trackName: isPodcast ? undefined : trackName,
              artistName: isPodcast ? undefined : artistName ?? 'Unknown Artist',
              albumName: isPodcast ? undefined : albumName ?? 'Unknown Album',
              episodeName: isPodcast ? episodeName : undefined,
              showName: isPodcast ? showName ?? 'Podcast' : undefined,
              platform: normalizePlatform(clean.platform),
              reasonStart: String(clean.reason_start ?? 'unknown'),
              reasonEnd: String(clean.reason_end ?? 'unknown'),
              shuffle: Boolean(clean.shuffle),
              skipped,
              offline: Boolean(clean.offline),
            });
          }

          if (!isPodcast && trackName && artistName) {
            registerTrackFromStream(uri, trackName, artistName, albumName ?? 'Album', ts, msPlayed);
          } else if (isPodcast && showName && episodeName) {
            const sid = makeSlugId('show', showName);
            if (!showsMap.has(sid)) {
              showsMap.set(sid, {
                id: sid,
                uri: `spotify:show:${sid}`,
                name: showName,
                publisher: showName,
                category: 'Podcast',
                description: 'Imported from Streaming History.',
                totalEpisodes: 25,
                lastReleaseDate: ts,
                followed: true,
                avgEpisodeMin: Math.max(10, Math.round(msPlayed / 60_000)),
                spotifyUrl: 'https://open.spotify.com/',
              });
            }
            const eid = makeSlugId('ep', `${showName}_${episodeName}`);
            if (!episodesMap.has(eid)) {
              episodesMap.set(eid, {
                id: eid,
                uri,
                name: episodeName,
                showId: sid,
                showName,
                publisher: showName,
                description: '',
                releaseDate: ts,
                durationMs: Math.max(msPlayed, 1_800_000),
                resumePoint: { fullyPlayed: !skipped, resumePositionMs: msPlayed },
                saved: true,
                spotifyUrl: 'https://open.spotify.com/',
              });
            }
          }
          continue;
        }

        // 1-Year Account Data format (`endTime`, `msPlayed`, `artistName`/`trackName` or `podcastName`/`episodeName`)
        if ('endTime' in clean && 'msPlayed' in clean) {
          const rawTime = String(clean.endTime ?? '');
          const iso = rawTime.includes('T') ? rawTime : `${rawTime.replace(' ', 'T')}:00Z`;
          const msPlayed = Number(clean.msPlayed ?? 0);
          const isPodcast = 'podcastName' in clean || 'episodeName' in clean;
          const contentType: 'music' | 'podcast' = isPodcast ? 'podcast' : 'music';

          const trackName = typeof clean.trackName === 'string' ? clean.trackName : undefined;
          const artistName = typeof clean.artistName === 'string' ? clean.artistName : undefined;
          const episodeName = typeof clean.episodeName === 'string' ? clean.episodeName : undefined;
          const showName = typeof clean.podcastName === 'string' ? clean.podcastName : undefined;

          const uri = isPodcast
            ? `spotify:episode:${makeSlugId('ep', `${showName}_${episodeName}`)}`
            : `spotify:track:${makeSlugId('trk', `${artistName}_${trackName}`)}`;

          const skipped = msPlayed < (isPodcast ? 90_000 : 28_000);
          const dedupeKey = `${iso}|${uri}|${msPlayed}`;
          if (!dedupeMap.has(dedupeKey)) {
            dedupeMap.set(dedupeKey, {
              id: `imp_${dedupeMap.size + 1}`,
              ts: iso,
              msPlayed,
              contentType,
              uri,
              trackName: isPodcast ? undefined : trackName,
              artistName: isPodcast ? undefined : artistName ?? 'Unknown Artist',
              episodeName: isPodcast ? episodeName : undefined,
              showName: isPodcast ? showName ?? 'Podcast' : undefined,
              platform: 'Other',
              reasonStart: 'unknown',
              reasonEnd: skipped ? 'endplay' : 'trackdone',
              shuffle: false,
              skipped,
            });
          }

          if (!isPodcast && trackName && artistName) {
            registerTrackFromStream(uri, trackName, artistName, 'Account Data', iso, msPlayed);
          }
        }
      }
    }
  }

  const streams = Array.from(dedupeMap.values()).sort((a, b) => b.ts.localeCompare(a.ts));
  const musicEvents = streams.filter((s) => s.contentType === 'music').length;
  const podcastEvents = streams.filter((s) => s.contentType === 'podcast').length;

  const artistsMap = new Map<string, { id: string; name: string; genres: string[] }>();
  for (const t of likedTracksMap.values()) {
    const aid = t.artistIds[0] ?? 'art_unknown';
    if (!artistsMap.has(aid)) {
      artistsMap.set(aid, { id: aid, name: t.artistNames[0] ?? 'Unknown', genres: t.genres });
    }
  }

  const library: LibrarySnapshot = {
    likedTracks: Array.from(likedTracksMap.values()),
    playlists,
    followedShows: Array.from(showsMap.values()),
    savedEpisodes: Array.from(episodesMap.values()),
    followedArtists: Array.from(artistsMap.values()).map((a) => ({
      id: a.id,
      uri: `spotify:artist:${a.id}`,
      name: a.name,
      genres: a.genres,
      followed: true,
      obscurityHint: 50,
      spotifyUrl: 'https://open.spotify.com/',
    })),
    savedAlbums: [],
  };

  const summary: ImportSummary = {
    importedAt: new Date().toISOString(),
    sourceFiles,
    totalEventsRaw,
    totalEventsKept: streams.length,
    duplicatesRemoved: Math.max(0, totalEventsRaw - streams.length),
    musicEvents,
    podcastEvents,
    piiFieldsStripped,
    inferencesCount: inferences.length,
    dateMin: streams[streams.length - 1]?.ts ?? new Date().toISOString(),
    dateMax: streams[0]?.ts ?? new Date().toISOString(),
  };

  return {
    streams,
    library,
    inferences: Array.from(new Set(inferences)),
    summary,
  };
}
