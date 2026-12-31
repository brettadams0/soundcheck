import { readFileSync } from 'node:fs';
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parseSpotifyExportBuffers } from '../../src/data/exportParser';
import { computeAnalytics, computeEntityStats } from '../../src/engines/analyticsEngine';
import {
  categorizeSavedEpisodes,
  evaluateSmartRules,
  findStaleLikedTracks,
  packCommuteQueue,
} from '../../src/engines/managementEngine';

const fixture = (name: string) => ({
  name,
  bytes: new Uint8Array(readFileSync(`tests/fixtures/issue-9/${name}`)),
});
const json = (name: string, value: unknown) => ({ name, bytes: strToU8(JSON.stringify(value)) });
const history = fixture('Streaming_History_Audio_fixture.json');
const library = fixture('YourLibrary.json');

function expectSameListening(parsed: ReturnType<typeof parseSpotifyExportBuffers>) {
  expect(parsed.streams).toHaveLength(1);
  expect(parsed.streams[0]).toMatchObject({ ts: '2026-12-01T12:04:00Z', msPlayed: 240_000 });
  expect(computeAnalytics(parsed.streams, parsed.library, 'all', 'all').podcastMinutes).toBe(4);
}

describe('an export never claims more than its files say (issue #9)', () => {
  it('keeps a play from history without saving, following or finishing anything', () => {
    const parsed = parseSpotifyExportBuffers([history]);
    expectSameListening(parsed);
    expect(parsed.library.savedEpisodes).toEqual([]);
    expect(parsed.library.followedShows).toEqual([]);
    expect(parsed.library.followedArtists).toEqual([]);
  });

  it.each([
    ['history then library', [history, library]],
    ['library then history', [library, history]],
  ])('leaves progress unknown for a saved episode: %s', (_name, files) => {
    const parsed = parseSpotifyExportBuffers(files);
    expectSameListening(parsed);
    expect(parsed.library.savedEpisodes).toHaveLength(1);
    expect(parsed.library.savedEpisodes[0]).toMatchObject({
      uri: 'spotify:episode:synthetic',
      hasResumePoint: false,
      resumePoint: { fullyPlayed: false, resumePositionMs: 0 },
    });
    const buckets = categorizeSavedEpisodes(parsed.library.savedEpisodes, '2026-12-29T00:00:00Z');
    expect(buckets.unknown).toHaveLength(1);
    expect([...buckets.finished, ...buckets.abandoned, ...buckets.staleOver6Mo]).toEqual([]);
  });

  it('follows only the artists, albums and shows named in the library file', () => {
    const parsed = parseSpotifyExportBuffers([
      json('Streaming_History_Audio_0.json', [{
        ts: '2026-01-01T00:00:00Z', ms_played: 200_000, spotify_track_uri: 'spotify:track:one',
        master_metadata_track_name: 'One', master_metadata_album_artist_name: 'Only Played',
        master_metadata_album_album_name: 'First',
      }]),
      json('YourLibrary.json', {
        artists: [{ name: 'Really Followed', uri: 'spotify:artist:real' }, null, { name: 'No link' }],
        albums: [{ artist: 'Really Followed', album: 'Kept', uri: 'spotify:album:kept' }],
        shows: [{ name: 'Kept Show', publisher: 'Pub', uri: 'spotify:show:kept' }],
      }),
    ]);
    expect(parsed.library.followedArtists.map(a => a.uri)).toEqual(['spotify:artist:real']);
    expect(parsed.library.savedAlbums.map(a => [a.uri, a.name, a.artistName]))
      .toEqual([['spotify:album:kept', 'Kept', 'Really Followed']]);
    expect(parsed.library.followedShows.map(s => s.uri)).toEqual(['spotify:show:kept']);
  });

  it('still opens the details of an episode known only from history', () => {
    const parsed = parseSpotifyExportBuffers([history]);
    const detail = computeEntityStats({ type: 'episode', id: 'spotify:episode:synthetic' }, parsed.streams, parsed.library);
    expect(detail.title).toBe('Synthetic episode');
    expect(detail.subtitle).toContain('Synthetic show');
  });

  it('does not pack an episode whose length the export never gave', () => {
    const parsed = parseSpotifyExportBuffers([library]);
    expect(packCommuteQueue({
      targetMinutes: 60, mode: 'podcast', episodes: parsed.library.savedEpisodes, tracks: [],
    }).items).toEqual([]);
  });
});

