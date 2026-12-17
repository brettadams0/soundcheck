import { describe, expect, it } from 'vitest';
import { buildDemoDataset } from '../../src/data/demoSeed';
import { DemoLocalBackend } from '../../src/data/demoBackend';
import { computeAnalytics } from '../../src/engines/analyticsEngine';
import {
  auditDormantShows,
  buildSonicBridge,
  categorizeSavedEpisodes,
  detectPlaylistDuplicates,
  detectTrackDuplicates,
  evaluateSmartRules,
  exportPlaylistAsCsv,
  findOrphanedLikes,
  findStaleLikedTracks,
  packCommuteQueue,
  parseReimportUris,
  recommendPerfectFitMusic,
  trueShuffleWithArtistSpread,
} from '../../src/engines/managementEngine';
import { buildAudioPersona } from '../../src/engines/personaEngine';
import { computeTasteCompatibility, decodeTasteCode, encodeTasteCode } from '../../src/utils/tasteCode';
import { renderShareSvg } from '../../src/engines/shareRenderer';

describe('Soundcheck Core Engines & DemoLocalBackend', () => {
  it('builds a deterministic multi-year Demo Studio dataset meeting all scale requirements', () => {
    const d1 = buildDemoDataset();
    const d2 = buildDemoDataset();

    expect(d1.streams.length).toBeGreaterThanOrEqual(4400);
    expect(d1.library.likedTracks.length).toBeGreaterThanOrEqual(220);
    expect(d1.library.playlists.length).toBe(12);
    expect(d1.library.followedShows.length).toBe(16);
    expect(d1.library.savedEpisodes.length).toBe(48);

    // Determinism check
    expect(d1.streams[0]?.ts).toBe(d2.streams[0]?.ts);
    expect(d1.streams[100]?.uri).toBe(d2.streams[100]?.uri);
  });

  it('supports mutations and 1-click snapshot restore via DemoLocalBackend', async () => {
    const demo = buildDemoDataset();
    const backend = new DemoLocalBackend(demo.profile, demo.library);
    const snap = backend.captureSnapshot();
    const initialCount = (await backend.getLikedTracks()).length;

    await backend.removeTracks([demo.library.likedTracks[0]!.uri, demo.library.likedTracks[1]!.uri]);
    expect((await backend.getLikedTracks()).length).toBe(initialCount - 2);

    await backend.restoreSnapshot(snap);
    expect((await backend.getLikedTracks()).length).toBe(initialCount);

    // Blocks read-only playlist edits
    const ro = demo.library.playlists.find((p) => p.readOnly)!;
    await expect(backend.updatePlaylistDetails(ro.id, { name: 'Hacked' })).rejects.toThrow(/read-only/i);
  });

  it('computes full analytics including rankings, polar clock, 52-week heatmap, skip forensics, iceberg, sonic radar, and podcast analytics', () => {
    const demo = buildDemoDataset();
    const analytics = computeAnalytics(demo.streams, demo.library, 'all', 'all');

    expect(analytics.totalStreams).toBe(demo.streams.length);
    expect(analytics.musicSharePct + analytics.podcastSharePct).toBe(100);
    expect(analytics.topTracks.length).toBeGreaterThan(10);
    expect(analytics.topShows.length).toBeGreaterThan(5);
    expect(analytics.polarClock.length).toBe(24);
    expect(analytics.heatmap.length).toBe(52 * 7);
    expect(analytics.streaks.currentDays).toBeGreaterThanOrEqual(15);
    expect(analytics.mostSkippedYetLiked.length).toBeGreaterThan(0);
    expect(analytics.iceberg.length).toBe(6);
    expect(analytics.sonicRadar.eclecticism).toBeGreaterThan(20);
    expect(analytics.podcastAnalytics.completionFunnel.length).toBe(4);
    expect(analytics.playlistHealth.length).toBe(12);
  });

  it('detects 3-layer duplicates (Exact, ISRC, Fuzzy), prunes stale likes, shuffles with artist spread, and packs commutes accurately', () => {
    const demo = buildDemoDataset();

    const likedDupes = detectTrackDuplicates(demo.library.likedTracks);
    expect(likedDupes.some((d) => d.layer === 'isrc')).toBe(true);
    expect(likedDupes.some((d) => d.layer === 'fuzzy')).toBe(true);

    const messyPl = demo.library.playlists.find((p) => p.id === 'pl_messy_dump')!;
    const plDupes = detectPlaylistDuplicates(messyPl.items);
    expect(plDupes.some((d) => d.layer === 'exact')).toBe(true);

    const stale = findStaleLikedTracks(demo.library.likedTracks, demo.streams, 12, 6);
    expect(stale.length).toBeGreaterThan(10);

    const orphans = findOrphanedLikes(demo.library.likedTracks, demo.library.playlists);
    expect(orphans.length).toBeGreaterThan(10);

    const fits = recommendPerfectFitMusic(demo.library.playlists[0]!, demo.library, demo.streams);
    expect(fits.length).toBeGreaterThan(0);
    expect(fits[0]!.fitScore).toBeGreaterThanOrEqual(50);

    const shuffled = trueShuffleWithArtistSpread(demo.library.playlists[0]!.items, () => 0.42);
    expect(shuffled.length).toBe(demo.library.playlists[0]!.items.length);

    const smartMatches = evaluateSmartRules(demo.library.likedTracks, demo.streams, {
      combinator: 'AND',
      conditions: [
        { id: 'c1', field: 'genre', operator: 'regex', value: 'ambient|jazz' },
        { id: 'c2', field: 'releaseYear', operator: 'lt', value: '2022' },
      ],
    });
    expect(smartMatches.length).toBeGreaterThan(0);

    const bridge = buildSonicBridge(
      demo.library.likedTracks[0]!,
      demo.library.likedTracks[25]!,
      demo.library.likedTracks,
      6,
    );
    expect(bridge.length).toBe(6);

    const podCats = categorizeSavedEpisodes(demo.library.savedEpisodes);
    expect(podCats.finished.length).toBeGreaterThan(0);
    expect(podCats.abandoned.length).toBeGreaterThan(0);
    expect(podCats.staleOver6Mo.length).toBeGreaterThan(0);

    const dormant = auditDormantShows(demo.library.followedShows, demo.streams, 180).filter((s) => s.isDormant);
    expect(dormant.length).toBeGreaterThanOrEqual(3);

    const commute = packCommuteQueue({
      targetMinutes: 45,
      mode: 'mixed',
      episodes: demo.library.savedEpisodes,
      tracks: demo.library.likedTracks,
    });
    expect(commute.items.length).toBeGreaterThan(0);
    expect(Math.abs(commute.deltaMinutes)).toBeLessThanOrEqual(6);

    const csv = exportPlaylistAsCsv(demo.library.playlists[0]!);
    const parsedUris = parseReimportUris(csv);
    expect(parsedUris.length).toBeGreaterThan(5);
  });

  it('generates Audio Persona, Share Studio SVGs for all 5 templates, and zero-server Taste Code compatibility', () => {
    const demo = buildDemoDataset();
    const analytics = computeAnalytics(demo.streams, demo.library, 'all', 'all');
    const persona = buildAudioPersona(analytics, demo.profile);

    const code = encodeTasteCode(persona.tasteCodePayload);
    expect(code.startsWith('SC1-')).toBe(true);
    const decoded = decodeTasteCode(code);
    expect(decoded?.name).toBe(persona.tasteCodePayload.name);

    const report = computeTasteCompatibility(persona.tasteCodePayload, decoded!);
    expect(report.overallScore).toBeGreaterThanOrEqual(90);

    for (const template of ['receipt', 'iceberg', 'vinyl', 'grid', 'festival'] as const) {
      const svg = renderShareSvg(analytics, persona, {
        template,
        theme: 'paper',
        aspect: '4:5',
        gridSize: 3,
        displayName: 'Brett',
      });
      expect(svg).toContain('<svg');
      expect(svg).toContain('</svg>');
    }
  });

  it('renders Iceberg share cards across 1:1, 4:5, and 9:16 without truncating artist names', () => {
    const demo = buildDemoDataset();
    const analytics = computeAnalytics(demo.streams, demo.library, 'all', 'all');
    const persona = buildAudioPersona(analytics, demo.profile);

    for (const aspect of ['1:1', '4:5', '9:16'] as const) {
      const svg = renderShareSvg(analytics, persona, {
        template: 'iceberg',
        theme: 'paper',
        aspect,
        gridSize: 3,
        displayName: 'Brett',
      });

      expect(svg).not.toContain('…');
      for (const tier of analytics.iceberg) {
        for (const artist of tier.artists.slice(0, 5)) {
          const escaped = artist.name
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
          expect(svg, `Missing full artist "${artist.name}" on Iceberg ${aspect}`).toContain(escaped);
        }
      }
    }

    // Long artist names wrap cleanly and use "+N more" rather than chopping names mid-word
    const longTierAnalytics = {
      ...analytics,
      iceberg: analytics.iceberg.map((tier, idx) =>
        idx === 0
          ? {
              ...tier,
              artists: [
                { id: 'a1', name: 'King Gizzard & The Lizard Wizard', obscurity: 20, minutes: 100 },
                { id: 'a2', name: 'Godspeed You! Black Emperor', obscurity: 25, minutes: 90 },
                { id: 'a3', name: 'The Velvet Underground & Nico', obscurity: 28, minutes: 80 },
                { id: 'a4', name: 'Sufjan Stevens & Angelo De Augustine', obscurity: 30, minutes: 70 },
                { id: 'a5', name: 'A Tribe Called Quest', obscurity: 32, minutes: 60 },
              ],
            }
          : tier,
      ),
    };
    const longSvg = renderShareSvg(longTierAnalytics, persona, {
      template: 'iceberg',
      theme: 'tape',
      aspect: '1:1',
      gridSize: 3,
      displayName: 'Brett',
    });
    expect(longSvg).not.toContain('…');
    expect(longSvg).toContain('King Gizzard &amp; The Lizard Wizard');
    expect(longSvg).toContain('Godspeed You! Black Emperor');
  });
});
