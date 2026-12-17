import type { TasteCodePayload } from '../types/domain';

const PREFIX = 'SC1-';

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeTasteCode(payload: TasteCodePayload): string {
  return `${PREFIX}${toBase64Url(JSON.stringify(payload))}`;
}

function isStringArray(val: unknown): val is string[] {
  return Array.isArray(val) && val.every((item) => typeof item === 'string');
}

export function decodeTasteCode(raw: string): TasteCodePayload | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(PREFIX)) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(trimmed.slice(PREFIX.length))) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (
      parsed.v !== 1 ||
      typeof parsed.name !== 'string' ||
      !parsed.name.trim() ||
      !isStringArray(parsed.topArtists) ||
      !isStringArray(parsed.topGenres) ||
      !Array.isArray(parsed.sonic) ||
      parsed.sonic.length !== 6 ||
      !parsed.sonic.every((n) => typeof n === 'number' && Number.isFinite(n))
    ) {
      return null;
    }
    if (parsed.topShows !== undefined && !isStringArray(parsed.topShows)) {
      return null;
    }
    const clampedSonic = parsed.sonic.map((n) => Math.max(0, Math.min(100, Math.round(n)))) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    return {
      v: 1,
      name: parsed.name.trim(),
      chronotype: typeof parsed.chronotype === 'string' ? parsed.chronotype : 'Listener',
      persona: typeof parsed.persona === 'string' ? parsed.persona : 'Music Listener',
      musicSharePct:
        typeof parsed.musicSharePct === 'number' && Number.isFinite(parsed.musicSharePct)
          ? Math.max(0, Math.min(100, Math.round(parsed.musicSharePct)))
          : 80,
      obscurityScore:
        typeof parsed.obscurityScore === 'number' && Number.isFinite(parsed.obscurityScore)
          ? Math.max(0, Math.min(100, Math.round(parsed.obscurityScore)))
          : 50,
      topArtists: parsed.topArtists,
      topGenres: parsed.topGenres,
      topShows: parsed.topShows ?? [],
      sonic: clampedSonic,
    };
  } catch {
    return null;
  }
}

export interface CompatibilityReport {
  overallScore: number; // 0-100
  sharedArtists: string[];
  sharedGenres: string[];
  sharedShows: string[];
  sonicAlignment: number;
  chronotypeMatch: boolean;
  verdict: string;
}

export function computeTasteCompatibility(a: TasteCodePayload, b: TasteCodePayload): CompatibilityReport {
  const setA = new Set(a.topArtists.map((x) => x.toLowerCase()));
  const sharedArtists = b.topArtists.filter((x) => setA.has(x.toLowerCase()));

  const gSetA = new Set(a.topGenres.map((x) => x.toLowerCase()));
  const sharedGenres = b.topGenres.filter((x) => gSetA.has(x.toLowerCase()));

  const sSetA = new Set(a.topShows.map((x) => x.toLowerCase()));
  const sharedShows = b.topShows.filter((x) => sSetA.has(x.toLowerCase()));

  const artistRatio = sharedArtists.length / Math.max(1, Math.min(a.topArtists.length, b.topArtists.length));
  const genreRatio = sharedGenres.length / Math.max(1, Math.min(a.topGenres.length, b.topGenres.length));
  const showRatio = sharedShows.length / Math.max(1, Math.min(a.topShows.length || 1, b.topShows.length || 1));

  const sonicDiff =
    a.sonic.reduce((acc, v, i) => acc + Math.abs(v - (b.sonic[i] ?? 50)), 0) / (6 * 100);
  const sonicAlignment = Math.round((1 - sonicDiff) * 100);
  const chronotypeMatch = a.chronotype === b.chronotype;

  const weighted =
    artistRatio * 34 +
    genreRatio * 28 +
    (sonicAlignment / 100) * 24 +
    showRatio * 8 +
    (chronotypeMatch ? 6 : 2);

  const overallScore = Math.max(12, Math.min(99, Math.round(weighted)));

  let verdict = 'Complementary Contrast — pass the aux in alternating 20-minute sets.';
  if (overallScore >= 82) verdict = 'Tape Soulmates — your late-night queues practically finish each other’s sentences.';
  else if (overallScore >= 65) verdict = 'High-Fidelity Match — strong overlap with enough deep cuts to trade discoveries.';
  else if (overallScore >= 45) verdict = 'Healthy Crossfade — shared sonic texture, distinct artist shelves.';

  return {
    overallScore,
    sharedArtists,
    sharedGenres,
    sharedShows,
    sonicAlignment,
    chronotypeMatch,
    verdict,
  };
}
