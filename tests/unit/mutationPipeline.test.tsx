import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DryRunModal } from '../../src/components/DryRunModal';
import { ActionHistoryDrawer } from '../../src/components/ActionHistoryDrawer';
import * as auth from '../../src/data/auth';
import { soundcheckDb } from '../../src/data/db';
import { DemoLocalBackend } from '../../src/data/demoBackend';
import { SoundcheckProvider, useSoundcheck } from '../../src/store/SoundcheckContext';
import type { DryRunPlan, LibrarySnapshot } from '../../src/types/domain';

let app: ReturnType<typeof useSoundcheck>;
const Probe = () => {
  app = useSoundcheck();
  return null;
};

const plan = (count: number, prefix: string): DryRunPlan => ({
  actionType: 'remove_tracks', title: prefix, summary: '', targetName: 'Likes', warnings: [],
  diffs: Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, op: 'remove' as const, label: `${prefix} ${i}`, detail: '' })),
});

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

async function openPractice() {
  render(<SoundcheckProvider><Probe /><DryRunModal /></SoundcheckProvider>);
  await waitFor(() => expect(app.restoring).toBe(false));
  await act(async () => { await app.switchDataMode('sample'); });
  await waitFor(() => expect(app.library.likedTracks.length).toBeGreaterThan(1));
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('preview, edit and undo', () => {
  beforeEach(openPractice);
  it('starts every preview on its first page', () => {
    act(() => app.requestMutation(plan(90, 'Long'), async () => {}));
    fireEvent.click(screen.getByText('Next'));
    fireEvent.click(screen.getByText('Next'));
    expect(screen.getByText(/Long 89/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('dry-run-cancel'));

    act(() => app.requestMutation(plan(2, 'Short'), async () => {}));
    expect(screen.getByText(/Short 0/)).toBeInTheDocument();
  });

  it('changes nothing until the preview is confirmed', () => {
    let ran = false;
    act(() => app.requestMutation(plan(1, 'Edit'), async () => { ran = true; }));
    fireEvent.click(screen.getByLabelText('Cancel preview'));
    expect(ran).toBe(false);
    expect(app.actionHistory).toEqual([]);
  });

  it('puts a local library back when an edit fails half way', async () => {
    const before = app.library.likedTracks.map(t => t.uri);
    act(() => app.requestMutation(plan(1, 'Edit'), async backend => {
      await backend.removeTracks([before[0]!]);
      throw new Error('Second step failed');
    }));
    await act(async () => { fireEvent.click(screen.getByTestId('dry-run-confirm')); });
    await waitFor(() => expect(app.toasts.at(-1)?.text).toBe('Second step failed'));
    expect(app.actionHistory).toEqual([]);

    // The next edit must start from the library that is on screen.
    act(() => app.requestMutation(plan(1, 'Edit 2'), async backend => { await backend.removeTracks([before[1]!]); }));
    await act(async () => { fireEvent.click(screen.getByTestId('dry-run-confirm')); });
    await waitFor(() => expect(app.actionHistory).toHaveLength(1));
    expect(app.library.likedTracks.map(t => t.uri)).toEqual(before.filter((_, i) => i !== 1));

    await act(async () => { await app.undoAction(app.actionHistory[0]!.id); });
    expect(app.library.likedTracks.map(t => t.uri)).toEqual(before);
  });
});

it.each([
  { lostReply: false, message: /"Big playlist" now contains 100 items.*Undo restores/i },
  { lostReply: true, message: /"Big playlist".*item count is uncertain.*Undo restores/i },
])('explains a stopped playlist rewrite (lost reply: $lostReply)', async ({ lostReply, message }) => {
  vi.spyOn(soundcheckDb, 'loadActionHistory').mockResolvedValue([]);
  vi.spyOn(auth, 'handleOAuthCallbackIfPresent').mockResolvedValue({
    status: 'connected', accessToken: 'fixture', clientId: 'fixture', expiresAt: Date.now() + 3_600_000,
  });
  const original = Array.from({ length: 400 }, (_, i) => `spotify:track:${i}`);
  let items = original;
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    if (path.endsWith('/me')) return Response.json({ id: 'owner' });
    if (path.endsWith('/me/playlists')) return Response.json({
      items: [{ id: 'own', name: 'Big playlist', owner: { id: 'owner' }, items: { total: items.length } }],
    });
    if (!path.endsWith('/playlists/own/items')) return Response.json({ items: [] });
    if (init?.method === 'PUT') {
      items = JSON.parse(String(init.body)).uris as string[];
      return Response.json({});
    }
    if (init?.method === 'POST') {
      if (!lostReply) return new Response('', { status: 403 });
      items = [...items, ...(JSON.parse(String(init.body)).uris as string[])];
      throw new TypeError('Network error');
    }
    return Response.json({ total: items.length, items: items.map(uri => ({ item: { uri, name: uri } })) });
  });
  render(<SoundcheckProvider><Probe /><DryRunModal /><ActionHistoryDrawer /></SoundcheckProvider>);
  await waitFor(() => expect(app.dataMode).toBe('live'));
  await waitFor(() => expect(app.isSyncingLive).toBe(false));
  await act(async () => { await app.loadPlaylistItems('own'); });
  const edit = { ...plan(1, 'Deduplicate'), actionType: 'dedupe_playlist', targetName: 'Big playlist' };
  act(() => app.requestMutation(edit, backend => backend.replacePlaylistItems('own', original.slice(1))));
  expect.soft(screen.queryByText(/interrupted rewrite can leave the playlist shorter/i)).toBeInTheDocument();
  await act(async () => { fireEvent.click(screen.getByTestId('dry-run-confirm')); });
  await waitFor(() => expect(app.toasts.at(-1)?.text).toMatch(message));
  act(() => app.setHistoryOpen(true));
  expect(screen.getByText('1 playlist edited')).toBeInTheDocument();
  expect(screen.getByText(message)).toBeInTheDocument();
});

it('keeps the date each song was added when a local playlist is reordered', async () => {
  const item = (uid: string, uri: string, addedAt: string) => ({ uid, uri, addedAt, itemType: 'track' as const, addedBy: 'friend' });
  const library: LibrarySnapshot = {
    likedTracks: [], savedAlbums: [], savedEpisodes: [], followedArtists: [], followedShows: [],
    playlists: [{
      id: 'p', uri: 'spotify:playlist:p', name: 'P', description: '', ownerId: 'me', ownerName: 'Me', collaborative: false,
      isPublic: false, readOnly: false, snapshotId: '1', spotifyUrl: '',
      items: [item('1', 'spotify:track:a', '2020-01-01'), item('2', 'spotify:track:b', '2021-01-01'), item('3', 'spotify:track:a', '2022-01-01')],
    }],
  };
  const backend = new DemoLocalBackend({ accountId: 'me', displayName: 'Me', externalUrl: '' }, library);
  await backend.replacePlaylistItems('p', ['spotify:track:b', 'spotify:track:a', 'spotify:track:a']);
  const { items } = backend.captureSnapshot().playlists[0]!;
  expect(items.map(i => [i.uid, i.addedAt, i.addedBy])).toEqual([
    ['2', '2021-01-01', 'friend'], ['1', '2020-01-01', 'friend'], ['3', '2022-01-01', 'friend'],
  ]);
});
