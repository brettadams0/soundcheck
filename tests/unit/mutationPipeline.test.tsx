import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DryRunModal } from '../../src/components/DryRunModal';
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

beforeEach(async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  render(<SoundcheckProvider><Probe /><DryRunModal /></SoundcheckProvider>);
  await waitFor(() => expect(app.restoring).toBe(false));
  await act(async () => { await app.switchDataMode('sample'); });
  await waitFor(() => expect(app.library.likedTracks.length).toBeGreaterThan(1));
});

afterEach(() => vi.restoreAllMocks());

describe('preview, edit and undo', () => {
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
