import React, { useEffect, useState } from 'react';
import { ExternalLink, Pause, Play, Volume2, X } from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { SleeveArt } from './SleeveArt';
import { formatDurationMs } from '../utils/format';

/**
 * Embedded Audition Bar — plays a tactile visual progress deck (and optional Spotify embed link)
 * so users can audition tracks & episodes inline without leaving their cleanup flow.
 */
export const AuditionBar: React.FC = () => {
  const { auditionItem, auditionPlaying, toggleAuditionPlay, closeAudition } = useSoundcheck();
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    setElapsedMs(0);
  }, [auditionItem?.id]);

  useEffect(() => {
    if (!auditionItem || !auditionPlaying) return;
    const previewCapMs = Math.min(30_000, auditionItem.durationMs || 30_000);
    const id = window.setInterval(() => {
      setElapsedMs((prev) => (prev + 250 >= previewCapMs ? 0 : prev + 250));
    }, 250);
    return () => window.clearInterval(id);
  }, [auditionItem, auditionPlaying]);

  if (!auditionItem) return null;

  const capMs = Math.min(30_000, auditionItem.durationMs || 30_000);
  const pct = Math.min(100, Math.round((elapsedMs / Math.max(1, capMs)) * 100));

  return (
    <aside className="audition-bar" aria-label="Audition deck" data-testid="audition-bar">
      <div className="audition-bar-inner">
        <div className="row min-w-0" style={{ maxWidth: 340 }}>
          <SleeveArt
            seed={auditionItem.seed}
            label={auditionItem.title}
            kind={auditionItem.type === 'episode' ? 'podcast' : 'music'}
            size={42}
          />
          <div className="min-w-0">
            <div className="truncate" style={{ fontWeight: 600, fontSize: '0.875rem' }}>
              {auditionItem.title}
            </div>
            <div className="truncate text-xs muted">{auditionItem.subtitle}</div>
          </div>
        </div>

        <div className="row flex-1" style={{ maxWidth: 420 }}>
          <button
            type="button"
            className="btn btn-icon btn-ink"
            onClick={toggleAuditionPlay}
            aria-label={auditionPlaying ? 'Pause audition' : 'Play audition'}
          >
            {auditionPlaying ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <span className="font-mono text-xs muted">{formatDurationMs(elapsedMs)}</span>
          <div className="progress-track flex-1">
            <div
              className={`progress-fill ${auditionItem.type === 'episode' ? 'podcast' : ''}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="font-mono text-xs muted">{formatDurationMs(capMs)}</span>
        </div>

        <div className="row">
          <span className="badge" title="30s audition deck">
            <Volume2 size={12} />
            Audition
          </span>
          <a
            href={auditionItem.spotifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
          >
            Open in Spotify
            <ExternalLink size={12} />
          </a>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={closeAudition}
            aria-label="Close audition bar"
          >
            <X size={16} />
          </button>
        </div>
      </div>
    </aside>
  );
};
