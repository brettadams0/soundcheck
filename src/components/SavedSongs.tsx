import { useMemo, useState } from 'react';
import type { Track } from '../types/domain';
import { SpotifyLink } from './SpotifyLink';
import { useSoundcheck } from '../store/SoundcheckContext';
import { SleeveArt } from './SleeveArt';

const pageSize = 5;

export function SavedSongs({ tracks }: { tracks: Track[] }) {
  const { openEntity } = useSoundcheck();
  const [selection, setSelection] = useState('');
  const [offset, setOffset] = useState(0);
  const groups = useMemo(() => {
    const byYear = new Map<string, Track[]>();
    for (const track of tracks) {
      const date = track.addedAt && new Date(track.addedAt);
      const key = date && Number.isFinite(date.valueOf()) ? String(date.getUTCFullYear()) : 'Unknown date';
      const group = byYear.get(key) ?? [];
      group.push(track);
      byYear.set(key, group);
    }
    return byYear;
  }, [tracks]);
  const years = [...groups.keys()].sort();
  const year = groups.has(selection) ? selection : years[0];
  if (!year) return null;
  const songs = groups.get(year)!;
  const start = offset < songs.length ? offset : 0;
  return (
    <section className="card stack-md" aria-labelledby="saved-songs" data-testid="saved-songs">
      <div className="row-between row-wrap">
        <div>
          <h2 className="card-title" id="saved-songs">Liked Songs by year</h2>
          <p className="card-subtitle">Browse by the year you saved each song on Spotify (UTC). Soundcheck loads up to 2,000 likes.</p>
        </div>
        <label className="row text-sm">Year saved
          <select className="select" style={{ width: 'auto' }} value={year}
            onChange={event => { setSelection(event.target.value); setOffset(0); }}>
            {years.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>
      <div className="data-list">
        {songs.slice(start, start + pageSize).map(track => (
          <div className="data-row" key={track.uri}>
            <div className="row min-w-0">
              <SleeveArt seed={track.id} label={track.name} imageUrl={track.imageUrl} size={40} />
              <div className="min-w-0">
                <button type="button" className="entity-link truncate" style={{ maxWidth: '100%' }} title={track.name}
                  onClick={() => openEntity({ type: 'track', id: track.id })}>{track.name}</button>
                <div className="truncate text-xs muted">{track.artistNames.join(', ')}</div>
              </div>
            </div>
            <SpotifyLink uri={track.uri} title={track.name} />
          </div>
        ))}
      </div>
      {songs.length > pageSize && <div className="row-between row-wrap">
        <button className="btn btn-sm" disabled={!start} onClick={() => setOffset(start - pageSize)}>Previous</button>
        <span className="text-sm muted" role="status">{start + 1}–{Math.min(start + pageSize, songs.length)} of {songs.length}</span>
        <button className="btn btn-sm" disabled={start + pageSize >= songs.length} onClick={() => setOffset(start + pageSize)}>Next</button>
      </div>}
    </section>
  );
}
