/**
 * Resilient Sonic / Mood & Obscurity Taxonomy (2026 Personal Tier Safe).
 * Never calls deprecated /audio-features, /audio-analysis, or assumes Artist.genres / popularity exist.
 */

export interface SonicVector {
  energy: number; // 0-100
  warmth: number; // 0-100
  tempoFeel: number; // 0-100
  acousticness: number; // 0-100
  depth: number; // 0-100
  eclecticism: number; // 0-100
}

const GENRE_SONIC_MAP: Record<string, [number, number, number, number, number]> = {
  'indie rock': [68, 66, 65, 42, 68],
  'indie folk': [38, 84, 46, 86, 78],
  'ambient': [22, 74, 28, 76, 88],
  'electronic': [78, 46, 80, 16, 66],
  'house': [84, 52, 86, 12, 54],
  'jazz': [46, 82, 54, 84, 86],
  'neo-soul': [52, 88, 56, 66, 76],
  'hip-hop': [76, 58, 72, 22, 70],
  'post-punk': [80, 40, 78, 28, 74],
  'shoegaze': [64, 62, 58, 36, 84],
  'synth-pop': [74, 58, 76, 20, 56],
  'alternative': [66, 60, 66, 40, 68],
  'classical': [32, 76, 40, 96, 90],
  'r&b': [56, 84, 58, 48, 64],
  'dream pop': [48, 78, 52, 54, 78],
  'folk': [36, 86, 44, 90, 76],
  'afrobeat': [82, 74, 82, 46, 72],
  'funk': [80, 78, 78, 42, 58],
  'krautrock': [70, 52, 74, 30, 86],
  'lo-fi': [34, 80, 42, 68, 62],
  'metal': [94, 30, 88, 10, 76],
  'pop': [72, 68, 74, 28, 44],
};

const GENRE_OBSCURITY_MAP: Record<string, number> = {
  pop: 14,
  'hip-hop': 24,
  'r&b': 28,
  electronic: 36,
  'synth-pop': 40,
  alternative: 42,
  'indie rock': 48,
  house: 50,
  funk: 52,
  'neo-soul': 56,
  'indie folk': 58,
  jazz: 62,
  'dream pop': 66,
  'post-punk': 70,
  shoegaze: 74,
  afrobeat: 76,
  ambient: 80,
  krautrock: 88,
  classical: 64,
  folk: 54,
  'lo-fi': 60,
  metal: 58,
};

export function inferGenresFromMetadata(
  artistName: string,
  albumName = '',
  existingGenres: string[] = [],
  inferences: string[] = [],
): string[] {
  if (existingGenres.length > 0) return existingGenres;
  const hay = `${artistName} ${albumName} ${inferences.join(' ')}`.toLowerCase();
  const matched: string[] = [];
  for (const genre of Object.keys(GENRE_SONIC_MAP)) {
    if (hay.includes(genre)) matched.push(genre);
  }
  if (matched.length > 0) return matched.slice(0, 3);
  // Deterministic soft fallback from artist name hash so Personal Tier never shows blank charts
  const fallbackPool = ['indie rock', 'electronic', 'neo-soul', 'ambient', 'jazz', 'synth-pop', 'indie folk'];
  let sum = 0;
  for (let i = 0; i < artistName.length; i++) sum += artistName.charCodeAt(i);
  return [fallbackPool[sum % fallbackPool.length]!];
}

export function deriveTrackSonic(params: {
  genres: string[];
  releaseYear: number;
  durationMs: number;
  skipRate?: number;
  lateNightRatio?: number;
}): [number, number, number, number, number] {
  const vectors = params.genres
    .map((g) => GENRE_SONIC_MAP[g.toLowerCase()])
    .filter((v): v is [number, number, number, number, number] => Boolean(v));

  const base: [number, number, number, number, number] =
    vectors.length > 0
      ? [0, 1, 2, 3, 4].map(
          (i) => vectors.reduce((acc, v) => acc + v[i]!, 0) / vectors.length,
        ) as [number, number, number, number, number]
      : [58, 64, 60, 48, 66];

  // Era adjustments: older recordings lean warmer/more acoustic; longer cuts lean deeper
  const eraDelta = params.releaseYear < 1985 ? 10 : params.releaseYear < 2000 ? 4 : -2;
  const durationMin = params.durationMs / 60_000;
  const depthDelta = durationMin > 5.5 ? 12 : durationMin < 2.6 ? -8 : 0;
  const nightDelta = (params.lateNightRatio ?? 0.25) > 0.35 ? 6 : 0;

  const clamp = (v: number) => Math.max(8, Math.min(98, Math.round(v)));
  return [
    clamp(base[0] - nightDelta * 0.5),
    clamp(base[1] + eraDelta * 0.6),
    clamp(base[2] - depthDelta * 0.4),
    clamp(base[3] + eraDelta),
    clamp(base[4] + depthDelta + nightDelta * 0.5),
  ];
}

export function deriveObscurityScore(genres: string[], hint?: number): number {
  if (typeof hint === 'number' && !Number.isNaN(hint)) {
    return Math.max(5, Math.min(98, Math.round(hint)));
  }
  const scores = genres
    .map((g) => GENRE_OBSCURITY_MAP[g.toLowerCase()])
    .filter((n): n is number => typeof n === 'number');
  if (scores.length === 0) return 52;
  return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
}
