import React, { useMemo, useState } from 'react';
import { CalendarClock, GitCompareArrows, Play } from 'lucide-react';
import type { StreamEvent } from '../types/domain';
import { useSoundcheck } from '../store/SoundcheckContext';
import { formatMinutesHuman } from '../utils/format';

interface EraCompareCardProps {
  streams: StreamEvent[];
}

interface YearSnapshot {
  year: number;
  totalMinutes: number;
  streamsCount: number;
  musicPct: number;
  podcastPct: number;
  topArtist: string;
  topTrack: string;
  topShow: string;
  uniqueArtists: number;
}

function summarizeYear(streams: StreamEvent[], year: number): YearSnapshot {
  const inYear = streams.filter((s) => new Date(s.ts).getUTCFullYear() === year);
  let musicMs = 0;
  let podMs = 0;
  const artistMap = new Map<string, number>();
  const trackMap = new Map<string, number>();
  const showMap = new Map<string, number>();

  for (const ev of inYear) {
    if (ev.contentType === 'podcast') {
      podMs += ev.msPlayed;
      if (ev.showName) showMap.set(ev.showName, (showMap.get(ev.showName) ?? 0) + ev.msPlayed);
    } else {
      musicMs += ev.msPlayed;
      if (ev.artistName) artistMap.set(ev.artistName, (artistMap.get(ev.artistName) ?? 0) + ev.msPlayed);
      if (ev.trackName) {
        const key = `${ev.trackName} — ${ev.artistName ?? ''}`;
        trackMap.set(key, (trackMap.get(key) ?? 0) + ev.msPlayed);
      }
    }
  }

  const totalMs = Math.max(1, musicMs + podMs);
  const topOf = (m: Map<string, number>, fallback: string) =>
    [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;

  return {
    year,
    totalMinutes: Math.round((musicMs + podMs) / 60_000),
    streamsCount: inYear.length,
    musicPct: Math.round((musicMs / totalMs) * 100),
    podcastPct: Math.round((podMs / totalMs) * 100),
    topArtist: topOf(artistMap, '—'),
    topTrack: topOf(trackMap, '—'),
    topShow: topOf(showMap, '—'),
    uniqueArtists: artistMap.size,
  };
}

export const EraCompareCard: React.FC<EraCompareCardProps> = ({ streams }) => {
  const { startAudition } = useSoundcheck();

  const availableYears = useMemo(() => {
    const yrs = new Set<number>();
    for (const ev of streams) {
      const y = new Date(ev.ts).getUTCFullYear();
      if (!Number.isNaN(y)) yrs.add(y);
    }
    return [...yrs].sort((a, b) => a - b);
  }, [streams]);

  const [yearA, setYearA] = useState<number>(() => availableYears[Math.max(0, availableYears.length - 3)] ?? availableYears[0] ?? 2024);
  const [yearB, setYearB] = useState<number>(() => availableYears[availableYears.length - 1] ?? 2026);

  const effectiveYearA = availableYears.includes(yearA) ? yearA : (availableYears[0] ?? 2024);
  const effectiveYearB = availableYears.includes(yearB) ? yearB : (availableYears[availableYears.length - 1] ?? 2026);

  const snapA = useMemo(() => summarizeYear(streams, effectiveYearA), [streams, effectiveYearA]);
  const snapB = useMemo(() => summarizeYear(streams, effectiveYearB), [streams, effectiveYearB]);

  // "On This Day" Time Capsule: match today's month & day (or ±3 day window) across archive years
  const timeCapsule = useMemo(() => {
    const today = new Date();
    const targetMonth = today.getUTCMonth();
    const targetDay = today.getUTCDate();
    const label = today.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

    const byYear = new Map<number, StreamEvent[]>();
    for (const ev of streams) {
      const d = new Date(ev.ts);
      if (d.getUTCMonth() === targetMonth && Math.abs(d.getUTCDate() - targetDay) <= 3) {
        const y = d.getUTCFullYear();
        const arr = byYear.get(y) ?? [];
        arr.push(ev);
        byYear.set(y, arr);
      }
    }

    const entries = [...byYear.entries()]
      .sort((a, b) => b[0] - a[0])
      .slice(0, 4)
      .map(([yr, evs]) => {
        const sorted = [...evs].sort((a, b) => b.msPlayed - a.msPlayed);
        const top = sorted[0]!;
        const mins = Math.round(evs.reduce((acc, e) => acc + e.msPlayed, 0) / 60_000);
        return { year: yr, top, count: evs.length, minutes: mins };
      });

    return { label, entries };
  }, [streams]);

  if (availableYears.length === 0) return null;

  const deltaMins = snapB.totalMinutes - snapA.totalMinutes;
  const shiftSummary =
    effectiveYearA === effectiveYearB
      ? `Pick two different years above to see how your listening tape evolved.`
      : deltaMins >= 0
        ? `In ${effectiveYearB} you logged ${formatMinutesHuman(deltaMins)} more than in ${effectiveYearA}, shifting from ${snapA.topArtist} to ${snapB.topArtist}.`
        : `Your tape was ${formatMinutesHuman(Math.abs(deltaMins))} busier in ${effectiveYearA} (${snapA.topArtist}) than in ${effectiveYearB} (${snapB.topArtist}).`;

  return (
    <section className="grid-2" aria-label="Era comparison and time capsule">
      <div className="card stack-md" data-testid="era-compare-card">
        <div className="row-between row-wrap">
          <div>
            <div className="section-label">Tape Evolution · Year vs Year</div>
            <h2 className="card-title" style={{ marginTop: 4 }}>Compare Two Years</h2>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <select
              className="select input-inline"
              style={{ minWidth: 88 }}
              value={effectiveYearA}
              onChange={(e) => setYearA(Number(e.target.value))}
              aria-label="First comparison year"
              data-testid="compare-year-a"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <GitCompareArrows size={15} className="muted" aria-hidden="true" />
            <select
              className="select input-inline"
              style={{ minWidth: 88 }}
              value={effectiveYearB}
              onChange={(e) => setYearB(Number(e.target.value))}
              aria-label="Second comparison year"
              data-testid="compare-year-b"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid-2" style={{ gap: 12 }}>
          {[snapA, snapB].map((snap, idx) => (
            <div key={`${snap.year}-${idx}`} className="card card-compact stack-sm" style={{ background: 'var(--bg-canvas)' }}>
              <div className="row-between">
                <strong className="font-mono">{snap.year}</strong>
                <span className="badge">{snap.streamsCount} plays</span>
              </div>
              <div className="kpi-value" style={{ fontSize: '1.3rem' }}>
                {formatMinutesHuman(snap.totalMinutes)}
              </div>
              <div className="split-bar" style={{ height: 8 }}>
                <div className="split-bar-music" style={{ width: `${snap.musicPct}%` }} />
                <div className="split-bar-podcast" style={{ width: `${snap.podcastPct}%` }} />
              </div>
              <div className="text-xs muted">
                <div><strong>#1 Artist:</strong> {snap.topArtist}</div>
                <div className="truncate"><strong>#1 Cut:</strong> {snap.topTrack}</div>
                <div className="truncate"><strong>#1 Show:</strong> {snap.topShow}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="editorial-caption">
          <strong>What changed:</strong> {shiftSummary}
        </div>
      </div>

      <div className="card stack-md" data-testid="time-capsule-card">
        <div className="row-between row-wrap">
          <div>
            <div className="section-label">On This Day · Listening Time Capsule</div>
            <h2 className="card-title" style={{ marginTop: 4 }}>
              Around {timeCapsule.label} Across the Years
            </h2>
          </div>
          <span className="badge badge-brass">
            <CalendarClock size={12} />
            Anniversary Tape
          </span>
        </div>

        <div className="data-list">
          {timeCapsule.entries.length > 0 ? (
            timeCapsule.entries.map((entry) => {
              const isPod = entry.top.contentType === 'podcast';
              const title = isPod ? entry.top.episodeName ?? 'Episode' : entry.top.trackName ?? 'Track';
              const sub = isPod ? entry.top.showName ?? 'Podcast' : entry.top.artistName ?? 'Artist';
              return (
                <div key={entry.year} className="data-row">
                  <div className="row min-w-0 flex-1">
                    <span className={`badge ${isPod ? 'badge-podcast' : 'badge-music'}`} style={{ flexShrink: 0 }}>
                      {entry.year}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm" style={{ fontWeight: 600 }}>{title}</div>
                      <div className="truncate text-xs muted">
                        {sub} · {entry.count} plays ({entry.minutes}m that week)
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={`Audition ${title} by ${sub} (${entry.year})`}
                    onClick={() =>
                      startAudition({
                        id: entry.top.id,
                        uri: entry.top.uri,
                        title,
                        subtitle: sub,
                        type: isPod ? 'episode' : 'track',
                        durationMs: Math.max(30_000, entry.top.msPlayed),
                        spotifyUrl: 'https://open.spotify.com/',
                        seed: entry.top.id,
                      })
                    }
                  >
                    <Play size={13} />
                  </button>
                </div>
              );
            })
          ) : (
            <p className="text-sm muted">
              No archived listens found around {timeCapsule.label} yet — import your Extended Streaming History ZIP in Data Hub to unlock multi-year anniversaries.
            </p>
          )}
        </div>

        <div className="editorial-caption">
          <strong>Memory cue:</strong> A snapshot of what was spinning in your headphones during this exact week across previous seasons.
        </div>
      </div>
    </section>
  );
};