const extended = json('Streaming_History_Audio_0.json', [
  {
    ts: '2026-05-01T10:15:42Z', ms_played: 180_000, spotify_track_uri: 'spotify:track:real',
    master_metadata_track_name: 'Song', master_metadata_album_artist_name: 'Artist',
    master_metadata_album_album_name: 'Album', reason_end: 'trackdone',
  },
  {
    ts: '2026-05-01T11:15:42Z', ms_played: 600_000, spotify_episode_uri: 'spotify:episode:real',
    episode_name: 'Ep', episode_show_name: 'Show', reason_end: 'endplay',
  },
]);
const account = [
  json('StreamingHistory_music_0.json', [
    { endTime: '2026-05-01 10:15', artistName: 'Artist', trackName: 'Song', msPlayed: 180_000 },
    { endTime: '2026-05-01 10:16', artistName: 'Artist', trackName: 'Song', msPlayed: 180_000 },
  ]),
  json('StreamingHistory_podcast_0.json', [
    { endTime: '2026-05-01 11:15', podcastName: 'Show', episodeName: 'Ep', msPlayed: 600_000 },
  ]),
];

describe('the two export formats together', () => {
  it.each([
    ['extended first', [extended, ...account]],
    ['account first', [...account, extended]],
  ])('counts one play once and keeps the detailed row: %s', (_name, files) => {
    const parsed = parseSpotifyExportBuffers(files);
    expect(parsed.streams.map(s => [s.ts, s.uri])).toEqual([
      ['2026-05-01T11:15:42Z', 'spotify:episode:real'],
      ['2026-05-01T10:16:00Z', 'spotify:track:real'],
      ['2026-05-01T10:15:42Z', 'spotify:track:real'],
    ]);
    expect(parsed.summary.duplicatesRemoved).toBe(2);
  });

  it('does not call a played like stale when only the account export is present', () => {
    // Account history has names but no Spotify IDs, so matching on IDs left every like unplayed.
    const parsed = parseSpotifyExportBuffers([
      json('YourLibrary.json', { tracks: [
        { artist: 'Artist', album: 'Album', track: 'Played', uri: 'spotify:track:played', addedAt: '2024-01-01' },
        { artist: 'Artist', album: 'Album', track: 'Forgotten', uri: 'spotify:track:forgotten', addedAt: '2024-01-01' },
      ] }),
      json('StreamingHistory_music_0.json', [
        { endTime: '2025-10-01 10:00', artistName: 'Artist', trackName: 'Forgotten', msPlayed: 100_000 },
        { endTime: '2026-12-01 10:00', artistName: 'Artist', trackName: 'Played', msPlayed: 100_000 },
      ]),
    ]);
    const stale = findStaleLikedTracks(parsed.library.likedTracks, parsed.streams, 12, 6);
    expect(stale.map(s => s.track.name)).toEqual(['Forgotten']);
    expect(stale[0]).toMatchObject({ playsTotal: 1, lastPlayedTs: '2025-10-01T10:00:00Z' });
    expect(evaluateSmartRules(parsed.library.likedTracks, parsed.streams, {
      combinator: 'AND', conditions: [{ id: '1', field: 'plays', operator: 'gt', value: '0' }],
    })).toHaveLength(2);
  });

  it('names a history file it could not read', () => {
    const parsed = parseSpotifyExportBuffers([
      history, { name: 'Streaming_History_Audio_broken.json', bytes: strToU8('[{"ts":') },
    ]);
    expect(parsed.summary.unreadableFiles).toEqual(['Streaming_History_Audio_broken.json']);
  });
});
