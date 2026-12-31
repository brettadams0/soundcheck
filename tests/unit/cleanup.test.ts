import { computePlaylistHealth } from '../../src/engines/analyticsEngine';
import { expect, it } from 'vitest';
import { buildDemoDataset } from '../../src/data/demoSeed';
import { parseSpotifyExportBuffers } from '../../src/data/exportParser';
import { LiveSpotifyBackend } from '../../src/data/liveBackend';
import { detectPlaylistDuplicates, detectTrackDuplicates, findStaleLikedTracks } from '../../src/engines/managementEngine';
import type { PlaylistItem, Track } from '../../src/types/domain';

const { streams, library } = buildDemoDataset();
const track = { ...library.likedTracks[0]!, addedAt: '2020-01-01', uri: 'spotify:track:first', isrc: undefined };
const song = (t: Track): PlaylistItem => ({
  uid: t.uri, itemType: 'track', uri: t.uri, track: t, addedAt: '2020-01-01',
});

it('requires sufficient music history and excludes recent plays, new saves, local files and undated likes', () => {
  const play = { ...streams.find(e => e.contentType === 'music')!, msPlayed: 60000, ts: '2026-06-01', uri: 'spotify:track:recent' };
  const old = { ...play, ts: '2024-01-01' };
  expect(findStaleLikedTracks([track], [play, { ...old, contentType: 'podcast' }])).toEqual([]);
  const candidates = findStaleLikedTracks([
    track, { ...track, uri: play.uri }, { ...track, addedAt: '2026-05-01' },
    { ...track, isLocal: true }, { ...track, addedAt: undefined }, { ...track, addedAt: 'bad-date' },
  ], [old, play]);
  expect(candidates.map(c => c.track)).toEqual([track]);
});

it('does not interpret a stream or playlist entry as a like', () => {
  const file = (name: string, data: unknown) => ({ name, bytes: new TextEncoder().encode(JSON.stringify(data)) });
  const { library } = parseSpotifyExportBuffers([
    file('Streaming_History_Audio.json', [{ ts: '2025-06-01T00:00:00Z', ms_played: 55000,
      master_metadata_track_name: 'Heard', master_metadata_album_artist_name: 'Artist', spotify_track_uri: track.uri }]),
    file('Playlist1.json', { playlists: [{ name: 'List', items: [{ track: { trackName: 'Listed', artistName: 'Artist', trackUri: 'spotify:track:list' } }] }] }),
    file('YourLibrary.json', { tracks: [{ track: 'Saved', artist: 'Artist', uri: 'spotify:track:saved' }] }),
  ]);
  expect(library.catalogTracks).toHaveLength(3);
  expect(library.likedTracks.map(t => t.name)).toEqual(['Saved']);
  expect(library.likedTracks[0]?.addedAt).toBeUndefined();
});

it('scopes duplicates to one playlist, allows missing ISRCs, preserves local files and matches episodes only by URI', () => {
  const first = song(track);
  const local = { ...first, isLocal: true };
  const remaster = song({ ...track, uri: 'spotify:track:second', name: track.name + ' - 2025 Remaster' });
  const ep: PlaylistItem = { uid: 'ep', itemType: 'episode', addedAt: '', uri: 'spotify:episode:1', episode: library.savedEpisodes[0] };
  const matches = detectPlaylistDuplicates([first, local, first, ep, { ...ep, uri: 'spotify:episode:2' }, ep, remaster, remaster]);
  expect(matches.map(m => [m.layer, m.removeIndex])).toEqual([['exact', 2], ['exact', 5], ['fuzzy', 6], ['exact', 7]]);
  expect(detectPlaylistDuplicates([first])).toEqual([]);
  expect(detectTrackDuplicates([track, track])).toEqual([]);
  expect(detectTrackDuplicates([{ ...track, isrc: 'ab12' }, { ...track, uri: 'another', isrc: ' AB12 ' }])[0]?.layer).toBe('isrc');
});

it('batches live dedupe and undo in order, refuses foreign playlists and rejects changed snapshots', async () => {
  const original = Array.from({ length: 203 }, (_, i) => 'spotify:track:' + i);
  original.splice(5, 0, original[1]!);
  let current = [...original];
  const writes: number[] = [];
  const backend = new LiveSpotifyBackend('test', async (input, init) => {
    const url = String(input);
    if (url.endsWith('/me')) return Response.json({ id: 'owner' });
    if (url.includes('/me/playlists')) return Response.json({ items: [
      { id: 'own', owner: { id: 'owner' } }, { id: 'other', owner: { id: 'someone' }, collaborative: true },
    ] });
    if (init?.method === 'POST' || init?.method === 'PUT') {
      const batch = JSON.parse(String(init.body)).uris as string[];
      writes.push(batch.length);
      current = init.method === 'PUT' ? batch : current.concat(batch);
      return Response.json({});
    }
    return Response.json({ items: current.map(uri => ({ item: { uri, name: uri, type: 'track' } })) });
  });
  await backend.getProfile();
  await backend.getPlaylists();
  await backend.getPlaylistItems('own');
  const changes = backend.beginChanges();
  await expect(backend.replacePlaylistItems('other', [])).rejects.toThrow(/read-only/);
  await backend.removePlaylistItems('own', [original[1]!], [5]);
  backend.endChanges();
  expect(current).toEqual(original.filter((_, i) => i !== 5));
  current.push('spotify:track:external');
  await expect(backend.undoChanges(changes)).rejects.toThrow(/changed/);
  current.pop();
  await backend.undoChanges(changes);
  expect(current).toEqual(original);
  expect(writes).toEqual([100, 100, 3, 100, 100, 4]);
});

