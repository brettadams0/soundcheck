import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveSpotifyBackend } from '../../src/data/liveBackend';

type Reply = 'ok' | 'lost' | 'lost-before' | number;
const track = (n: number) => 'spotify:track:' + n;
const range = (n: number) => Array.from({ length: n }, (_, i) => track(i));

/** A small Spotify. `replies` says what happens to each write in turn: "lost" applies it, then drops the reply. */
function fakeSpotify(items: string[], saved: string[] = []) {
  const state = { items: [...items], saved: new Set(saved), replies: [] as Reply[], writes: 0 };
  const apply = (url: URL, init: RequestInit) => {
    if (url.pathname.endsWith('/me/library')) {
      for (const uri of url.searchParams.get('uris')!.split(',')) {
        if (init.method === 'DELETE') state.saved.delete(uri);
        else state.saved.add(uri);
      }
      return;
    }
    const body = JSON.parse(String(init.body)) as {
      uris?: string[]; range_start: number; insert_before: number; range_length?: number;
    };
    if (init.method === 'POST') state.items.push(...body.uris!);
    else if (body.uris) state.items = body.uris;
    else {
      const length = body.range_length ?? 1;
      const moved = state.items.splice(body.range_start, length);
      state.items.splice(body.insert_before > body.range_start ? body.insert_before - length : body.insert_before, 0, ...moved);
    }
  };
  const backend = new LiveSpotifyBackend('test', async (input, init = {}) => {
    const url = new URL(String(input));
    if (init.method && init.method !== 'GET') {
      state.writes++;
      const reply = state.replies.shift() ?? 'ok';
      if (typeof reply === 'number' && reply < 500) {
        return new Response('', { status: reply, headers: { 'Retry-After': '0' } });
      }
      if (reply === 'lost-before') throw new TypeError('Failed to fetch');
      apply(url, init);
      if (reply === 'lost') throw new TypeError('Failed to fetch');
      return typeof reply === 'number' ? new Response('', { status: reply }) : Response.json({});
    }
    if (url.pathname.endsWith('/me')) return Response.json({ id: 'owner' });
    if (url.pathname.endsWith('/me/playlists')) {
      return Response.json({ items: [{ id: 'own', owner: { id: 'owner' } }] });
    }
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? 100);
    return Response.json({
      total: state.items.length,
      items: state.items.slice(offset, offset + limit).map(uri => ({ item: { uri, name: uri, type: 'track' } })),
      next: offset + limit < state.items.length
        ? `https://api.spotify.com/v1/playlists/own/items?limit=${limit}&offset=${offset + limit}` : null,
    });
  });
  const ready = async () => {
    await backend.getProfile();
    await backend.getPlaylists();
    await backend.getPlaylistItems('own');
  };
  return { state, backend, ready };
}

afterEach(() => { vi.useRealTimers(); });

