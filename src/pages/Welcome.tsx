import { useRef, useState } from 'react';
import { ArrowUpRight, AudioLines, ChevronDown, Disc3, LockKeyhole, Upload } from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';

export function Welcome() {
  const { auth, signInWithSpotify, navigate, importFiles, isImporting, importError, hasExportVault, switchDataMode } = useSoundcheck();
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <section className="welcome" data-testid="welcome" aria-labelledby="welcome-title"
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false); }}
      onDrop={event => {
        event.preventDefault();
        setDragging(false);
        if (!isImporting) void importFiles(Array.from(event.dataTransfer.files));
      }}>
      <div className="welcome-art" aria-hidden="true">
        <div className="pressing">
          <div className="record"><div className="record-label"><span>SC</span></div></div>
          <div className="jacket">
            <div className="jacket-imprint"><AudioLines /> Soundcheck</div>
            <div className="grooves" />
            <div className="jacket-edition">STEREO &nbsp; • &nbsp; 33 ⅓ RPM</div>
          </div>
        </div>
      </div>
      <div className="welcome-copy">
        <h1 id="welcome-title">Your listening,<br /><em>in detail.</em></h1>
        <p>See your top tracks and artists over four weeks, six months or about a year. Revisit old likes and tidy up playlists.</p>
        <div className="welcome-actions">
          <button type="button" className="btn btn-ink" disabled={isImporting}
            data-testid="home-signin-spotify-btn" onClick={() => void signInWithSpotify()}>
            Sign in with Spotify <ArrowUpRight size={19} />
          </button>
          <input ref={picker} hidden type="file" multiple accept=".zip,.json" data-testid="export-file-input"
            aria-label="Choose Spotify export" onChange={event => {
              void importFiles(Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = '';
            }} />
        </div>
        {isImporting && <p role="status">Large archives can take a moment.</p>}
        {(importError || auth.errorMessage) && <p role="alert">{importError || auth.errorMessage}</p>}
        {auth.status === 'error' && auth.refreshToken && (
          <button className="range-link" onClick={() => window.location.reload()}>Retry Spotify sync</button>
        )}
        {hasExportVault && <button className="range-link" onClick={() => void switchDataMode('export')}>Reopen saved export</button>}
        <div className="privacy-note"><LockKeyhole size={15} /> Spotify sign-in is for approved accounts. You can preview any edit before applying it.</div>
        <button className="range-link practice-link" disabled={isImporting}
          onClick={() => void switchDataMode('sample')} data-testid="try-library">
          <Disc3 size={18} /> Explore a practice library <ArrowUpRight size={15} />
        </button>
        <details>
          <summary>Connection settings and other options <ChevronDown size={17} /></summary>
          <p>Spotify provides rankings, recent music and available episode progress. Practice mode uses a fictional library.</p>
          <p>Already have an export? Your files and edits stay in this browser.</p>
          <button type="button" className="btn" disabled={isImporting} onClick={() => picker.current?.click()}>
            <Upload size={17} /> {isImporting ? 'Loading…' : 'Import Spotify export'}
          </button>
          <button type="button" className="range-link" onClick={() => navigate('/data')}>Connection settings <ArrowUpRight size={15} /></button>
        </details>
      </div>
      {dragging && <div className="drop-mask">Drop your Spotify ZIP or JSON files here</div>}
    </section>
  );
}
