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
  const topGenre = analytics.topGenres[0]?.name ?? 'Indie';
  const topArtist = analytics.topArtists[0]?.name ?? 'Your Favorite Artist';
  const topShow = analytics.topShows[0]?.name ?? 'Your Top Podcast';

  let archetype = 'The Analog Archivist';
  let tagline = 'Warm textures, patient albums, and a curiously disciplined podcast feed.';

  if (analytics.podcastSharePct >= 35 && analytics.obscurityIndex >= 50) {
    archetype = 'The Midnight Crate Digger & Commute Essayist';
    tagline = 'Deep cuts after dark, long-form design & tech storytelling by daylight.';
  } else if (analytics.obscurityIndex >= 62) {
    archetype = 'The Sub-Surface Tape Collector';
    tagline = 'You treat mainstream charts as a polite suggestion and live three shelves deeper.';
  } else if (analytics.sonicRadar.energy >= 72) {
    archetype = 'The Tempo-Locked Selector';
    tagline = 'Kinetic grooves, crisp transitions, and playlists built for forward motion.';
  } else if (analytics.podcastSharePct >= 45) {
    archetype = 'The Curious Feed Curator';
    tagline = 'Your queue reads like a well-edited magazine with a killer vinyl intermission.';
  }

  const dnaTraits = [
    analytics.chronotype.label,
    `${analytics.musicSharePct}% Music / ${analytics.podcastSharePct}% Podcasts`,
    `Obscurity ${analytics.obscurityIndex}/100`,
    `Listening Age ${analytics.listeningAge}`,
    `${analytics.completionRatePct}% Completion`,
  ];

  const receipts = [
    {
      label: 'Anchor Artist',
      value: topArtist,
      note: `${Math.round(analytics.topArtists[0]?.minutes ?? 0)} mins logged (${analytics.topArtists[0]?.streams ?? 0} spins).`,
    },
    {
      label: 'Top Podcast Companion',
      value: topShow,
      note: `${Math.round(analytics.topShows[0]?.minutes ?? 0)} mins across ${analytics.topShows[0]?.streams ?? 0} listens.`,
    },
    {
      label: 'Chronotype Peak',
      value: `${String(analytics.chronotype.peakHour).padStart(2, '0')}:00 UTC`,
      note: analytics.chronotype.summary,
    },
    {
      label: 'Longest Streak',
      value: `${analytics.streaks.longestDays} days`,
      note: `Current streak: ${analytics.streaks.currentDays} days; binge peak was ${analytics.streaks.bingeDay.minutes}m on ${analytics.streaks.bingeDay.date}.`,
    },
    {
      label: 'Dominant Texture',
      value: topGenre,
      note: `Warmth ${analytics.sonicRadar.warmth}/100 · Depth ${analytics.sonicRadar.depth}/100 · Eclecticism ${analytics.sonicRadar.eclecticism}/100.`,
    },
    {
      label: 'Crate Depth & Era',
      value: `Age ${analytics.listeningAge} · ${analytics.obscurityIndex}/100`,
      note: `${analytics.uniqueArtists} artists & ${analytics.uniqueShows} shows logged (${analytics.discovery.discoveryRatePct}% discovery rate).`,
    },
  ];

  const skippedCount = analytics.mostSkippedYetLiked.length;
  const friendlyCritique = `Liner Note Critique: You keep ${skippedCount} songs in Liked Songs that you skip like a hot stove, hoard ${analytics.podcastAnalytics.backlogHours} hours of saved podcasts as if a six-week flight is imminent, and somehow convince yourself ${topArtist} counts as "background music" at ${analytics.chronotype.peakHour}:00. Respectfully: impeccable taste, mildly chaotic shelf hygiene.`;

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
    receipts,
    friendlyCritique,
    tasteCodePayload,
  };
}
