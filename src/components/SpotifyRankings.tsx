import { dateRangeToSpotifyTimeRange, getLiveRangeLabel } from '../data/liveAnalytics';
import { useSoundcheck } from '../store/SoundcheckContext';
import type { Artist, LiveRankings, Track } from '../types/domain';
import { SleeveArt } from './SleeveArt';
import { SpotifyLink } from './SpotifyLink';

function RankingList({ title, items }: { title: string; items: Track[] | Artist[] }) {
  const { restoring, openEntity } = useSoundcheck();
  const Heading = restoring ? 'h2' : 'h3';
  return (
    <div className="card stack-sm">
      <Heading className="card-title">{title}</Heading>
      <ol className="data-list" aria-label={title}>
        {items.slice(0, 5).map((item, i) => (
          <li className="data-row" key={item.uri}>
            <div className="row min-w-0">
              <span className="rank-num" aria-hidden="true">{i + 1}</span>
              <SleeveArt seed={item.id} label={item.name} imageUrl={item.imageUrl} size={40} />
              <div className="min-w-0">
                {restoring ? <div className="truncate" title={item.name}>{item.name}</div> :
                  <button type="button" className="entity-link truncate" title={item.name}
                    onClick={() => openEntity({ type: 'artistNames' in item ? 'track' : 'artist', id: item.id })}>
                    {item.name}
                  </button>}
                {'artistNames' in item && <div className="truncate text-xs muted">{item.artistNames.join(', ')}</div>}
              </div>
            </div>
            <SpotifyLink uri={item.uri} title={item.name} />
          </li>
        ))}
      </ol>
      {!items.length && <p className="text-sm muted">No rankings available for this period. Try another range.</p>}
    </div>
  );
}

export function SpotifyRankings({ rankings }: { rankings: LiveRankings }) {
  const { dateRange, setDateRange, restoring } = useSoundcheck();
  const range = dateRangeToSpotifyTimeRange(dateRange);
  const Heading = restoring ? 'h1' : 'h2';
  return (
    <section className="stack-md spotify-rankings" aria-labelledby="spotify-rankings" data-testid="spotify-rankings">
      <div className="row-between row-wrap">
        <div>
          <Heading id="spotify-rankings" className="card-title">Your Spotify rankings</Heading>
          <p className="card-subtitle">{restoring
            ? 'Explore your top music while the rest of your library loads.'
            : 'Spotify ranks your favourites for each period. Exact play counts are unavailable.'}</p>
        </div>
        <div className="tabs" role="group" aria-label="Spotify ranking period">
          {(['30d', '6m', 'all'] as const).map(key => {
            const active = dateRangeToSpotifyTimeRange(key) === range;
            return <button key={key} type="button" className={active ? 'tab-btn active' : 'tab-btn'}
              aria-pressed={active} onClick={() => setDateRange(key)}>{getLiveRangeLabel(key)}</button>;
          })}
        </div>
      </div>
      <div className="grid-2">
        <RankingList title="Top tracks" items={rankings.topTracks[range]} />
        <RankingList title="Top artists" items={rankings.topArtists[range]} />
      </div>
    </section>
  );
}