it('retries transient read failures but does not replay an ambiguous playlist append', async () => {
  let reads = 0, posts = 0;
  const backend = new LiveSpotifyBackend('test', async (_, init) => {
    if (init?.method === 'POST') {
      posts++;
      return new Response(null, { status: 503 });
    }
    return ++reads === 1 ? new Response(null, { status: 502 }) : Response.json({ id: 'account' });
  });
  expect((await backend.getProfile()).accountId).toBe('account');
  await expect(backend.addPlaylistItems('pl', ['spotify:track:first'])).rejects.toThrow(/503/);
  expect([reads, posts]).toEqual([2, 1]);
});

it('keeps the displayed order as baseline after a conflicting validation read', async () => {
  let remote = ['a', 'b'];
  let writes = 0;
  const backend = new LiveSpotifyBackend('test', async (input, init) => {
    if (init?.method === 'PUT') writes++;
    if (String(input).endsWith('/me')) return Response.json({ id: 'owner' });
    if (String(input).includes('/me/playlists')) return Response.json({ items: [{
      id: 'own', owner: { id: 'owner' }, items: { total: 2, items: [{ item: { uri: 'a' } }] },
    }] });
    return Response.json({ items: remote.map(uri => ({ item: { uri } })) });
  });
  await backend.getProfile();
  const [list] = await backend.getPlaylists();
  expect(list?.itemsPending).toBe(true);
  backend.beginChanges();
  await expect(backend.replacePlaylistItems('own', [])).rejects.toThrow(/full playlist/);
  await backend.getPlaylistItems('own');
  remote = ['a', 'b', 'external'];
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(backend.replacePlaylistItems('own', ['b', 'a'])).rejects.toThrow(/changed/);
  }
  expect(writes).toBe(0);
});

it('retains local playlist rows and episode titles through an account export', () => {
  const localTrack = { trackName: 'Unreleased', artistName: 'Local artist' };
  const episode = { episodeName: 'Pilot', showName: 'Example', episodeUri: 'spotify:episode:abc' };
  const bytes = new TextEncoder().encode(JSON.stringify({ playlists: [{
    name: 'Mix', items: [{ localTrack }, { episode }, { localTrack }, { episode }],
  }] }));
  const { library } = parseSpotifyExportBuffers([{ name: 'Playlist1.json', bytes }]);
  const items = library.playlists[0]!.items;
  expect(items).toHaveLength(4);
  expect(items[0]?.isLocal).toBe(true);
  expect(detectPlaylistDuplicates(items)).toMatchObject([{ title: 'Pilot', artist: 'Example', removeIndex: 3 }]);
});

it('protects recent live plays without treating them as archive coverage', () => {
  const old = { ...streams.find(e => e.contentType === 'music')!, uri: track.uri, msPlayed: 50000, ts: '2023-01-01' };
  const end = { ...old, ts: '2026-01-01', uri: 'spotify:track:other' };
  const recent = [{ track, playedAt: '2026-01-02' }];
  expect(findStaleLikedTracks([track], [old, end])).toHaveLength(1);
  expect(findStaleLikedTracks([track], [old, end], 12, 6, recent)).toEqual([]);
  expect(findStaleLikedTracks([{ ...track, uri: 'another' }], [old], 12, 6, recent)).toEqual([]);
});

it('scores only actionable repeats and skips inactivity penalties for limited history', () => {
  const local = { ...song(track), isLocal: true };
  const original = song({ ...track, isrc: 'test' });
  const edition = song({ ...track, uri: 'different', isrc: ' TEST ' });
  const pl = { ...library.playlists[0]!, items: [local, local, original, edition] };
  expect(computePlaylistHealth(pl, streams.slice(0, 50))).toMatchObject({ duplicateCount: 1, staleCount: 0 });
  expect(detectPlaylistDuplicates([song({ ...track, name: 'The Feature' }), song({ ...track, name: 'The', uri: 'other' })])).toEqual([]);
});

it('stops a stale cleanup when a selected track was played after preview', async () => {
  const requests: string[] = [];
  const backend = new LiveSpotifyBackend('test', async (_, init) => {
    requests.push(init?.method ?? 'GET');
    return Response.json({ items: [{ track: { uri: track.uri } }] });
  });
  await expect(backend.verifyStaleRemoval([track.uri])).rejects.toThrow(/recently played/);
  expect(requests).toEqual(['GET']);
});

it('keeps a selected like when the latest play uses another Spotify ID', async () => {
  const backend = new LiveSpotifyBackend('test', async input => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/tracks')) return Response.json({
      items: [{ track: { uri: track.uri, name: track.name, artists: [{ name: track.artistNames[0] }] } }],
    });
    return Response.json({ items: [{ track: {
      uri: 'spotify:track:another-edition', name: track.name, artists: [{ name: track.artistNames[0] }],
    } }] });
  });
  await backend.getLikedTracks();
  await expect(backend.verifyStaleRemoval([track.uri])).rejects.toThrow(/recently played/);
});
