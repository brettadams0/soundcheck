import { inferGenresFromMetadata } from '../../src/utils/musicTaxonomy';
import { expect, it } from 'vitest';
import { buildDemoDataset } from '../../src/data/demoSeed';
import { LiveSpotifyBackend } from '../../src/data/liveBackend';
import { buildLiveAnalyticsStreams, getLiveRangeLabel } from '../../src/data/liveAnalytics';
import { ExpiredGrantError, refreshAccessToken } from '../../src/data/auth';
import { computeAnalytics, computeEntityStats } from '../../src/engines/analyticsEngine';
import {
  auditDormantShows, categorizeSavedEpisodes, evaluateSmartRules, exportPlaylistAsCsv,
  exportPlaylistAsMarkdown, parseReimportUris,
} from '../../src/engines/managementEngine';
import type { LiveAnalyticsData, SmartRuleCondition } from '../../src/types/domain';

const { library, streams } = buildDemoDataset();
const episode = library.savedEpisodes[0]!;
const song = library.likedTracks[0]!;
const live: LiveAnalyticsData = {
  recentlyPlayed: [], fetchedAt: '2026-12-01',
  topTracks: { short_term: [], medium_term: [], long_term: [] },
  topArtists: { short_term: [], medium_term: [], long_term: [] },
};

it('keeps incomplete progress out of episode details, sweeps and listening totals', async () => {
  const backend = new LiveSpotifyBackend('fixture', async () => Response.json({
    items: [{ episode: { id: 'sample', duration_ms: 1800000, resume_point: { fully_played: true } } }],
  }));
  const data = { ...library, playlists: [], savedEpisodes: await backend.getSavedEpisodes() };
  expect(buildLiveAnalyticsStreams(live, data)).toEqual([]);
  expect(categorizeSavedEpisodes(data.savedEpisodes).unknown).toHaveLength(1);
  expect(computeAnalytics([], data, 'all', 'all', live, true).podcastAnalytics)
    .toMatchObject({ unknownCount: 1, finishedEpisodesCount: 0, backlogHours: 0.5 });
  expect(computeEntityStats({ type: 'episode', id: 'sample' }, [], data).metadataBadges)
    .toContain('Progress unavailable');
});

it('enforces sync caps when skipped rows leave space for only part of the last page', async () => {
  let pages = 0;
  const backend = new LiveSpotifyBackend('fixture', async () => {
    const page = pages++;
    const items = Array.from({ length: 50 }, (_, i) => ({
      id: page === 0 && !i ? null : 'list-' + (page * 50 + i), items: { total: 1000 },
    }));
    return Response.json({ items, next: '/me/playlists?offset=' + pages * 50 });
  });
  const lists = await backend.getPlaylists();
  expect(lists).toHaveLength(200);
  expect(lists[0]).toMatchObject({ itemsPending: true, itemCount: 1000 });
  expect(computeEntityStats({ type: 'playlist', id: lists[0]!.id }, [], { ...library, playlists: lists }).metadataBadges)
    .toEqual([]);
  expect(pages).toBe(5);
});

it('keeps undated positions off the clock and calendar and respects the completion flag', () => {
  const data = { ...library, playlists: [], savedEpisodes: [
    { ...episode, durationMs: 100000, resumePoint: { fullyPlayed: false, resumePositionMs: 95000 } },
  ] };
  const events = buildLiveAnalyticsStreams(live, data);
  expect(events).toHaveLength(1);
  expect(events[0]?.ts).toBe('');
  const report = computeAnalytics(events, data, '30d', 'all', live, true);
  expect(report.podcastMinutes).toBe(2);
  expect(report.heatmap.every(day => !day.streams)).toBe(true);
  expect(report.polarClock.every(slot => !slot.totalMin)).toBe(true);
  expect(report.podcastAnalytics.weeklyPodcastHours).toBe(0);
  expect(report.podcastAnalytics.completionFunnel[3]?.count).toBe(0);
  expect(getLiveRangeLabel('all')).toBe('About a year');
});

