import { formatMinutesHuman } from '../utils/format';
import type { TasteCodePayload, UserProfile } from '../types/domain';
import type { AnalyticsSummary } from './analyticsEngine';

export interface AudioPersona {
  archetype: string;
  tagline: string;
  dnaTraits: string[];
  receipts: { label: string; value: string; note: string }[];
  friendlyCritique: string;
  tasteCodePayload: TasteCodePayload;
}

export function buildAudioPersona(
  analytics: AnalyticsSummary,
  profile: UserProfile,
): AudioPersona {
  const topGenre = analytics.topGenres[0]?.name ?? 'No genre data';
  const topArtist = analytics.topArtists[0]?.name ?? 'Your Favorite Artist';
  const topShow = analytics.topShows[0]?.name ?? 'Your Top Podcast';

  let archetype = 'The Analog Archivist';
  let tagline = 'A few familiar names keep finding their way back onto the turntable.';

  if (!analytics.totalStreams) {
    archetype = 'No listening sample';
    tagline = 'Try a different period or import your listening history.';
  } else if (analytics.podcastSharePct >= 35 && analytics.obscurityIndex >= 50) {
    archetype = 'The Double-Sided Selector';
    tagline = 'Podcasts on side A. A wide mix of artists on the flip side.';
  } else if (analytics.obscurityIndex >= 62) {
    archetype = 'The Sub-Surface Tape Collector';
    tagline = 'Your listening stretches well beyond the first five names on the sleeve.';
  } else if (analytics.sonicRadar.energy >= 72) {
    archetype = 'The Tempo-Locked Selector';
    tagline = 'Kinetic grooves, crisp transitions, and playlists built for forward motion.';
  } else if (analytics.podcastSharePct >= 45) {
    archetype = 'The Curious Feed Curator';
    tagline = 'Spoken stories take up a big slice of your listening time.';
  }

  const dnaTraits = [
    analytics.chronotype.label,
    `${analytics.musicSharePct}% Music / ${analytics.podcastSharePct}% Podcasts`,
    `${analytics.obscurityIndex}% beyond your top five`,
    analytics.listeningAge ? `Estimated listening age ${analytics.listeningAge}` : 'Release years unavailable',
    analytics.liveEstimate ? 'Recent estimates' : `${analytics.completionRatePct}% not skipped`,
  ];

  const receipts = [
    {
      label: 'Top artist',
      value: topArtist,
      note: analytics.liveEstimate ? 'Spotify ranking' : `${formatMinutesHuman(analytics.topArtists[0]?.minutes ?? 0)} across ${analytics.topArtists[0]?.streams ?? 0} plays`,
    },
    {
      label: 'Top podcast',
      value: topShow,
      note: analytics.liveEstimate ? 'Based on episode progress' : `${formatMinutesHuman(analytics.topShows[0]?.minutes ?? 0)} across ${analytics.topShows[0]?.streams ?? 0} plays`,
    },
    {
      label: 'Busiest hour',
      value: `${String(analytics.chronotype.peakHour).padStart(2, '0')}:00 UTC`,
      note: analytics.chronotype.summary,
    },
    {
      label: 'Longest Streak',
      value: `${analytics.streaks.longestDays} days`,
      note: `Current streak: ${analytics.streaks.currentDays} days; binge peak was ${analytics.streaks.bingeDay.minutes}m on ${analytics.streaks.bingeDay.date}.`,
    },
    {
      label: 'Top genre',
      value: topGenre,
      note: `Warmth ${analytics.sonicRadar.warmth}/100 · Depth ${analytics.sonicRadar.depth}/100 · Eclecticism ${analytics.sonicRadar.eclecticism}/100.`,
    },
    {
      label: 'Listening range',
      value: `${analytics.uniqueArtists} artists · ${analytics.uniqueShows} shows`,
      note: 'Distinct names in this period.',
    },
  ];

  const skippedCount = analytics.mostSkippedYetLiked.length;
  const friendlyCritique = !analytics.topArtists.length ? 'Explore another period or include music for an artist profile.' : analytics.liveEstimate ? `Your recent rotation leans toward ${topArtist}. The encore is up to you.` : `Liner Note Critique: You keep ${skippedCount} songs in Liked Songs that you skip like a hot stove, hoard ${analytics.podcastAnalytics.backlogHours} hours of saved podcasts as if a six-week flight is imminent, and somehow convince yourself ${topArtist} counts as "background music" at ${analytics.chronotype.peakHour}:00. Respectfully: impeccable taste, mildly chaotic shelf hygiene.`;

  const tasteCodePayload: TasteCodePayload = {
    v: 1,
    name: profile.displayName.replace(/\s*\(Demo Tape\)/, ''),
    chronotype: analytics.chronotype.label,
    persona: archetype,
    musicSharePct: analytics.musicSharePct,
    obscurityScore: analytics.obscurityIndex,
    topArtists: analytics.topArtists.slice(0, 6).map((a) => a.name),
    topGenres: analytics.topGenres.slice(0, 5).map((g) => g.name),
    topShows: analytics.topShows.slice(0, 4).map((s) => s.name),
    sonic: [
      analytics.sonicRadar.energy,
      analytics.sonicRadar.warmth,
      analytics.sonicRadar.tempoFeel,
      analytics.sonicRadar.acousticness,
      analytics.sonicRadar.depth,
      analytics.sonicRadar.eclecticism,
    ],
  };

  return {
    archetype,
    tagline,
    dnaTraits,
    receipts: receipts.filter(row => {
      if (analytics.liveEstimate && ['Longest Streak', 'Listening range'].includes(row.label)) return false;
      if (row.label === 'Busiest hour' && !analytics.polarClock.some(slot => slot.totalMin)) return false;
      if (row.label === 'Top podcast') return analytics.topShows.length > 0;
      if (row.label === 'Top artist') return analytics.topArtists.length > 0;
      if (row.label === 'Top genre') return analytics.topGenres.length > 0;
      return true;
    }),
    friendlyCritique,
    tasteCodePayload,
  };
}
