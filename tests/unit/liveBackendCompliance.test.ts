import { describe, expect, it, vi } from 'vitest';
import { LiveSpotifyBackend, SpotifyApiError } from '../../src/data/liveBackend';
import { buildPkceAuthorizeUrl, generateCodeChallengeS256 } from '../../src/data/auth';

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
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? 'GET' });
      if (url.endsWith('/me/playlists') && init?.method === 'POST') {
        return mockJsonResponse({ id: 'pl_99', name: 'New Mix', public: false });
      }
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
    expect(calls[0]?.url).toContain('/v1/me/playlists');
    expect(calls[0]?.url).not.toContain('/users/');
    expect(calls[1]?.url).toContain('/v1/playlists/pl_99/items?additional_types=track,episode');
  });

  it('caps search at limit=10, reads immutable account_id on /me, and safely handles 204 No Content on /me/player', async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/me')) {
        return mockJsonResponse({ account_id: 'immutable_acc_2026', id: 'legacy_id', display_name: 'Brett' });
      }
      if (url.includes('/me/player')) {
        return new Response(null, { status: 204 });
      }
      return mockJsonResponse({ tracks: { items: [] }, episodes: { items: [] } });
    });

    const backend = new LiveSpotifyBackend('tok', fetchMock as unknown as typeof fetch);
    const prof = await backend.getProfile();
    expect(prof.accountId).toBe('immutable_acc_2026');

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

  it('generates valid RFC 7636 PKCE S256 authorize URLs with canonical redirect URI', async () => {
    const challenge = await generateCodeChallengeS256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');

    const auth = await buildPkceAuthorizeUrl('my_client_id_123');
    expect(auth.url).toContain('code_challenge_method=S256');
    expect(auth.url).toContain('client_id=my_client_id_123');
    expect(auth.url).not.toContain('localhost');
  });
});