it('does not sweep missing progress or use follow dates as release dates', async () => {
  const ep = { ...episode, hasResumePoint: false, releaseDate: '2020-01-01' };
  const groups = categorizeSavedEpisodes([ep]);
  expect(groups.unknown).toEqual([ep]);
  expect([...groups.finished, ...groups.unplayed, ...groups.staleOver6Mo]).toEqual([]);
  const backend = new LiveSpotifyBackend('fixture', async () =>
    Response.json({ items: [{ added_at: '2010-01-01', show: { id: 'show' } }] }));
  expect(auditDormantShows(await backend.getFollowedShows(), [])[0])
    .toMatchObject({ isDormant: false, daysSinceRelease: null });
});

it('round trips intentional repeats in each export format without double reading nested metadata', () => {
  const list = library.playlists[0]!;
  const item = { ...list.items[0]!, uri: 'spotify:track:abc', track: { ...song, uri: 'spotify:track:abc' } };
  const playlist = { ...list, items: [item, item] };
  for (const raw of [JSON.stringify(playlist), exportPlaylistAsCsv(playlist), exportPlaylistAsMarkdown(playlist),
    'https://open.spotify.com/track/abc?si=test spotify:track:abc']) {
    expect(parseReimportUris(raw)).toEqual([item.uri, item.uri]);
  }
  expect(parseReimportUris('{bad json spotify:track:abc')).toEqual([]);
});

it('checks text and numeric rule operators against individual credits and known observations', () => {
  const track = { ...song, artistNames: ['One', 'Two'], genres: ['Pop', 'Jazz'], releaseYear: 2000, durationMs: 93000 };
  const play = { ...streams[0]!, contentType: 'music' as const, uri: song.uri };
  const check = (field: SmartRuleCondition['field'], operator: SmartRuleCondition['operator'], value: string) =>
    evaluateSmartRules([track], [{ ...play, skipped: false }, { ...play, skipped: true }],
      { combinator: 'AND', conditions: [{ id: 'c', field, operator, value }] }).length;
  expect(check('artist', 'equals', 'two')).toBe(1);
  expect(check('genre', 'regex', '^jazz$')).toBe(1);
  expect(check('genre', 'regex', '(')).toBe(0);
  expect(check('artist', 'contains', 'ON')).toBe(1);
  for (const [field, value] of [['plays', 2], ['durationSec', 93], ['releaseYear', 2000], ['skipRate', 50]] as const) {
    expect(check(field, 'equals', String(value))).toBe(1);
    expect(check(field, 'lt', String(value + 1))).toBe(1);
    expect(check(field, 'gt', String(value - 1))).toBe(1);
    expect(check(field, 'gt', String(value))).toBe(0);
  }
  for (const field of ['skipRate', 'releaseYear', 'durationSec'] as const) {
    expect(evaluateSmartRules([{ ...song, releaseYear: 0, durationMs: 0 }], [],
      { combinator: 'OR', conditions: [{ id: 'c', field, operator: 'lt', value: '50' }] })).toEqual([]);
  }
});

