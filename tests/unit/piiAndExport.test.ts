import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { inferSkipped, stripPiiRecord } from '../../src/utils/pii';
import { parseSpotifyExportBuffers } from '../../src/data/exportParser';
import { computeAnalytics } from '../../src/engines/analyticsEngine';

describe('PII Sanitization & 2015–2022 Skip Heuristic', () => {
  it('strips all sensitive PII fields and counts them accurately', () => {
    const counters: Record<string, number> = {};
    const cleaned = stripPiiRecord(
      {
        ts: '2024-04-12T10:00:00Z',
        ms_played: 185000,
        ip_addr: '192.0.2.44',
        ip_addr_decrypted: '192.0.2.44',
        user_agent_decrypted: 'Spotify/8.9 iOS',
        username: 'brett_private_id',
        master_metadata_track_name: 'Time (You and I)',
      },
      counters,
    );

    expect(cleaned).not.toHaveProperty('ip_addr');
    expect(cleaned).not.toHaveProperty('ip_addr_decrypted');
    expect(cleaned).not.toHaveProperty('user_agent_decrypted');
    expect(cleaned).not.toHaveProperty('username');
    expect(cleaned.master_metadata_track_name).toBe('Time (You and I)');
    expect(counters.ip_addr).toBe(1);
    expect(counters.ip_addr_decrypted).toBe(1);
    expect(counters.user_agent_decrypted).toBe(1);
    expect(counters.username).toBe(1);
  });

  it('applies verified 2015–2022 skipped heuristic when skipped field is null', () => {
    expect(
      inferSkipped({ skipped: null, reasonEnd: 'fwdbtn', msPlayed: 12_000, contentType: 'music' }),
    ).toBe(true);
    expect(
      inferSkipped({ skipped: null, reasonEnd: 'backbtn', msPlayed: 5_000, contentType: 'music' }),
    ).toBe(true);
    expect(
      inferSkipped({ skipped: null, reasonEnd: 'trackdone', msPlayed: 210_000, contentType: 'music' }),
    ).toBe(false);
    expect(
      inferSkipped({ skipped: null, reasonEnd: 'fwdbtn', msPlayed: 95_000, contentType: 'music' }),
    ).toBe(false);
    expect(
      inferSkipped({ skipped: true, reasonEnd: 'endplay', msPlayed: 50_000, contentType: 'music' }),
    ).toBe(true);
  });

  it('decompresses my_spotify_data.zip, strips PII, deduplicates overlaps, and merges Account + Extended formats', () => {
    const extendedJson = JSON.stringify([
      {
        ts: '2022-05-01T18:22:10Z',
        ms_played: 245000,
        master_metadata_track_name: 'Weird Fishes/Arpeggi',
        master_metadata_album_artist_name: 'Radiohead',
        master_metadata_album_album_name: 'In Rainbows',
        spotify_track_uri: 'spotify:track:radiohead_wf',
        reason_start: 'playbtn',
        reason_end: 'trackdone',
        skipped: null,
        shuffle: false,
        platform: 'iOS 15',
        ip_addr_decrypted: '203.0.113.10',
        user_agent_decrypted: 'Spotify/8.7',
        username: 'secret_user',
      },
      // Exact duplicate overlap from a second shard
      {
        ts: '2022-05-01T18:22:10Z',
        ms_played: 245000,
        master_metadata_track_name: 'Weird Fishes/Arpeggi',
        master_metadata_album_artist_name: 'Radiohead',
        master_metadata_album_album_name: 'In Rainbows',
        spotify_track_uri: 'spotify:track:radiohead_wf',
        reason_end: 'trackdone',
        skipped: null,
      },
      // Legacy 2019 skipped play (skipped null + fwdbtn + 8s)
      {
        ts: '2019-11-11T09:10:00Z',
        ms_played: 8000,
        master_metadata_track_name: 'Quick Skip Song',
        master_metadata_album_artist_name: 'Test Band',
        spotify_track_uri: 'spotify:track:skip_1',
        reason_end: 'fwdbtn',
        skipped: null,
        ip_addr: '198.51.100.2',
      },
      // Podcast episode event
      {
        ts: '2025-03-10T08:15:00Z',
        ms_played: 1950000,
        episode_name: 'The Sound of Acoustic Tiles',
        episode_show_name: '99% Invisible',
        spotify_episode_uri: 'spotify:episode:99pi_tiles',
        reason_end: 'trackdone',
        skipped: false,
        platform: 'CarPlay',
      },
    ]);

    const oneYearPodcast = JSON.stringify([
      {
        endTime: '2026-01-12 08:30',
        podcastName: 'Song Exploder',
        episodeName: 'Khruangbin — May Ninth',
        msPlayed: 1320000,
      },
    ]);

    const inferences = JSON.stringify({ inferences: ['analog-hi-fi', 'design-podcasts'] });
    const library = JSON.stringify({
      tracks: [{ artist: 'Four Tet', album: 'Three', track: 'Loved', uri: 'spotify:track:ft_loved' }],
    });
    const playlists = JSON.stringify({
      playlists: [
        {
          name: 'Imported Tape',
          items: [
            {
              addedDate: '2026-01-01',
              track: {
                trackName: 'Loved',
                artistName: 'Four Tet',
                albumName: 'Three',
                trackUri: 'spotify:track:ft_loved',
              },
            },
          ],
        },
      ],
    });

    const zipped = zipSync({
      'Spotify Extended Streaming History/Streaming_History_Audio_2019-2025_0.json': strToU8(extendedJson),
      'MyData/StreamingHistory_podcast_0.json': strToU8(oneYearPodcast),
      'MyData/Inferences.json': strToU8(inferences),
      'MyData/YourLibrary.json': strToU8(library),
      'MyData/Playlist1.json': strToU8(playlists),
    });

    const parsed = parseSpotifyExportBuffers([{ name: 'my_spotify_data.zip', bytes: zipped }]);
    expect(parsed.summary.totalEventsKept).toBe(4);
    expect(parsed.summary.duplicatesRemoved).toBe(1);
    expect(parsed.summary.musicEvents).toBe(2);
    expect(parsed.summary.podcastEvents).toBe(2);
    expect(parsed.summary.piiFieldsStripped.ip_addr_decrypted).toBe(1);
    expect(parsed.summary.piiFieldsStripped.ip_addr).toBe(1);
    expect(parsed.summary.piiFieldsStripped.username).toBe(1);
    expect(parsed.inferences).toContain('analog-hi-fi');
    expect(parsed.library.playlists.length).toBe(1);

    const skippedEv = parsed.streams.find((s) => s.trackName === 'Quick Skip Song');
    expect(skippedEv?.skipped).toBe(true);
    // Ensure zero PII leaked onto stream objects
    expect(JSON.stringify(parsed.streams)).not.toContain('203.0.113.10');
    expect(JSON.stringify(parsed.streams)).not.toContain('secret_user');

    // Both Extended and 1-Year podcast shows & episodes populate library cleanly
    expect(parsed.library.followedShows.map((s) => s.name)).toEqual(
      expect.arrayContaining(['99% Invisible', 'Song Exploder']),
    );
    expect(parsed.library.savedEpisodes.length).toBe(2);
  });

  it('counts podcast plays, minutes, shows, completion, and library entries accurately across Extended and 1-Year export formats', () => {
    const extendedPodcasts = JSON.stringify([
      // Multi-session listen on same episode (10m partial, then 20m finished)
      {
        ts: '2026-09-01T08:00:00Z',
        ms_played: 600_000,
        episode_name: 'Tape Loops Explained',
        episode_show_name: 'Twenty Thousand Hertz',
        spotify_episode_uri: 'spotify:episode:ep_loops',
        reason_end: 'endplay',
        skipped: false,
        platform: 'iOS',
      },
      {
        ts: '2026-09-02T08:15:00Z',
        ms_played: 1_200_000,
        episode_name: 'Tape Loops Explained',
        episode_show_name: 'Twenty Thousand Hertz',
        spotify_episode_uri: 'spotify:episode:ep_loops',
        reason_end: 'trackdone',
        skipped: false,
        platform: 'CarPlay',
      },
      // Short 18-minute completed episode (should count as completed even without durationMs)
      {
        ts: '2026-10-10T09:00:00Z',
        ms_played: 1_080_000,
        episode_name: 'Short Dispatch',
        episode_show_name: 'Twenty Thousand Hertz',
        spotify_episode_uri: 'spotify:episode:ep_short',
        reason_end: 'trackdone',
        skipped: false,
        platform: 'iOS',
      },
    ]);

    const oneYearPodcasts = JSON.stringify([
      {
        endTime: '2026-11-05 14:20',
        podcastName: 'Darknet Diaries',
        episodeName: 'EP 140: The Vault',
        msPlayed: 2_700_000, // 45m
      },
      {
        endTime: '2026-11-06 09:05:30',
        podcastName: 'Darknet Diaries',
        episodeName: 'EP 141: Quick Skip',
        msPlayed: 30_000, // 0.5m skipped
      },
    ]);

    const parsed = parseSpotifyExportBuffers([
      { name: 'Streaming_History_Audio_2026_0.json', bytes: strToU8(extendedPodcasts) },
      { name: 'StreamingHistory_podcast_0.json', bytes: strToU8(oneYearPodcasts) },
    ]);

    expect(parsed.summary.podcastEvents).toBe(5);
    expect(parsed.summary.musicEvents).toBe(0);
    expect(parsed.library.followedShows.length).toBe(2);

    const tthShow = parsed.library.followedShows.find((s) => s.name === 'Twenty Thousand Hertz');
    expect(tthShow?.lastReleaseDate).toBe(''); // Listening dates cannot establish release dates.
    expect(tthShow?.totalEpisodes).toBe(2);

    const loopsEp = parsed.library.savedEpisodes.find((e) => e.uri === 'spotify:episode:ep_loops');
    expect(loopsEp?.resumePoint.fullyPlayed).toBe(true);
    expect(loopsEp?.resumePoint.resumePositionMs).toBe(1_800_000); // accumulated 10m + 20m

    const ddShow = parsed.library.followedShows.find((s) => s.name === 'Darknet Diaries');
    expect(ddShow).toBeDefined();
    expect(ddShow?.lastReleaseDate).toBe('');
    expect(loopsEp?.releaseDate).toBe('');

    const analytics = computeAnalytics(parsed.streams, parsed.library, 'all', 'all');
    expect(analytics.podcastMinutes).toBe(94); // (600+1200+1080+2700+30)s = 5610s = 93.5m -> 94m
    expect(analytics.uniqueShows).toBe(2);
    expect(analytics.topShows.length).toBe(2);
    expect(analytics.topShows[0]?.name).toBe('Twenty Thousand Hertz');
    expect(analytics.topShows[0]?.streams).toBe(3);
    expect(analytics.topShows[1]?.name).toBe('Darknet Diaries');
    expect(analytics.topShows[1]?.streams).toBe(2);
    expect(analytics.podcastAnalytics.completionFunnel[0]).toEqual({ stage: 'Started', count: 5, pct: 100 });
    expect(analytics.podcastAnalytics.completionFunnel[3]?.count).toBe(3); // ep_loops finish, ep_short, EP 140
  });
});
