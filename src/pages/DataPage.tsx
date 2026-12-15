import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  FileArchive,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { getCanonicalRedirectUri, startPkceLogin } from '../data/auth';
import { formatNumber, formatShortDate } from '../utils/format';

export const DataPage: React.FC = () => {
  const {
    dataMode,
    switchDataMode,
    resetDemoStudio,
    streams,
    library,
    importSummary,
    hasExportVault,
    isImporting,
    importError,
    importFiles,
    purgeVault,
    auth,
    setClientId,
    disconnectLive,
    musicBrainzEnabled,
    setMusicBrainzEnabled,
    pushToast,
  } = useSoundcheck();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [clientIdDraft, setClientIdDraft] = useState(auth.clientId);
  const redirectUri = getCanonicalRedirectUri();

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    void importFiles(Array.from(fileList));
  };

  const handleConnectLive = async () => {
    try {
      setClientId(clientIdDraft);
      await startPkceLogin(clientIdDraft);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to launch Spotify login.');
    }
  };

  const copyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      pushToast('Copied canonical Redirect URI to clipboard.');
    } catch {
      pushToast(`Redirect URI: ${redirectUri}`);
    }
  };

  const piiTotal = importSummary
    ? Object.values(importSummary.piiFieldsStripped).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div>
          <div className="page-kicker">Triple-Mode Unified Data Engine · 100% Client-Side</div>
          <h1 className="page-title">Data Hub, Export Vault &amp; Spotify Connect</h1>
          <p className="page-subtitle">
            Switch seamlessly between the Interactive Demo Studio, unlimited Local Export ZIP/JSON analysis (zero login, PII stripped before saving), and Live Spotify PKCE OAuth with BYO Client ID.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className={`btn btn-sm ${dataMode === 'demo' ? 'btn-primary' : ''}`}
            onClick={() => void switchDataMode('demo')}
            data-testid="switch-mode-demo"
          >
            Demo Studio
          </button>
          <button
            type="button"
            className={`btn btn-sm ${dataMode === 'export' ? 'btn-podcast' : ''}`}
            onClick={() => void switchDataMode('export')}
            disabled={!hasExportVault}
            data-testid="switch-mode-export"
          >
            Local Export {hasExportVault ? '(Ready)' : '(Empty)'}
          </button>
          <button
            type="button"
            className={`btn btn-sm ${dataMode === 'live' ? 'btn-ink' : ''}`}
            onClick={() => void switchDataMode('live')}
            disabled={auth.status !== 'connected'}
          >
            Live Spotify
          </button>
        </div>
      </header>

      <div className="grid-3">
        {/* Mode A: Interactive Demo Studio */}
        <section className="card stack-md">
          <div className="row-between">
            <span className="badge badge-brass">Mode A · Instant Default</span>
            {dataMode === 'demo' && <span className="badge badge-ok">Active</span>}
          </div>
          <h2 className="card-title">Interactive Demo Studio</h2>
          <p className="text-sm muted">
            Deterministic 2022–2026 listening tape with 4,680+ music &amp; podcast streams, 230+ Liked Songs (with stale, exact/ISRC/fuzzy dupes, orphans, and unavailable cuts), 12 playlists, 16 shows, and 48 saved episodes.
          </p>
          <div className="callout">
            <div className="stack-sm">
              <div className="text-xs font-mono">
                Streams: {formatNumber(streams.length)} · Likes: {library.likedTracks.length} · Playlists: {library.playlists.length}
              </div>
              <div className="text-xs muted">All mutations, Dry-Run Diffs &amp; 1-click Undo work identically here.</div>
            </div>
          </div>
          <button type="button" className="btn" onClick={resetDemoStudio} data-testid="reset-demo-btn">
            <RefreshCw size={15} />
            Reset Demo Studio Seed
          </button>
        </section>

        {/* Mode B: Local Export Analyzer */}
        <section className="card stack-md">
          <div className="row-between">
            <span className="badge badge-podcast">Mode B · Unlimited Public Visitors</span>
            {dataMode === 'export' && <span className="badge badge-ok">Active</span>}
          </div>
          <h2 className="card-title">Local Export Analyzer</h2>
          <p className="text-sm muted">
            Drop your Spotify <code>my_spotify_data.zip</code> or JSON files (<code>Streaming_History_Audio_*.json</code>, <code>endsong_*.json</code>, <code>StreamingHistory_*.json</code>, <code>YourLibrary.json</code>, <code>Playlist*.json</code>, <code>Marquee.json</code>, <code>Inferences.json</code>).
          </p>

          <div
            className={`dropzone ${dragging ? 'dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
            data-testid="export-dropzone"
          >
            <FileArchive size={28} style={{ color: 'var(--accent-podcast)', marginBottom: 8 }} />
            <div style={{ fontWeight: 600 }}>
              {isImporting ? 'Parsing off-main-thread with fflate Web Worker…' : 'Drop Spotify ZIP or JSON files here'}
            </div>
            <div className="text-xs muted" style={{ marginTop: 4 }}>
              100% browser-local · Never uploaded · PII stripped before IndexedDB save
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,.json"
              multiple
              className="sr-only"
              onChange={(e) => handleFiles(e.target.files)}
              data-testid="export-file-input"
            />
          </div>

          {importError && (
            <div className="callout callout-danger" role="alert">
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span className="text-sm">{importError}</span>
            </div>
          )}

          {importSummary && (
            <div className="callout callout-ok" data-testid="import-summary-card">
              <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="stack-sm">
                <strong className="text-sm">
                  Vault Ready: {formatNumber(importSummary.totalEventsKept)} streams kept ({importSummary.duplicatesRemoved} overlap dupes removed)
                </strong>
                <span className="text-xs font-mono">
                  {importSummary.musicEvents} music · {importSummary.podcastEvents} podcasts · {formatShortDate(importSummary.dateMin)} → {formatShortDate(importSummary.dateMax)}
                </span>
                <span className="text-xs">
                  PII Stripped before IndexedDB persistence: <strong>{piiTotal} fields</strong> (<code>ip_addr</code>, <code>user_agent_decrypted</code>, <code>username</code>).
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Mode C: Live Spotify Account (PKCE + BYO Client ID) */}
        <section className="card stack-md">
          <div className="row-between">
            <span className="badge badge-music">Mode C · Dec 2026 PKCE S256</span>
            {auth.status === 'connected' && <span className="badge badge-ok">Connected</span>}
          </div>
          <h2 className="card-title">Live Spotify Account</h2>
          <p className="text-sm muted">
            Because Spotify’s Dec 2026 Personal Tier limits new apps to the owner + 5 allowlisted users, you can enter your own free Spotify Developer Client ID (stored only in your browser).
          </p>

          <div className="field">
            <label className="field-label" htmlFor="byo-client-id">Spotify Client ID (BYO or Env)</label>
            <input
              id="byo-client-id"
              className="input font-mono"
              placeholder="e.g. 4a8f12c9b3e04f…"
              value={clientIdDraft}
              onChange={(e) => setClientIdDraft(e.target.value)}
            />
          </div>

          <div className="field">
            <span className="field-label">Canonical Redirect URI (add to Spotify Dashboard)</span>
            <div className="row">
              <input
                type="text"
                readOnly
                value={redirectUri}
                className="input font-mono text-xs"
                aria-label="Canonical Spotify Redirect URI"
              />
              <button type="button" className="btn btn-icon" onClick={() => void copyRedirectUri()} aria-label="Copy redirect URI">
                <Copy size={14} />
              </button>
            </div>
            <span className="text-xs muted">
              Local dev uses <code>http://127.0.0.1:5173/</code> (never <code>localhost</code>); production uses <code>https://brettadams.ca/soundcheck/</code>.
            </span>
          </div>

          {auth.status === 'allowlist_blocked' && (
            <div className="callout callout-warn" role="alert">
              <AlertTriangle size={18} style={{ flexShrink: 0 }} />
              <div className="stack-sm">
                <strong>HTTP 403 — Spotify Personal Tier Allowlist Limit</strong>
                <p className="text-xs">
                  Your Spotify account is not in this Client ID’s 5-user allowlist. Create a free app at developer.spotify.com, paste your own Client ID above, or use Local Export Analyzer (Mode B) with zero limits!
                </p>
              </div>
            </div>
          )}

          {auth.status === 'error' && auth.errorMessage && (
            <div className="callout callout-danger" role="alert">
              <AlertTriangle size={16} />
              <span className="text-xs">{auth.errorMessage}</span>
            </div>
          )}

          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleConnectLive()}
              disabled={!clientIdDraft.trim()}
              data-testid="pkce-connect-btn"
            >
              <KeyRound size={15} />
              Connect with PKCE S256
            </button>
            {auth.status === 'connected' && (
              <button type="button" className="btn" onClick={disconnectLive}>
                Disconnect
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Vault Management & Optional Enrichment */}
      <section className="grid-2">
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <div className="section-label">Browser Storage · soundcheckDB</div>
              <h2 className="card-title" style={{ marginTop: 4 }}>IndexedDB Privacy Vault</h2>
            </div>
            <Database size={18} className="muted" />
          </div>
          <p className="text-sm muted">
            All imported listening archives, virtual playlist folders, pinned playlists, and Undo snapshots stay strictly inside your browser’s IndexedDB. Zero server database, zero tracking.
          </p>
          <div className="row-wrap">
            <span className="badge">
              <CheckCircle2 size={12} />
              2015–2022 Skipped Heuristic Active
            </span>
            <span className="badge">
              <ShieldCheck size={12} />
              IP &amp; User-Agent Stripped
            </span>
          </div>
          <div>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => void purgeVault()} data-testid="purge-vault-btn">
              <Trash2 size={14} />
              Purge Local Vault &amp; Reset
            </button>
          </div>
        </div>

        <div className="card stack-md">
          <div>
            <div className="section-label">2026 Personal Tier Enrichment</div>
            <h2 className="card-title" style={{ marginTop: 4 }}>Optional MusicBrainz ISRC Lookup</h2>
          </div>
          <p className="text-sm muted">
            Spotify Personal Tier tokens no longer expose <code>/audio-features</code> or guarantee <code>Artist.genres</code>. Soundcheck derives sonic profiles locally via taxonomy &amp; era signals, and can optionally enrich missing tags via public MusicBrainz ISRC lookup.
          </p>
          <label className="row" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={musicBrainzEnabled}
              onChange={(e) => setMusicBrainzEnabled(e.target.checked)}
            />
            <span className="text-sm">Enable optional MusicBrainz ISRC metadata enrichment</span>
          </label>
        </div>
      </section>
    </div>
  );
};
