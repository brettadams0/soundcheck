import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  FileArchive,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import { getCanonicalRedirectUri } from '../data/auth';
import { formatNumber, formatShortDate } from '../utils/format';

export const DataPage: React.FC = () => {
  const {
    dataMode,
    switchDataMode,
    resetDemoStudio,
    profile,
    streams,
    library,
    importSummary,
    hasExportVault,
    isImporting,
    importError,
    importFiles,
    purgeVault,
    auth,
    hasEnvClientId,
    setClientId,
    signInWithSpotify,
    disconnectLive,
    refreshLiveSync,
    isSyncingLive,
    syncProgress,
    liveAnalyticsScope,
    setLiveAnalyticsScope,
    musicBrainzEnabled,
    setMusicBrainzEnabled,
    pushToast,
  } = useSoundcheck();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [clientIdDraft, setClientIdDraft] = useState(auth.clientId);
  const redirectUri = getCanonicalRedirectUri();

  useEffect(() => {
    setClientIdDraft(auth.clientId);
  }, [auth.clientId]);

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    void importFiles(Array.from(fileList));
  };

  const handleConnectLive = async () => {
    const activeId = clientIdDraft.trim() || auth.clientId.trim();
    if (clientIdDraft.trim()) {
      setClientId(clientIdDraft.trim());
    }
    await signInWithSpotify(activeId);
  };

  const copyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      pushToast('Copied redirect URI.');
    } catch {
      pushToast(`Redirect URI: ${redirectUri}`);
    }
  };

  const piiTotal = importSummary
    ? Object.values(importSummary.piiFieldsStripped).reduce((a, b) => a + b, 0)
    : 0;

  const showAdvancedOpenByDefault = !hasEnvClientId || auth.status === 'allowlist_blocked';
  const syncPct = syncProgress
    ? Math.min(100, Math.round((syncProgress.completedSteps / Math.max(1, syncProgress.totalSteps)) * 100))
    : 0;

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div>
          <h1 className="page-title">Data &amp; Spotify Connection</h1>
          <p className="page-subtitle">
            Sign in with your Spotify account, upload a local Spotify export ZIP, or explore the sample library. Everything runs in your browser.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className={`btn btn-sm ${dataMode === 'live' ? 'btn-spotify' : ''}`}
            onClick={() => void switchDataMode('live')}
            disabled={auth.status !== 'connected'}
          >
            Live Spotify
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
            className={`btn btn-sm ${dataMode === 'demo' ? 'btn-ink' : ''}`}
            onClick={() => void switchDataMode('demo')}
            data-testid="switch-mode-demo"
          >
            Sample Data
          </button>
        </div>
      </header>

      <div className="grid-3">
        {/* Live Spotify Account */}
        <section className="card stack-md">
          <div className="row-between">
            <h2 className="card-title">Spotify Account</h2>
            {auth.status === 'connected' && <span className="badge badge-ok">Connected</span>}
          </div>
          <p className="text-sm muted">
            Connect directly with Spotify PKCE OAuth to load your top charts, recent plays, liked songs, playlists, and podcast queue — and apply safe edits with undo.
          </p>

          {auth.status === 'connected' ? (
            <div className="callout callout-ok">
              <div className="stack-sm flex-1">
                <strong className="text-sm">Signed in as {profile.displayName}</strong>
                <span className="text-xs muted">
                  Tokens stay in your browser and refresh automatically.
                </span>
              </div>
            </div>
          ) : null}

          {isSyncingLive && syncProgress && (
            <div className="callout">
              <div className="stack-sm flex-1">
                <div className="row-between text-xs">
                  <span>{syncProgress.stage}</span>
                  <span className="font-mono">{syncPct}%</span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill ok" style={{ width: `${syncPct}%` }} />
                </div>
              </div>
            </div>
          )}

          {auth.status === 'allowlist_blocked' && (
            <div className="callout callout-warn" role="alert">
              <AlertTriangle size={18} style={{ flexShrink: 0 }} />
              <div className="stack-sm">
                <strong>Spotify app allowlist limit</strong>
                <p className="text-xs">
                  This app is in Spotify development mode, so only allowlisted accounts can sign in directly. You can upload your Spotify export ZIP next door (works for anyone) or plug in your own free Spotify Client ID below.
                </p>
              </div>
            </div>
          )}

          {auth.status === 'error' && auth.errorMessage && (
            <div className="callout callout-danger" role="alert">
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span className="text-xs">{auth.errorMessage}</span>
            </div>
          )}

          <div className="row-wrap">
            {auth.status === 'connected' ? (
              <>
                <button
                  type="button"
                  className="btn btn-spotify"
                  onClick={() => void refreshLiveSync()}
                  disabled={isSyncingLive}
                >
                  <RefreshCw size={14} />
                  {isSyncingLive ? 'Syncing…' : 'Sync now'}
                </button>
                <button type="button" className="btn" onClick={disconnectLive} data-testid="disconnect-live-btn">
                  <LogOut size={14} />
                  Sign out
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-spotify"
                onClick={() => void handleConnectLive()}
                disabled={!clientIdDraft.trim() && !auth.clientId.trim()}
                data-testid="pkce-connect-btn"
              >
                <LogIn size={15} />
                Sign in with Spotify
              </button>
            )}
          </div>

          {dataMode === 'live' && hasExportVault && (
            <div className="callout">
              <div className="stack-sm flex-1">
                <strong className="text-xs">Hybrid mode available</strong>
                <span className="text-xs muted">
                  Combine your live Spotify library with your local export archive for multi-year charts.
                </span>
                <div className="tabs" style={{ alignSelf: 'flex-start' }}>
                  <button
                    type="button"
                    className={`tab-btn ${liveAnalyticsScope === 'live_api' ? 'active' : ''}`}
                    onClick={() => void setLiveAnalyticsScope('live_api')}
                  >
                    Live API
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${liveAnalyticsScope === 'hybrid_export' ? 'active' : ''}`}
                    onClick={() => void setLiveAnalyticsScope('hybrid_export')}
                  >
                    Hybrid Archive
                  </button>
                </div>
              </div>
            </div>
          )}

          <details
            className="advanced-disclosure"
            open={showAdvancedOpenByDefault}
            data-testid="byo-client-disclosure"
          >
            <summary>
              <span>Advanced: Self-hosted Spotify Client ID</span>
              <ChevronDown size={14} />
            </summary>
            <div className="stack-sm">
              <div className="field">
                <label className="field-label" htmlFor="byo-client-id">Spotify Client ID</label>
                <input
                  id="byo-client-id"
                  className="input font-mono text-xs"
                  placeholder="Paste Client ID from developer.spotify.com"
                  value={clientIdDraft}
                  onChange={(e) => {
                    setClientIdDraft(e.target.value);
                    setClientId(e.target.value);
                  }}
                />
              </div>

              <div className="field">
                <span className="field-label">Redirect URI (add to Spotify Dashboard)</span>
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
                  Local dev uses <code>127.0.0.1</code> (Spotify rejects <code>localhost</code>).
                </span>
              </div>
            </div>
          </details>
        </section>

        {/* Local Export ZIP / JSON */}
        <section className="card stack-md">
          <div className="row-between">
            <h2 className="card-title">Spotify Export ZIP</h2>
            {dataMode === 'export' && <span className="badge badge-ok">Active</span>}
          </div>
          <p className="text-sm muted">
            Drop <code>my_spotify_data.zip</code> or Extended Streaming History JSON files. Works without signing in — or pair it with a live Spotify session for full multi-year history.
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
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            data-testid="export-dropzone"
          >
            <FileArchive size={26} style={{ color: 'var(--accent-podcast)', marginBottom: 8 }} />
            <div style={{ fontWeight: 600 }}>
              {isImporting ? 'Reading files in a Web Worker…' : 'Drop Spotify ZIP or JSON files here'}
            </div>
            <div className="text-xs muted" style={{ marginTop: 4 }}>
              Parsed locally · Never uploaded · PII stripped before saving
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,.json"
              multiple
              className="sr-only"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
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
                  {formatNumber(importSummary.totalEventsKept)} streams kept ({importSummary.duplicatesRemoved} overlap dupes removed)
                </strong>
                <span className="text-xs font-mono">
                  {importSummary.musicEvents} music · {importSummary.podcastEvents} podcasts · {formatShortDate(importSummary.dateMin)} → {formatShortDate(importSummary.dateMax)}
                </span>
                <span className="text-xs">
                  Stripped <strong>{piiTotal} fields</strong> (<code>ip_addr</code>, <code>user_agent_decrypted</code>, <code>username</code>) before saving to IndexedDB.
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Sample Library */}
        <section className="card stack-md">
          <div className="row-between">
            <h2 className="card-title">Sample Library</h2>
            {dataMode === 'demo' && <span className="badge badge-ok">Active</span>}
          </div>
          <p className="text-sm muted">
            A built-in 2022–2026 listening archive with 4,680+ music and podcast plays, liked songs, duplicate tracks, 12 playlists, 16 shows, and 48 saved episodes.
          </p>
          <div className="callout">
            <div className="stack-sm">
              <div className="text-xs font-mono">
                Plays: {formatNumber(streams.length)} · Likes: {library.likedTracks.length} · Playlists: {library.playlists.length}
              </div>
              <div className="text-xs muted">Every dry-run diff, playlist tool, and undo snapshot works identically here.</div>
            </div>
          </div>
          <div>
            <button type="button" className="btn" onClick={resetDemoStudio} data-testid="reset-demo-btn">
              <RefreshCw size={14} />
              Reset sample library
            </button>
          </div>
        </section>
      </div>

      {/* Browser Storage & Optional Enrichment */}
      <section className="grid-2">
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <h2 className="card-title">Browser storage</h2>
              <p className="card-subtitle">IndexedDB privacy vault</p>
            </div>
            <Database size={18} className="muted" />
          </div>
          <p className="text-sm muted">
            Imported archives, virtual folders, pinned playlists, and undo snapshots stay in your browser’s IndexedDB. Nothing is sent to a server.
          </p>
          <div className="row-wrap">
            <span className="badge">
              <CheckCircle2 size={12} />
              2015–2022 skip heuristic
            </span>
            <span className="badge">
              <ShieldCheck size={12} />
              IP &amp; user-agent stripped
            </span>
          </div>
          <div>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => void purgeVault()} data-testid="purge-vault-btn">
              <Trash2 size={14} />
              Clear local vault
            </button>
          </div>
        </div>

        <div className="card stack-md">
          <div>
            <h2 className="card-title">MusicBrainz ISRC lookup</h2>
            <p className="card-subtitle">Optional tag enrichment</p>
          </div>
          <p className="text-sm muted">
            Soundcheck estimates sonic profiles locally from genre tags, release era, and track length. Enable optional public MusicBrainz lookups if you want extra genre tags for unlabelled tracks.
          </p>
          <label className="row" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={musicBrainzEnabled}
              onChange={(e) => setMusicBrainzEnabled(e.target.checked)}
            />
            <span className="text-sm">Enable optional MusicBrainz ISRC metadata lookup</span>
          </label>
        </div>
      </section>
    </div>
  );
};
