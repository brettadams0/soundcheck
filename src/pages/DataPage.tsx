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
  const { uxMode,
    dataMode,
    switchDataMode,
    profile,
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
    library,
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
    if (isImporting || !fileList || fileList.length === 0) return;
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
          {uxMode === 'guided' ? (
            <p className="page-subtitle" data-testid="guided-hint">Manage your Spotify connection, refresh your library and review data access.</p>
          ) : (
            <div className="power-tools" data-testid="power-tools">
              <strong>Power</strong>
              <button type="button" className="btn btn-sm" onClick={() => { fileInputRef.current?.click() }}>{'Import files'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { const details = document.querySelector('details'); if (details) { details.open = true; details.querySelector('input')?.focus() } }}>{'Client ID'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { document.querySelector('[data-testid=purge-vault-btn]')?.scrollIntoView() }}>{'Storage'}</button>
            </div>
          )}
        </div>
        <div className="page-actions">
          <button
            type="button"
            className={`btn btn-sm ${dataMode === 'live' ? 'btn-spotify' : ''}`}
            onClick={() => void switchDataMode('live')}
            disabled={auth.status !== 'connected' || isSyncingLive || dataMode === 'live'}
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
        </div>
      </header>

      <div className="grid-2">
        {/* Live Spotify Account */}
        <section className="card stack-md">
          <div className="row-between">
            <h2 className="card-title">Spotify Account</h2>
            {auth.status === 'connected' && <span className="badge badge-ok">Connected</span>}
          </div>
          <p className="text-sm muted">
            Sign in to see your top artists, recent music, saved episodes and playlists. Preview changes before applying them to Spotify.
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
                  Spotify Personal access is limited to the app owner and up to five people they approve. Explore the practice library or import an export without signing in. If you have your own Spotify app, you can connect its client ID below.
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
            open={uxMode === 'power' || showAdvancedOpenByDefault}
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
            Choose your Spotify account data and Extended Streaming History together to include likes, playlists and plays. Each import replaces the previous local archive.
          </p>

          <details className="archive-help text-sm">
            <summary>How to check older likes</summary>
            <ol>
              <li>Request <strong>Extended streaming history</strong> in <a href="https://www.spotify.com/account/privacy/" target="_blank" rel="noreferrer">Spotify privacy settings</a>.</li>
              <li>When your download arrives, drop the complete ZIP here, or select all audio history JSON files together.</li>
              <li>Stay signed in to use your saved dates. Check that this is the same account, then open Review old likes. A recent matching archive must cover the window you choose.</li>
            </ol>
            <p>Importing files alone never changes Spotify. Review individual matches before confirming any removal.</p>
          </details>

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
              {isImporting ? 'Reading your archive in this browser…' : 'Drop Spotify ZIP or JSON files here'}
            </div>
            <div className="text-xs muted" style={{ marginTop: 4 }}>
              Parsed locally · Never uploaded · PII stripped before saving
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,.json"
              multiple
              hidden
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
              aria-label="Upload Spotify ZIP or JSON files"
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
            <h2 className="card-title">What your library covers</h2>
            <p className="card-subtitle">Recording codes and listening estimates</p>
          </div>
          {dataMode === 'live' && <>
            <p className="text-sm">{formatNumber(library.likedTracks.length)} likes · {library.playlists.filter(p => !p.itemsPending).length} of {library.playlists.length} playlists loaded · {library.savedEpisodes.length} saved episodes</p>
            <p className="text-sm muted">Sync reads up to 2,000 likes, 500 episodes and 200 each of playlists, albums, artists and shows. It checks recent episodes for up to 15 shows. Select a playlist in Workbench to load its tracks when available.</p>
          </>}
          <p className="text-sm muted">
            Duplicate checks use Spotify IDs and any recording codes (ISRCs) in your data. Similar titles are optional. No third-party lookup is needed.
          </p>
          <p className="text-sm muted">Genre, sound and listening age are estimates from metadata and listening patterns. Soundcheck does not analyze audio.</p>
        </div>
      </section>
    </div>
  );
};
