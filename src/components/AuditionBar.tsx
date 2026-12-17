import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Pause, Play, Radio, Volume2, VolumeX, X } from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { SleeveArt } from './SleeveArt';
import { formatDurationMs } from '../utils/format';
import { hashString } from '../utils/prng';

const SPOTIFY_BASE62_RE = /^spotify:(track|episode):([A-Za-z0-9]{22})$/;

function extractSpotifyEmbedUrl(uri: string): string | null {
  const match = SPOTIFY_BASE62_RE.exec(uri.trim());
  if (!match) return null;
  const [, kind, id] = match;
  return `https://open.spotify.com/embed/${kind}/${id}?utm_source=generator&theme=0`;
}

/**
 * Embedded Audition Bar — quiet hardware-inspired preview deck:
 * - Quiet animated EQ bars only while actively playing (reduced-motion safe)
 * - Optional gentle Web Audio preview tone for sample tracks
 * - Inline Spotify Embed drawer for real Spotify track/episode URIs
 */
export const AuditionBar: React.FC = () => {
  const { auditionItem, auditionPlaying, toggleAuditionPlay, closeAudition } = useSoundcheck();
  const [elapsedMs, setElapsedMs] = useState(0);
  const [synthAudioOn, setSynthAudioOn] = useState(false);
  const [embedOpen, setEmbedOpen] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);

  const embedUrl = auditionItem ? extractSpotifyEmbedUrl(auditionItem.uri) : null;

  useEffect(() => {
    setElapsedMs(0);
    setEmbedOpen(false);
  }, [auditionItem?.id]);

  // Visual 30s deck timer
  useEffect(() => {
    if (!auditionItem || !auditionPlaying) return;
    const previewCapMs = Math.min(30_000, auditionItem.durationMs || 30_000);
    const id = window.setInterval(() => {
      setElapsedMs((prev) => (prev + 250 >= previewCapMs ? 0 : prev + 250));
    }, 250);
    return () => window.clearInterval(id);
  }, [auditionItem, auditionPlaying]);

  // Gentle synthesized chord preview tone when toggled on
  useEffect(() => {
    const stopAudio = () => {
      if (gainRef.current && audioCtxRef.current) {
        try {
          gainRef.current.gain.exponentialRampToValueAtTime(0.0001, audioCtxRef.current.currentTime + 0.12);
        } catch {
          // ignore ramp errors on closed ctx
        }
      }
      if (audioCtxRef.current) {
        const ctx = audioCtxRef.current;
        audioCtxRef.current = null;
        gainRef.current = null;
        window.setTimeout(() => {
          void ctx.close().catch(() => {});
        }, 150);
      }
    };

    if (!auditionItem || !auditionPlaying || !synthAudioOn) {
      stopAudio();
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const masterGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 680;

    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(0.045, ctx.currentTime + 0.35);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    const roots = [220, 246.94, 261.63, 293.66, 329.63, 196];
    const h = hashString(auditionItem.seed);
    const root = roots[h % roots.length]!;
    const ratios = auditionItem.type === 'episode' ? [1, 1.5] : [1, 1.25, 1.5, 1.875];
    const oscs: OscillatorNode[] = ratios.map((ratio, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.value = root * ratio;
      osc.detune.value = (idx - 1.5) * 4;
      osc.connect(filter);
      osc.start();
      return osc;
    });

    audioCtxRef.current = ctx;
    gainRef.current = masterGain;

    return () => {
      oscs.forEach((o) => {
        try {
          o.stop();
        } catch {
          // already stopped
        }
      });
      stopAudio();
    };
  }, [auditionItem, auditionPlaying, synthAudioOn]);

  if (!auditionItem) return null;

  const capMs = Math.min(30_000, auditionItem.durationMs || 30_000);
  const pct = Math.min(100, Math.round((elapsedMs / Math.max(1, capMs)) * 100));

  return (
    <>
      {embedOpen && (
        <div className="audition-embed-popover" role="region" aria-label="Spotify inline player" data-testid="audition-embed-panel">
          <div className="row-between" style={{ marginBottom: 8 }}>
            <span className="section-label">Spotify Player</span>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={() => setEmbedOpen(false)}
              aria-label="Close Spotify embed"
            >
              <X size={14} />
            </button>
          </div>
          {embedUrl ? (
            <iframe
              src={embedUrl}
              width="100%"
              height="80"
              frameBorder="0"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
              title={`Spotify embed for ${auditionItem.title}`}
              style={{ borderRadius: 8, display: 'block' }}
            />
          ) : (
            <p className="text-xs muted">
              Sample data uses local IDs. Sign in with Spotify or upload an export ZIP to load live Spotify Embed players for real tracks and episodes.
            </p>
          )}
        </div>
      )}

      <aside className="audition-bar" aria-label="Audition deck" data-testid="audition-bar">
        <div className="audition-bar-inner">
          <div className="row min-w-0" style={{ maxWidth: 320 }}>
            <SleeveArt
              seed={auditionItem.seed}
              label={auditionItem.title}
              imageUrl={auditionItem.imageUrl}
              kind={auditionItem.type === 'episode' ? 'podcast' : 'music'}
              size={42}
            />
            <div className="min-w-0">
              <div className="row" style={{ gap: 6 }}>
                <span
                  className={`eq-bars ${auditionPlaying ? 'is-playing' : ''}`}
                  style={{ color: auditionItem.type === 'episode' ? 'var(--accent-podcast)' : 'var(--accent-music)' }}
                  aria-hidden="true"
                >
                  <span />
                  <span />
                  <span />
                </span>
                <div className="truncate" style={{ fontWeight: 600, fontSize: '0.875rem' }}>
                  {auditionItem.title}
                </div>
              </div>
              <div className="truncate text-xs muted">{auditionItem.subtitle}</div>
            </div>
          </div>

          <div className="row flex-1 audition-transport" style={{ maxWidth: 400 }}>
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

          <div className="row audition-actions">
            <button
              type="button"
              className={`btn btn-sm ${synthAudioOn ? 'btn-primary' : ''}`}
              onClick={() => setSynthAudioOn((v) => !v)}
              aria-pressed={synthAudioOn}
              title="Toggle local Web Audio preview tone"
              data-testid="audition-tone-toggle"
            >
              {synthAudioOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
              <span className="audition-btn-label">{synthAudioOn ? 'Tone On' : 'Tone'}</span>
            </button>
            <button
              type="button"
              className={`btn btn-sm ${embedOpen ? 'btn-ink' : embedUrl ? 'btn-spotify' : ''}`}
              onClick={() => setEmbedOpen((v) => !v)}
              aria-expanded={embedOpen}
              title={embedUrl ? 'Open inline Spotify player' : 'Inline Spotify player info'}
              data-testid="audition-embed-toggle"
            >
              <Radio size={13} />
              <span className="audition-btn-label">{embedUrl ? 'Play in Spotify' : 'Embed'}</span>
            </button>
            <a
              href={auditionItem.spotifyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm audition-spotify-link"
              aria-label={
                auditionItem.subtitle
                  ? `Open ${auditionItem.title} by ${auditionItem.subtitle} in Spotify`
                  : `Open ${auditionItem.title} in Spotify`
              }
            >
              <span className="audition-btn-label">Open</span>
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
    </>
  );
};
