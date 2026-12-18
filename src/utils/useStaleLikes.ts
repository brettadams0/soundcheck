import { useMemo } from 'react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { musicCoverage, findStaleLikedTracks } from '../engines/managementEngine';

export function useStaleLikes(months: number) {
  const { streams, library, dataMode, liveAnalyticsScope } = useSoundcheck();
  return useMemo(() => {
    const blocked = (note: string) => ({ candidates: [], note });
    if (dataMode === 'live' && liveAnalyticsScope === 'live_api') {
      return blocked('Spotify only returns the last 50 music plays. Upload Extended Streaming History in Data to check older likes.');
    }
    if (!library.likedTracks.length) {
      return blocked('No liked songs in this library. Sign in to Spotify and import Extended Streaming History to check your likes.');
    }
    if (!library.likedTracks.some(t => t.addedAt)) {
      return blocked('This export has no dates for saved songs. Connect Spotify to check when you liked them.');
    }
    const coverage = musicCoverage(streams);
    const source = 'Imported history';
    if (coverage.months < months) {
      return blocked(source + ' covers less than ' + months + ' months of music. Choose a shorter window or import more history.');
    }
    if (dataMode === 'live') {
      const identified = streams.filter(e => /^spotify:track:[a-zA-Z0-9]{22}$/.test(e.uri));
      const verified = musicCoverage(identified);
      if (verified.months < months || Date.now() - verified.latest > 30 * 86_400_000) {
        return blocked('Use a recent Extended Streaming History export with Spotify track IDs covering the entire window.');
      }
      const likes = new Set(library.likedTracks.map(track => track.uri));
      if (!identified.some(event => likes.has(event.uri))) {
        return blocked('No liked songs match this archive. Check that the export belongs to this account.');
      }
    }
    const through = new Date(coverage.latest).toLocaleDateString();
    return {
      candidates: findStaleLikedTracks(library.likedTracks, streams, months, 6),
      note: source + ' through ' + through + '. Only songs saved at least six months ago are checked. Missing plays can affect results.',
    };
  }, [streams, library.likedTracks, months, dataMode, liveAnalyticsScope]);
}
