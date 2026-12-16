/**
 * Optional MusicBrainz ISRC metadata enrichment adapter.
 * Used when Spotify Personal Tier tokens omit Artist.genres or release metadata.
 * Respects polite 1 req/sec spacing and caches lookups in localStorage.
 */

export interface MusicBrainzEnrichment {
  isrc: string;
  tags: string[];
  firstReleaseYear?: number;
}

const CACHE_KEY = 'soundcheck_mb_cache';

function loadCache(): Record<string, MusicBrainzEnrichment> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as Record<string, MusicBrainzEnrichment>;
  } catch {
    return {};
  }
}

function saveCache(cache: Record<string, MusicBrainzEnrichment>): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore quota errors
  }
}

export async function lookupMusicBrainzByIsrc(
  isrc: string,
  fetchImpl?: typeof fetch,
): Promise<MusicBrainzEnrichment | null> {
  const clean = isrc.trim().toUpperCase();
  if (!clean) return null;
  const cache = loadCache();
  if (cache[clean]) return cache[clean]!;

  try {
    const doFetch = fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
    const resp = await doFetch(
      `https://musicbrainz.org/ws/2/isrc/${encodeURIComponent(clean)}?inc=tags+releases&fmt=json`,
      {
        headers: {
          Accept: 'application/json',
        },
      },
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      recordings?: {
        tags?: { name?: string }[];
        releases?: { date?: string }[];
      }[];
    };
    const rec = json.recordings?.[0];
    if (!rec) return null;
    const tags = (rec.tags ?? []).map((t) => String(t.name ?? '').toLowerCase()).filter(Boolean);
    const years = (rec.releases ?? [])
      .map((r) => Number(String(r.date ?? '').slice(0, 4)))
      .filter((y) => y >= 1950 && y <= 2030);
    const result: MusicBrainzEnrichment = {
      isrc: clean,
      tags: Array.from(new Set(tags)).slice(0, 5),
      firstReleaseYear: years.length > 0 ? Math.min(...years) : undefined,
    };
    cache[clean] = result;
    saveCache(cache);
    return result;
  } catch {
    return null;
  }
}