it('rejects missing, repeated and off-origin playlist pages without forwarding credentials', async () => {
  for (const page of [{ total: 1, items: [] }, {}, { items: [], next: 'https://invalid.example/' },
    { items: [], next: 'https://api.spotify.com/v1/playlists/id/items' }]) {
    let reads = 0;
    const backend = new LiveSpotifyBackend('fixture', async input => {
      expect(String(input)).toMatch(/^https:\/\/api\.spotify\.com\//);
      reads++;
      return Response.json(page);
    });
    await expect(backend.getPlaylistItems('id')).rejects.toThrow(/playlist|page|pagination/i);
    expect(reads).toBeLessThanOrEqual(2);
  }
});

it('distinguishes temporary token service errors from expired grants and redacts responses', async () => {
  for (const status of [400, 503]) {
    const err = await refreshAccessToken('fixture', 'test', async () =>
      new Response('private payload', { status })).catch(error => error);
    expect(err instanceof ExpiredGrantError).toBe(status === 400);
    expect(String(err)).not.toContain('private payload');
  }
});

it('leaves absent genres unknown and keeps calendar columns ordered across Sundays', () => {
  expect(inferGenresFromMetadata('Unknown', 'Treehouse')).toEqual([]);
  expect(inferGenresFromMetadata('Artist', 'Jazz Sessions')).toEqual(['jazz']);
  const { heatmap } = computeAnalytics(streams, library, 'all', 'all');
  for (const [i, cell] of heatmap.entries()) {
    if (i) expect(cell.week - heatmap[i - 1]!.week).toBe(cell.dayOfWeek === 0 ? 1 : 0);
  }
});

it('keeps empty Spotify rankings separate from recent plays', () => {
  const report = computeAnalytics(streams.slice(-50), library, 'all', 'all', live, true);
  expect(report.topTracks).toEqual([]);
  expect(report.topArtists).toEqual([]);
  expect(report.musicMinutes).toBeGreaterThan(0);
});

it('counts a short ranked song even when 25 longer tracks precede it in the sample', () => {
  const tracks = Array.from({ length: 26 }, (_, i) => ({
    ...song, name: 'Track ' + i, id: String(i).padStart(22, '0'), uri: 'spotify:track:' + String(i).padStart(22, '0'),
    durationMs: i === 25 ? 40000 : 240000,
  }));
  const short = tracks[25]!;
  const data = {
    ...live, topTracks: { ...live.topTracks, long_term: [short] },
    recentlyPlayed: [...tracks, short].map((track, i) => ({
      track, playedAt: new Date(Date.UTC(2026, 5, 1, 8, i)).toISOString(),
    })),
  };
  const events = buildLiveAnalyticsStreams(data, { ...library, savedEpisodes: [], playlists: [] });
  const report = computeAnalytics(events, library, 'all', 'music', data, true);
  expect(report.topTracks[0]).toMatchObject({ uri: short.uri, streams: 2 });
  expect(computeEntityStats({ type: 'track', id: short.id }, events, library, data).totalStreams).toBe(2);
});

it('ignores identical song titles on different Spotify recordings and repeated timestamps', () => {
  const other = { ...song, id: 'x'.repeat(22), uri: 'spotify:track:' + 'x'.repeat(22) };
  const data = {
    ...live, recentlyPlayed: [
      { track: other, playedAt: '2026-05-04T09:00:00Z' },
      { track: other, playedAt: '2026-05-04T09:00:00.000Z' },
      { track: song, playedAt: 'invalid' },
    ],
  };
  const events = buildLiveAnalyticsStreams(data, { ...library, savedEpisodes: [], playlists: [] });
  expect(computeEntityStats({ type: 'track', id: song.id }, events, library, data).totalStreams).toBe(0);
  expect(computeEntityStats({ type: 'track', id: other.id }, events, library, data).totalStreams).toBe(1);
});

it('checks new playlists for external edits before undoing a split', async () => {
  let created = 0;
  let deletes = 0;
  const backend = new LiveSpotifyBackend('fixture', async (input, init) => {
    if (init?.method === 'DELETE') {
      deletes++;
      return new Response(null, { status: 204 });
    }
    const row = (id: string) => ({ id, owner: { id: 'me' }, public: false, collaborative: false });
    if (String(input).endsWith('/me')) return Response.json({ id: 'me' });
    if (init?.method === 'POST') return Response.json(row(String(++created)));
    if (String(input).includes('/me/playlists?')) return Response.json({ items: [row('1'), row('2')] });
    if (!String(input).endsWith('items?additional_types=track,episode&limit=50')) return Response.json(row(String(created)));
    return Response.json({ items: String(input).includes('/playlists/1/') ? [] : [{ item: { uri: 'spotify:track:new' } }] });
  });
  const journal = backend.beginChanges();
  await backend.createPlaylist({ name: 'A' });
  await backend.createPlaylist({ name: 'B' });
  backend.endChanges();
  await expect(backend.undoChanges(journal)).rejects.toThrow(/changed/);
  expect(deletes).toBe(0);
});

it('stops repeated library pages even if every track is unavailable', async () => {
  let calls = 0;
  const backend = new LiveSpotifyBackend('fixture', async () => {
    if (++calls > 2) throw new Error('Too many reads');
    return Response.json({ items: [null], next: 'https://api.spotify.com/v1/me/tracks?limit=50' });
  });
  await expect(backend.getLikedTracks()).rejects.toThrow(/repeated a page/);
});