describe('live edits that stop part way', () => {
  it.each(['removeTracks', 'removeSavedAlbums', 'unfollowArtists', 'unfollowShows', 'removeSavedEpisodes'] as const)(
    '%s can undo a batch that reached Spotify although the reply failed', async method => {
      const uris = range(90);
      const { state, backend } = fakeSpotify([], uris);
      state.replies = ['ok', 504];
      const journal = backend.beginChanges();
      await expect(backend[method](uris)).rejects.toThrow();
      backend.endChanges();
      expect(journal.unconfirmedRemovedUris).toEqual(uris.slice(40, 80));
      expect(state.saved.size).toBe(10);
      await backend.undoChanges(journal);
      expect([...state.saved].sort()).toEqual([...uris].sort());
    });

  it('does not record a batch that Spotify refused', async () => {
    const uris = range(90);
    const { state, backend } = fakeSpotify([], uris);
    state.replies = ['ok', 403];
    const journal = backend.beginChanges();
    await expect(backend.removeTracks(uris)).rejects.toThrow(/403/);
    expect(journal.removedUris).toEqual(uris.slice(0, 40));
  });

  it.each([
    { name: 'append, applied', replies: ['ok', 'lost'] as Reply[] },
    { name: 'append, not applied', replies: ['ok', 'lost-before'] as Reply[] },
    { name: 'replace, applied', replies: ['lost'] as Reply[] },
    { name: 'replace, not applied', replies: ['lost-before'] as Reply[] },
  ])('undoes a playlist rewrite after a lost reply: $name', async ({ replies }) => {
    const before = range(250);
    const { state, backend, ready } = fakeSpotify(before);
    await ready();
    state.replies = [...replies];
    const journal = backend.beginChanges();
    await expect(backend.replacePlaylistItems('own', [...before].reverse())).rejects.toThrow();
    backend.endChanges();
    await backend.undoChanges(journal);
    expect(state.items).toEqual(before);
  });

  it.each(['lost', 'lost-before'] as const)('undoes a move after a lost reply: %s', async reply => {
    const before = range(5);
    const { state, backend, ready } = fakeSpotify(before);
    await ready();
    state.replies = [reply];
    const journal = backend.beginChanges();
    await expect(backend.reorderPlaylistItems('own', 0, 4)).rejects.toThrow();
    backend.endChanges();
    await backend.undoChanges(journal);
    expect(state.items).toEqual(before);
  });

  it('still refuses to undo over a change made elsewhere after a lost reply', async () => {
    const { state, backend, ready } = fakeSpotify(range(5));
    await ready();
    state.replies = ['lost'];
    const journal = backend.beginChanges();
    await expect(backend.replacePlaylistItems('own', range(2))).rejects.toThrow();
    backend.endChanges();
    state.items.push('spotify:track:external');
    await expect(backend.undoChanges(journal)).rejects.toThrow(/changed/);
  });

  it.each([
    { replies: ['ok', 502] as Reply[] },
    { replies: ['lost'] as Reply[] },
    { replies: ['ok', 'ok', 'lost'] as Reply[] },
  ])('can retry an undo that stopped part way: $replies', async ({ replies }) => {
    const before = range(350);
    const { state, backend, ready } = fakeSpotify(before);
    await ready();
    const journal = backend.beginChanges();
    await backend.replacePlaylistItems('own', range(3));
    backend.endChanges();
    state.replies = [...replies];
    await expect(backend.undoChanges(journal)).rejects.toThrow();
    // History is stored between sessions, so the retry must work from a copy.
    await backend.undoChanges(structuredClone(journal));
    expect(state.items).toEqual(before);
  });

  it('names the playlist to look for when the creation reply is lost', async () => {
    const { state, backend, ready } = fakeSpotify([]);
    await ready();
    state.replies = ['lost-before'];
    await expect(backend.createPlaylist({ name: 'Mix' })).rejects.toThrow(/empty playlist named "Soundcheck"/);
  });
});

describe('rate limits', () => {
  const limited = (headers: Record<string, string>, failures = 1) => {
    let calls = 0;
    const backend = new LiveSpotifyBackend('test', async () => ++calls <= failures
      ? new Response('slow down', { status: 429, headers })
      : Response.json({ items: [] }));
    return { backend, calls: () => calls };
  };

  it.each([
    { name: 'no header', headers: {} as Record<string, string> },
    { name: 'an unreadable header', headers: { 'Retry-After': 'soon' } as Record<string, string> },
  ])('backs off 1 s, then 2 s, with $name', async ({ headers }) => {
    vi.useFakeTimers();
    const { backend, calls } = limited(headers, 2);
    const read = backend.getRecentlyPlayed();
    await vi.advanceTimersByTimeAsync(900);
    expect(calls()).toBe(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(calls()).toBe(2);
    await vi.advanceTimersByTimeAsync(1700);
    expect(calls()).toBe(2);
    await vi.advanceTimersByTimeAsync(300);
    await expect(read).resolves.toEqual([]);
  });

  it('stops instead of waiting minutes', async () => {
    const { backend, calls } = limited({ 'Retry-After': '120' });
    await expect(backend.getRecentlyPlayed()).rejects.toThrow(/120 seconds/);
    expect(calls()).toBe(1);
  });

  it('repeats a rate-limited write once it is allowed, and records it once', async () => {
    const uris = range(3);
    const { state, backend } = fakeSpotify([], uris);
    state.replies = [429, 'ok'];
    const journal = backend.beginChanges();
    await backend.removeTracks(uris);
    expect(state.writes).toBe(2);
    expect(journal.removedUris).toEqual(uris);
  });
});
