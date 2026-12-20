import { describe, expect, it, vi } from 'vitest';
import { LiveSpotifyBackend, SpotifyApiError } from '../../src/data/liveBackend';
import { buildPkceAuthorizeUrl, generateCodeChallengeS256, refreshAccessToken } from '../../src/data/auth';
import { buildLiveAnalyticsStreams, enrichFollowedShowsFromEpisodes } from '../../src/data/liveAnalytics';
import { computeAnalytics } from '../../src/engines/analyticsEngine';

function mockJsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('December 2026 Spotify Web API Personal Tier Compliance', () => {
  it('uses Unified Library /v1/me/library?uris= chunked <= 40 URIs and never legacy endpoints', async () => {
    const calls: { url: string; method: string }[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method ?? 'GET' });
      return mockJsonResponse(null, 204);
    });

    const backend = new LiveSpotifyBackend('test_token', fetchMock as unknown as typeof fetch);
    const uris = Array.from({ length: 85 }, (_, i) => `spotify:track:trk_${i}`);
    await backend.removeTracks(uris);

    // 85 URIs -> 3 chunks (40 + 40 + 5)
    expect(calls.length).toBe(3);
    for (const c of calls) {
      expect(c.method).toBe('DELETE');
      expect(c.url).toContain('/v1/me/library?uris=');
      expect(c.url).not.toContain('/me/tracks');
    }
  });

  it('uses POST /v1/me/playlists and GET /v1/playlists/{id}/items?additional_types=track,episode with entry.item ?? entry.track', async () => {
    const calls: { url: string; method: string }[] = [];
    const created = { id: 'pl_99', name: 'Soundcheck', public: false, collaborative: false, owner: { id: 'me' } };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? 'GET' });
      if (url.endsWith('/me')) return mockJsonResponse({ id: 'me' });
      if (url.endsWith('/me/playlists') && init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({ name: 'Soundcheck', description: '', public: false });
        return mockJsonResponse(created, 201);
      }
      if (init?.method === 'PUT') {
        expect(JSON.parse(String(init.body))).toMatchObject({ name: 'New Mix', public: false });
        return mockJsonResponse(null, 204);
      }
      if (url.endsWith('/playlists/pl_99')) return mockJsonResponse(created);
      if (url.endsWith('/me/playlists?limit=50')) return mockJsonResponse({ items: [], next: '/me/playlists?offset=50' });
      if (url.endsWith('/me/playlists?offset=50')) return mockJsonResponse({ items: [created] });
      if (url.includes('/playlists/pl_99/items')) {
        return mockJsonResponse({
          items: [
            {
              added_at: '2026-12-10T00:00:00Z',
              item: {
                type: 'track',
                id: 't1',
                uri: 'spotify:track:t1',
                name: '2026 Item Field Track',
                artists: [{ id: 'a1', name: 'Khruangbin' }],
                album: { id: 'alb1', name: 'A LA SALA', release_date: '2024-04-05' },
                duration_ms: 210000,
              },
            },
            {
              added_at: '2026-12-11T00:00:00Z',
              track: {
                type: 'episode',
                id: 'e1',
                uri: 'spotify:episode:e1',
                name: 'Fallback Track Field Episode',
                show: { id: 's1', name: '99% Invisible', publisher: 'SiriusXM' },
                duration_ms: 2400000,
                resume_point: { fully_played: false, resume_position_ms: 600000 },
              },
            },
          ],
          next: null,
        });
      }
      return mockJsonResponse({});
    });

    const backend = new LiveSpotifyBackend('tok', fetchMock as unknown as typeof fetch);
    const pl = await backend.createPlaylist({ name: 'New Mix' });
    expect(pl.id).toBe('pl_99');

    const items = await backend.getPlaylistItems('pl_99');
    expect(items.length).toBe(2);
    expect(items[0]?.track?.name).toBe('2026 Item Field Track');
    expect(items[1]?.episode?.name).toBe('Fallback Track Field Episode');
    expect(pl.name).toBe('New Mix');
    expect(calls.filter(c => c.method === 'POST').map(c => c.url)).toEqual(['https://api.spotify.com/v1/me/playlists']);
    expect(calls.map(c => c.method)).toEqual(['GET', 'POST', 'GET', 'GET', 'GET', 'PUT', 'GET', 'GET', 'GET', 'GET']);
    expect(calls.at(-1)?.url).toContain('/v1/playlists/pl_99/items?additional_types=track,episode');
  });

  it.each(['creation', 'detail', 'listing', 'unknown', 'collaborative', 'foreign', 'missing', 'after rename'])(
    'protects a private clone when Spotify cannot verify visibility at %s',
    async (failure) => {
      const created = { id: 'copy', owner: { id: 'me' }, public: false, collaborative: false };
      const writes: string[] = [];
      const backend = new LiveSpotifyBackend('fixture', async (input, init) => {
        const path = new URL(String(input)).pathname;
        const method = init?.method ?? 'GET';
        if (method !== 'GET') writes.push(method + ' ' + path);
        if (path === '/v1/me') return Response.json({ id: 'me' });
        if (path === '/v1/playlists/source/items') return Response.json({ items: [{ item: { uri: 'spotify:track:test' } }] });
        if (method === 'POST' && path === '/v1/me/playlists') {
          expect(String(init?.body)).not.toContain('Personal');
          return Response.json({ ...created, public: failure === 'creation' }, { status: 201 });
        }
        if (method === 'PUT' || method === 'DELETE') return new Response(null, { status: 204 });
        if (path === '/v1/playlists/copy/items') return Response.json({ items: [] });
        expect(init?.cache).toBe('no-store');
        if (path === '/v1/playlists/copy') return Response.json({
          ...created, public: failure === 'detail' || (failure === 'after rename' && writes.length > 1),
        });
        if (path === '/v1/me/playlists') return Response.json({ items: failure === 'missing' ? [] : [{
          ...created, public: failure === 'unknown' ? null : failure === 'listing',
          collaborative: failure === 'collaborative', owner: { id: failure === 'foreign' ? 'other' : 'me' },
        }] });
        throw new Error('Unexpected request');
      });
      const journal = backend.beginChanges();
      await expect(backend.clonePlaylist('source', 'Personal')).rejects.toThrow(/private/);
      backend.endChanges();
      expect(writes).toEqual(['POST /v1/me/playlists', ...(failure === 'after rename' ? ['PUT /v1/playlists/copy'] : [])]);
      expect(journal.created).toEqual(['copy']);
      await backend.undoChanges(journal);
      expect(writes.at(-1)).toBe('DELETE /v1/me/library');
    },
  );

  it('caps search at limit=10, reads immutable account_id on /me, and safely handles 204 No Content on /me/player', async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/me')) {
        return mockJsonResponse({
          account_id: 'immutable_acc_2026',
          id: 'legacy_id',
          display_name: 'Brett',
          images: [{ url: 'https://i.scdn.co/image/avatar123' }],
        });
      }
      if (url.includes('/me/player')) {
        return new Response(null, { status: 204 });
      }
      return mockJsonResponse({ tracks: { items: [] }, episodes: { items: [] } });
    });

    const backend = new LiveSpotifyBackend('tok', fetchMock as unknown as typeof fetch);
    const prof = await backend.getProfile();
    expect(prof.accountId).toBe('immutable_acc_2026');
    expect(prof.avatarUrl).toBe('https://i.scdn.co/image/avatar123');

    const playback = await backend.getPlaybackState();
    expect(playback).toBeNull();

    await backend.searchCatalog('Khruangbin');
    expect(urls.some((u) => u.includes('/search?') && u.includes('limit=10'))).toBe(true);
  });

  it('distinguishes burst 429 (retries <=3x) from hard QUOTA_EXCEEDED 429 (halts immediately) and 403 allowlist', async () => {
    let burstAttempts = 0;
    const burstFetch = vi.fn(async () => {
      burstAttempts++;
      if (burstAttempts <= 2) {
        return new Response('Rate limited', { status: 429, headers: { 'Retry-After': '0' } });
      }
      return mockJsonResponse({ account_id: 'ok_user', display_name: 'OK' });
    });
    const b1 = new LiveSpotifyBackend('tok', burstFetch as unknown as typeof fetch);
    const profile = await b1.getProfile();
    expect(profile.accountId).toBe('ok_user');
    expect(burstAttempts).toBe(3);

    const quotaFetch = vi.fn(async () => new Response('{"error":"QUOTA_EXCEEDED"}', { status: 429 }));
    const b2 = new LiveSpotifyBackend('tok', quotaFetch as unknown as typeof fetch);
    await expect(b2.getProfile()).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
    expect(quotaFetch).toHaveBeenCalledTimes(1); // Halts immediately!

    const allowlistFetch = vi.fn(async () => new Response('User not registered in Developer Dashboard', { status: 403 }));
    const b3 = new LiveSpotifyBackend('tok', allowlistFetch as unknown as typeof fetch);
    await expect(b3.getProfile()).rejects.toBeInstanceOf(SpotifyApiError);
    await expect(b3.getProfile()).rejects.toMatchObject({ code: 'ALLOWLIST_403' });
  });

  it('fetches live /me/player/recently-played, /me/top/tracks, and /me/top/artists and hydrates analytics streams with artwork', async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/me/player/recently-played')) {
        return mockJsonResponse({
          items: [
            {
              played_at: '2026-12-16T14:20:00Z',
              track: {
                id: 'rt1',
                uri: 'spotify:track:rt1',
                name: 'May Ninth',
                artists: [{ id: 'art1', name: 'Khruangbin' }],
                album: {
                  id: 'alb1',
                  name: 'A LA SALA',
                  release_date: '2024-04-05',
                  images: [{ url: 'https://i.scdn.co/image/cover_ala_sala' }],
                },
                duration_ms: 192000,
              },
            },
          ],
        });
      }
      if (url.includes('/me/top/tracks')) {
        return mockJsonResponse({
          items: [
            {
              id: 'tt1',
              uri: 'spotify:track:tt1',
              name: 'Midnight Groove',
              artists: [{ id: 'art2', name: 'Four Tet' }],
              album: {
                id: 'alb2',
                name: 'Three',
                release_date: '2024-03-15',
                images: [{ url: 'https://i.scdn.co/image/cover_three' }],
              },
              duration_ms: 240000,
            },
          ],
        });
      }
      if (url.includes('/me/top/artists')) {
        return mockJsonResponse({
          items: [
            {
              id: 'art2',
              uri: 'spotify:artist:art2',
              name: 'Four Tet',
              images: [{ url: 'https://i.scdn.co/image/artist_fourtet' }],
            },
          ],
        });
      }
      return mockJsonResponse({ items: [] });
    });

    const backend = new LiveSpotifyBackend('tok', fetchMock as unknown as typeof fetch);
    const liveData = await backend.getLiveAnalyticsData();

    expect(urls.some((u) => u.includes('/me/player/recently-played?limit=50'))).toBe(true);
    expect(urls.some((u) => u.includes('/me/top/tracks?time_range=short_term&limit=50'))).toBe(true);
    expect(urls.some((u) => u.includes('/me/top/tracks?time_range=medium_term&limit=50'))).toBe(true);
    expect(urls.some((u) => u.includes('/me/top/tracks?time_range=long_term&limit=50'))).toBe(true);
    expect(urls.some((u) => u.includes('/me/top/artists?time_range=short_term&limit=50'))).toBe(true);
    expect(urls.every((u) => !u.includes('/audio-features') && !u.includes('/recommendations'))).toBe(true);

    const emptyLib = {
      likedTracks: [],
      playlists: [],
      followedShows: [],
      savedEpisodes: [],
      followedArtists: [],
      savedAlbums: [],
    };
    const streams = buildLiveAnalyticsStreams(liveData, emptyLib);
    expect(streams).toHaveLength(1);
    expect(streams.some((s) => s.trackName === 'May Ninth')).toBe(true);
    expect(streams.some((s) => s.trackName === 'Midnight Groove')).toBe(false);

    const summary = computeAnalytics(streams, emptyLib, '30d', 'all', liveData, true);
    expect(summary.topTracks[0]?.name).toBe('Midnight Groove');
    expect(summary.topTracks[0]?.imageUrl).toBe('https://i.scdn.co/image/cover_three');
    expect(summary.topArtists[0]?.name).toBe('Four Tet');
    expect(summary.topArtists[0]?.imageUrl).toBe('https://i.scdn.co/image/artist_fourtet');
  });

  it('rotates PKCE refresh tokens and automatically retries once on HTTP 401', async () => {
    const tokenFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyStr = String(init?.body ?? '');
      expect(bodyStr).toContain('grant_type=refresh_token');
      expect(bodyStr).toContain('refresh_token=old_refresh');
      expect(bodyStr).toContain('client_id=client_abc');
      return mockJsonResponse({
        access_token: 'fresh_access_token',
        refresh_token: 'rotated_refresh_token',
        expires_in: 3600,
      });
    });

    const refreshed = await refreshAccessToken(
      'old_refresh',
      'client_abc',
      tokenFetch as unknown as typeof fetch,
    );
    expect(refreshed.accessToken).toBe('fresh_access_token');
    expect(refreshed.refreshToken).toBe('rotated_refresh_token');

    let apiCalls = 0;
    const apiFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      apiCalls++;
      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      if (authHeader === 'Bearer expired_tok') {
        return new Response('Unauthorized', { status: 401 });
      }
      return mockJsonResponse({ account_id: 'retried_ok', display_name: 'Brett' });
    });

    const backend = new LiveSpotifyBackend('expired_tok', {
      fetchImpl: apiFetch as unknown as typeof fetch,
      onUnauthorized: async () => 'fresh_access_token',
    });

    const prof = await backend.getProfile();
    expect(prof.accountId).toBe('retried_ok');
    expect(apiCalls).toBe(2);
  });

  it('reuses a completed refresh when a parallel Spotify request returns a late 401', async () => {
    let finish!: (response: Response) => void;
    const slow = new Promise<Response>(resolve => { finish = resolve; });
    const rotate = vi.fn(async () => 'replacement');
    let calls = 0;
    const backend = new LiveSpotifyBackend('initial', {
      onUnauthorized: rotate,
      fetchImpl: async (_input, init) => {
        calls++;
        if (calls === 1) return slow;
        if (new Headers(init?.headers).get('Authorization') === 'Bearer initial') return mockJsonResponse({}, 401);
        return mockJsonResponse({ items: [] });
      },
    });
    const first = backend.getTopTracks('long_term');
    await backend.getTopArtists('long_term');
    finish(mockJsonResponse({}, 401));
    await expect(first).resolves.toEqual([]);
    expect(calls).toBe(4);
    expect(rotate).toHaveBeenCalledTimes(1);
  });

  it('restores playlists, unfollowed shows/artists, and saved albums via restoreSnapshot', async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        body: init?.body ? String(init.body) : undefined,
      });
      return mockJsonResponse(null, 204);
    });

    const backend = new LiveSpotifyBackend('tok', fetchMock as unknown as typeof fetch);
    await backend.restoreSnapshot({
      likedTracks: [
        {
          id: 't1',
          uri: 'spotify:track:t1',
          name: 'Track 1',
          artistIds: ['a1'],
          artistNames: ['Artist 1'],
          albumId: 'alb1',
          albumName: 'Album 1',
          releaseYear: 2024,
          durationMs: 200000,
          genres: [],
          isAvailable: true,
          spotifyUrl: 'https://open.spotify.com/track/t1',
        },
      ],
      playlists: [
        {
          id: 'pl1',
          uri: 'spotify:playlist:pl1',
          name: 'Deleted Playlist',
          description: '',
          ownerId: 'u1',
          ownerName: 'Brett',
          collaborative: false,
          isPublic: false,
          readOnly: false,
          snapshotId: 's1',
          items: [],
          spotifyUrl: 'https://open.spotify.com/playlist/pl1',
        },
      ],
      followedShows: [
        {
          id: 'sh1',
          uri: 'spotify:show:sh1',
          name: '99% Invisible',
          publisher: 'SiriusXM',
          category: 'Design',
          description: '',
          totalEpisodes: 500,
          lastReleaseDate: '2026-12-01',
          followed: true,
          avgEpisodeMin: 35,
          spotifyUrl: 'https://open.spotify.com/show/sh1',
        },
      ],
      savedEpisodes: [],
      followedArtists: [
        {
          id: 'a1',
          uri: 'spotify:artist:a1',
          name: 'Khruangbin',
          genres: ['psychedelic soul'],
          followed: true,
          obscurityHint: 45,
          spotifyUrl: 'https://open.spotify.com/artist/a1',
        },
      ],
      savedAlbums: [
        {
          id: 'alb1',
          uri: 'spotify:album:alb1',
          name: 'A LA SALA',
          artistId: 'a1',
          artistName: 'Khruangbin',
          releaseYear: 2024,
          totalTracks: 12,
          saved: true,
          genres: [],
          spotifyUrl: 'https://open.spotify.com/album/alb1',
        },
      ],
    });

    const putUrls = calls.filter((c) => c.method === 'PUT').map((c) => decodeURIComponent(c.url));
    expect(putUrls.some((u) => u.includes('spotify:track:t1'))).toBe(true);
    expect(putUrls.some((u) => u.includes('spotify:show:sh1'))).toBe(true);
    expect(putUrls.some((u) => u.includes('spotify:artist:a1'))).toBe(true);
    expect(putUrls.some((u) => u.includes('spotify:album:alb1'))).toBe(true);
    expect(putUrls.some((u) => u.includes('spotify:playlist:pl1'))).toBe(true);
  });

  it('generates valid RFC 7636 PKCE S256 authorize URLs with canonical redirect URI', async () => {
    const challenge = await generateCodeChallengeS256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');

    const auth = await buildPkceAuthorizeUrl('my_client_id_123');
    expect(auth.url).toContain('code_challenge_method=S256');
    expect(auth.url).toContain('client_id=my_client_id_123');
    expect(auth.url).toContain('user-read-playback-position');
    expect(auth.url).not.toContain('localhost');
  });

  it('maps live podcast resume_point progress from saved episodes and followed shows, and detects missing resume_point scope', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/me/shows')) {
        return mockJsonResponse({
          items: [
            {
              added_at: '2025-01-10T00:00:00Z',
              show: {
                id: 'sh_99pi',
                uri: 'spotify:show:sh_99pi',
                name: '99% Invisible',
                publisher: 'SiriusXM',
                description: 'Design stories',
                total_episodes: 550,
                images: [{ url: 'https://i.scdn.co/image/show_99pi' }],
              },
            },
          ],
          next: null,
        });
      }
      if (url.includes('/me/episodes')) {
        return mockJsonResponse({
          items: [
            {
              added_at: '2026-12-10T10:00:00Z',
              episode: {
                id: 'ep_saved_1',
                uri: 'spotify:episode:ep_saved_1',
                name: 'Acoustic Tiles',
                duration_ms: 2_400_000, // 40m
                release_date: '2026-12-08',
                resume_point: { fully_played: true, resume_position_ms: 0 },
                show: { id: 'sh_99pi', name: '99% Invisible', publisher: 'SiriusXM' },
              },
            },
            {
              added_at: '2026-12-12T10:00:00Z',
              episode: {
                id: 'ep_unplayed',
                uri: 'spotify:episode:ep_unplayed',
                name: 'Unplayed Queue Item',
                duration_ms: 1_800_000,
                release_date: '2026-12-11',
                resume_point: { fully_played: false, resume_position_ms: 0 },
                show: { id: 'sh_99pi', name: '99% Invisible', publisher: 'SiriusXM' },
              },
            },
          ],
          next: null,
        });
      }
      if (url.includes('/shows/sh_99pi/episodes')) {
        return mockJsonResponse({
          items: [
            // Duplicate of saved episode with lower progress — dedupe must keep fullyPlayed version
            {
              id: 'ep_saved_1',
              uri: 'spotify:episode:ep_saved_1',
              name: 'Acoustic Tiles',
              duration_ms: 2_400_000,
              release_date: '2026-12-08',
              resume_point: { fully_played: false, resume_position_ms: 120_000 },
            },
            // Episode played directly from followed show (not saved in Your Episodes)
            {
              id: 'ep_show_2',
              uri: 'spotify:episode:ep_show_2',
              name: 'Sidewalk Markings',
              duration_ms: 1_800_000, // 30m
              release_date: '2026-12-15',
              resume_point: { fully_played: false, resume_position_ms: 1_200_000 }, // 20m played
            },
          ],
        });
      }
      if (url.includes('/me/player/recently-played')) {
        return mockJsonResponse({
          items: [
            {
              played_at: '2026-12-16T18:00:00Z',
              track: {
                id: 'rt_m1',
                uri: 'spotify:track:rt_m1',
                name: 'May Ninth',
                artists: [{ id: 'a1', name: 'Khruangbin' }],
                album: { id: 'alb1', name: 'A LA SALA', release_date: '2024-04-05', images: [] },
                duration_ms: 192_000,
              },
            },
          ],
        });
      }
      return mockJsonResponse({ items: [] });
    });

    const backend = new LiveSpotifyBackend('tok', fetchMock as unknown as typeof fetch);
    const followedShows = await backend.getFollowedShows();
    const savedEpisodes = await backend.getSavedEpisodes();
    const liveData = await backend.getLiveAnalyticsData(undefined, followedShows);

    expect(liveData.resumePointsAvailable).toBe(true);
    expect(liveData.showEpisodes?.length).toBe(2);

    const enrichedShows = enrichFollowedShowsFromEpisodes(followedShows, liveData.showEpisodes ?? []);
    expect(enrichedShows[0]?.lastReleaseDate).toBe('2026-12-15');
    expect(enrichedShows[0]?.avgEpisodeMin).toBe(35);

    const lib = {
      likedTracks: [],
      playlists: [],
      followedShows: enrichedShows,
      savedEpisodes,
      followedArtists: [],
      savedAlbums: [],
    };
    const streams = buildLiveAnalyticsStreams(liveData, lib);
    const podStreams = streams.filter((s) => s.contentType === 'podcast');
    expect(podStreams.length).toBe(2); // ep_saved_1 (40m) + ep_show_2 (20m); ep_unplayed ignored
    expect(podStreams.reduce((acc, s) => acc + s.msPlayed, 0)).toBe(3_600_000); // 60m total

    const summary = computeAnalytics(streams, lib, 'all', 'all', liveData, true);
    expect(summary.podcastMinutes).toBe(60);
    expect(summary.uniqueShows).toBe(1);
    expect(summary.topShows[0]?.name).toBe('99% Invisible');
    expect(summary.topShows[0]?.streams).toBe(2);
    expect(summary.topEpisodes.length).toBe(2);
    expect(summary.podcastAnalytics.completionFunnel[0]).toEqual({ stage: 'Started', count: 2, pct: 100 });
    expect(summary.podcastAnalytics.completionFunnel[3]).toEqual({ stage: 'Completed', count: 1, pct: 50 });

    // Verify missing resume_point scope detection and honest 0-podcast funnel
    const noScopeFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/shows/sh_99pi/episodes')) {
        return mockJsonResponse({
          items: [
            {
              id: 'ep_noscope',
              uri: 'spotify:episode:ep_noscope',
              name: 'No Scope Episode',
              duration_ms: 1_800_000,
              release_date: '2026-12-15',
            },
          ],
        });
      }
      return mockJsonResponse({ items: [] });
    });
    const noScopeBackend = new LiveSpotifyBackend('tok_old', noScopeFetch as unknown as typeof fetch);
    const noScopeLive = await noScopeBackend.getLiveAnalyticsData(undefined, followedShows);
    expect(noScopeLive.resumePointsAvailable).toBe(false);

    const noPodLib = { ...lib, savedEpisodes: [] };
    const noPodStreams = buildLiveAnalyticsStreams(noScopeLive, noPodLib);
    expect(noPodStreams.filter((s) => s.contentType === 'podcast').length).toBe(0);

    const noPodSummary = computeAnalytics(noPodStreams, noPodLib, 'all', 'all', noScopeLive, true);
    expect(noPodSummary.podcastMinutes).toBe(0);
    expect(noPodSummary.podcastAnalytics.completionFunnel[0]).toEqual({ stage: 'Started', count: 0, pct: 0 });
    expect(noPodSummary.podcastAnalytics.weeklyPodcastHours).toBe(0);
  });
});
