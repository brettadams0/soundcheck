import { useMemo } from 'react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { musicCoverage, findStaleLikedTracks } from '../engines/managementEngine';

export function useStaleLikes(months: number, enabled = true) {
  const { streams, library, dataMode, liveAnalyticsScope, liveAnalyticsData } = useSoundcheck();
  return useMemo(() => {
    const blocked = (note: string) => ({ candidates: [], note, blocked: true });
    if (!enabled) return blocked('');
    if (dataMode === 'live' && liveAnalyticsScope === 'live_api') {
      return blocked('Soundcheck checks up to 50 recent music plays. Older likes require Extended Streaming History to establish inactivity.');
    }
    if (!library.likedTracks.length) {
      return blocked('No liked songs in this library. Sign in to Spotify and import Extended Streaming History to check your likes.');
    }
    if (!library.likedTracks.some(t => t.addedAt)) {
      return blocked('This export has no dates for saved songs. Connect Spotify to check when you liked them.');
    }
    const coverage = musicCoverage(streams);
    const source = dataMode === 'sample' ? 'Practice history' : 'Imported history';
    if (coverage.months < months) {
      return blocked(source + ' covers less than ' + months + ' months of music. Choose a shorter window or import more history.');
    }
    let history = streams;
    let latest = coverage.latest;
    if (dataMode === 'live' || (dataMode === 'export' && library.likedTracks.some(t => /^spotify:track:[a-zA-Z0-9]{22}$/.test(t.uri)))) {
      // An ID matched by name proves that a song was played. It cannot prove that the others were not.
      const identified = streams.filter(e => !e.idFromName && /^spotify:track:[a-zA-Z0-9]{22}$/.test(e.uri));
      history = identified;
      const verified = musicCoverage(identified);
      latest = verified.latest;
      if (verified.months < months || (dataMode === 'live' && (Date.now() - latest > 30 * 86_400_000 || latest > Date.now()))) {
        return blocked('Use a recent Extended Streaming History export with Spotify track IDs covering the entire window.');
      }
      const likes = new Set(library.likedTracks.map(track => track.uri));
      if (dataMode === 'live' && !identified.some(event => event.msPlayed > 0 && likes.has(event.uri))) {
        return blocked('No liked songs match this archive. Check that the export belongs to this account.');
      }
    }
    const recent = dataMode === 'live' ? liveAnalyticsData?.recentlyPlayed : undefined;
    const through = new Date(latest).toLocaleDateString();
    const extra = dataMode === 'live'
      ? ' Spotify’s recent plays are excluded too. Plays since the export may be missing.'
      : ' Missing plays can affect results.';
    return {
      candidates: findStaleLikedTracks(history === streams ? library.likedTracks :
        library.likedTracks.filter(t => /^spotify:track:[a-zA-Z0-9]{22}$/.test(t.uri)), history, months, 6, recent, streams),
      blocked: false,
      note: source + ' through ' + through + '. Only songs saved at least six months ago are checked.' + extra,
    };
  }, [enabled, streams, library.likedTracks, months, dataMode, liveAnalyticsScope, liveAnalyticsData]);
}
