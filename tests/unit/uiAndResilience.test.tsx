import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { computeTasteCompatibility, decodeTasteCode, encodeTasteCode } from '../../src/utils/tasteCode';
import { VirtualList } from '../../src/components/VirtualList';
import { onKeyboardActivate } from '../../src/utils/keyboard';
import { buildDemoDataset } from '../../src/data/demoSeed';
import { computeEntityStats } from '../../src/engines/analyticsEngine';

function makeCode(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `SC1-${b64}`;
}

describe('Taste Code Resilience & Validation', () => {
  it('defaults missing topShows safely and clamps out-of-range sonic scores', () => {
    const code = makeCode({
      v: 1,
      name: 'Alex',
      topArtists: ['Khruangbin'],
      topGenres: ['Psychedelic Soul'],
      sonic: [-20, 150, 50, 60, 70, 80],
    });
    const decoded = decodeTasteCode(code);
    expect(decoded).not.toBeNull();
    expect(decoded?.topShows).toEqual([]);
    expect(decoded?.sonic).toEqual([0, 100, 50, 60, 70, 80]);

    const other = decodeTasteCode(
      encodeTasteCode({
        v: 1,
        name: 'Sam',
        chronotype: 'Night Owl',
        persona: 'Archivist',
        musicSharePct: 80,
        obscurityScore: 60,
        topArtists: ['Khruangbin'],
        topGenres: ['Psychedelic Soul'],
        topShows: ['99% Invisible'],
        sonic: [50, 50, 50, 50, 50, 50],
      }),
    )!;
    expect(() => computeTasteCompatibility(other, decoded!)).not.toThrow();
  });

  it('rejects malformed payloads with non-string arrays, non-numeric sonic values, or blank names', () => {
    expect(
      decodeTasteCode(
        makeCode({
          v: 1,
          name: '   ',
          topArtists: ['Khruangbin'],
          topGenres: ['Jazz'],
          sonic: [50, 50, 50, 50, 50, 50],
        }),
      ),
    ).toBeNull();

    expect(
      decodeTasteCode(
        makeCode({
          v: 1,
          name: 'BadArrays',
          topArtists: [123],
          topGenres: ['Jazz'],
          sonic: [50, 50, 50, 50, 50, 50],
        }),
      ),
    ).toBeNull();

    expect(
      decodeTasteCode(
        makeCode({
          v: 1,
          name: 'BadShows',
          topArtists: ['Khruangbin'],
          topGenres: ['Jazz'],
          topShows: 'not-an-array',
          sonic: [50, 50, 50, 50, 50, 50],
        }),
      ),
    ).toBeNull();

    expect(
      decodeTasteCode(
        makeCode({
          v: 1,
          name: 'BadSonic',
          topArtists: ['Khruangbin'],
          topGenres: ['Jazz'],
          sonic: [50, 'NaN', 50, 50, 50, 50],
        }),
      ),
    ).toBeNull();
  });
});

describe('VirtualList Scroll Reset & Empty State', () => {
  it('resets scroll offset when items shrink so filtered results never render blank', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ id: `id_${i}`, label: `Row ${i}` }));
    const { rerender } = render(
      <VirtualList
        items={many}
        rowHeight={50}
        height={250}
        getKey={(item) => item.id}
        renderRow={(item) => <div>{item.label}</div>}
      />,
    );

    const scroller = screen.getByRole('region', { name: /virtualized listening log/i });
    Object.defineProperty(scroller, 'scrollTop', { value: 4000, writable: true });
    fireEvent.scroll(scroller);

    // Now filter down to 2 items — previously this rendered blank because scrollTop remained 4000
    const few = [
      { id: 'match_1', label: 'Filtered Track Alpha' },
      { id: 'match_2', label: 'Filtered Track Beta' },
    ];
    rerender(
      <VirtualList
        items={few}
        rowHeight={50}
        height={250}
        getKey={(item) => item.id}
        renderRow={(item) => <div>{item.label}</div>}
      />,
    );

    expect(screen.getByText('Filtered Track Alpha')).toBeInTheDocument();
    expect(screen.getByText('Filtered Track Beta')).toBeInTheDocument();
  });

  it('renders a clear empty state when zero items match', () => {
    render(
      <VirtualList
        items={[]}
        rowHeight={50}
        height={250}
        emptyMessage="No listening events matched."
        getKey={(_, i) => String(i)}
        renderRow={() => null}
      />,
    );
    expect(screen.getByText('No listening events matched.')).toBeInTheDocument();
  });
});

describe('Keyboard Activation Helper & Entity Duration Metadata', () => {
  it('activates on Enter/Space only when triggered directly on the row element', () => {
    const onActivate = vi.fn();
    render(
      <div role="button" tabIndex={0} data-testid="row" onKeyDown={onKeyboardActivate(onActivate)}>
        <button type="button" data-testid="nested">
          Nested
        </button>
      </div>,
    );

    fireEvent.keyDown(screen.getByTestId('row'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByTestId('row'), { key: ' ' });
    expect(onActivate).toHaveBeenCalledTimes(2);

    // Key events on nested button must NOT trigger row activation
    fireEvent.keyDown(screen.getByTestId('nested'), { key: 'Enter' });
    expect(onActivate).toHaveBeenCalledTimes(2);
  });

  it('returns real durationMs in computeEntityStats for tracks and episodes', () => {
    const demo = buildDemoDataset();
    const track = demo.library.likedTracks[0]!;
    const episode = demo.library.savedEpisodes[0]!;

    const trackStats = computeEntityStats({ type: 'track', id: track.id }, demo.streams, demo.library);
    const epStats = computeEntityStats({ type: 'episode', id: episode.id }, demo.streams, demo.library);

    expect(trackStats.durationMs).toBe(track.durationMs);
    expect(epStats.durationMs).toBe(episode.durationMs);
  });
});
