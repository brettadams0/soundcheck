import React from 'react';
import {
  BarChart3,
  Database,
  Headphones,
  History,
  Home,
  LogIn,
  LogOut,
  Moon,
  Share2,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import type { RoutePath } from '../types/domain';
import { DryRunModal } from './DryRunModal';
import { ActionHistoryDrawer } from './ActionHistoryDrawer';
import { EntityDetailDrawer } from './EntityDetailDrawer';
import { GuidedWizardModal } from './GuidedWizardModal';

const NAV_ITEMS: { path: RoutePath; label: string; short: string; icon: React.FC<{ size?: number }>; accent?: 'music' | 'podcast' }[] = [
  { path: '/', label: 'Home', short: 'Home', icon: Home },
  { path: '/analytics', label: 'Analytics', short: 'Stats', icon: BarChart3, accent: 'music' },
  { path: '/workbench', label: 'Workbench', short: 'Music', icon: SlidersHorizontal, accent: 'music' },
  { path: '/podcasts', label: 'Podcasts', short: 'Pods', icon: Headphones, accent: 'podcast' },
  { path: '/share', label: 'Share', short: 'Share', icon: Share2 },
  { path: '/data', label: 'Data', short: 'Data', icon: Database },
];

const PORTFOLIO_LINKS = [
  { href: 'https://github.com/brettadams0/soundcheck', label: 'Source' },
  { href: 'https://brettadams.ca/assets/resume/Resume_BrettAdams.pdf', label: 'Résumé' },
];

const portfolioLinks = PORTFOLIO_LINKS.map(({ href, label }) => <a key={href} href={href}>{label}</a>);

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SP';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    route,
    navigate,
    dataMode,
    profile,
    auth,
    hasConfiguredClientId,
    signInWithSpotify,
    disconnectLive,
    isSyncingLive,
    syncProgress,
    uxMode,
    setUxMode,
    theme,
    setTheme,
    activeWizardId,
    pendingMutation,
    actionHistory,
    setHistoryOpen,
    restoring,
    toasts,
    undoAction,
  } = useSoundcheck();

  const empty = restoring || dataMode === 'empty';
  const activeUndoCount = actionHistory.filter((a) => !a.undone).length;
  const isLiveSignedIn = dataMode === 'live' && auth.status === 'connected';
  const syncPct = syncProgress
    ? Math.min(100, Math.round((syncProgress.completedSteps / Math.max(1, syncProgress.totalSteps)) * 100))
    : 0;

  return (
    <div data-mode={uxMode} className="app-shell" data-empty={empty}>
      <a href="#main-content" className="ba-skip" onClick={event => {
        event.preventDefault();
        document.getElementById('main-content')?.focus();
      }}>
        Skip to main content
      </a>
      <nav className="ba-bar" aria-label="Brett Adams">
        <a className="ba-home" href="https://brettadams.ca/#projects">
          <span aria-hidden="true">←</span> Brett Adams
        </a>
        <span className="ba-here">Soundcheck</span>
        <div className="ba-links">{portfolioLinks}</div>
        <details className="ba-more" onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.stopPropagation();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }}>
          <summary>Links</summary>
          <div>{portfolioLinks}</div>
        </details>
      </nav>

      <header className="top-header">
        <div className="top-header-inner">
          <div className="brand-group">
            <a
              href="#/"
              className="brand-lockup"
              onClick={(e) => {
                e.preventDefault();
                navigate('/');
              }}
            >
              <span className="brand-mark" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <rect x="2" y="8" width="2.6" height="6" rx="1" fill="#F06A42" />
                  <rect x="6.7" y="3" width="2.6" height="11" rx="1" fill="var(--ink-inverse)" />
                  <rect x="11.4" y="5.5" width="2.6" height="8.5" rx="1" fill="#52B7B3" />
                </svg>
              </span>
              <span className="brand-name">Soundcheck</span>
            </a>
          </div>

          {!empty && <nav className="primary-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = route === item.path;
              return (
                <a
                  key={item.path}
                  href={`#${item.path}`}
                  className={`nav-link ${isActive ? 'active' : ''}`}
                  data-accent={item.accent}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(item.path);
                  }}
                >
                  <Icon size={15} />
                  {item.label}
                </a>
              );
            })}
          </nav>}

          <div className="header-controls">
            {!empty && <>
            {isLiveSignedIn ? (
              <>
                <button
                  type="button"
                  className="mode-indicator"
                  onClick={() => navigate('/data')}
                  title={`Signed in as ${profile.displayName}`}
                  data-testid="data-mode-pill"
                >
                  <span className="mode-dot live" aria-hidden="true" />
                  {profile.avatarUrl ? (
                    <img
                      src={profile.avatarUrl}
                      alt=""
                      className="user-avatar-chip"
                      crossOrigin="anonymous"
                    />
                  ) : (
                    <span className="user-initials-chip" aria-hidden="true">
                      {getInitials(profile.displayName)}
                    </span>
                  )}
                  <span className="mode-indicator-label">{profile.displayName}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={disconnectLive}
                  aria-label="Sign out of Spotify"
                  title="Sign out"
                  data-testid="header-signout-btn"
                >
                  <LogOut size={15} />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="mode-indicator"
                  onClick={() => navigate('/data')}
                  title="Manage data source"
                  data-testid="data-mode-pill"
                >
                  <span className={`mode-dot ${dataMode}`} aria-hidden="true" />
                  <span className="mode-indicator-label">
                    {dataMode === 'sample' ? 'Practice' : 'Local export'}
                  </span>
                </button>

                {hasConfiguredClientId && dataMode !== 'sample' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-spotify"
                    onClick={() => void signInWithSpotify()}
                    aria-label="Sign in with Spotify"
                    title="Sign in with Spotify"
                    data-testid="header-signin-btn"
                  >
                    <LogIn size={14} />
                    <span className="header-signin-label">Sign in</span>
                  </button>
                )}
              </>
            )}

            <div className="speed-toggle" role="group" aria-label="Interface mode" title="Guided walks you through edits. Power adds shortcuts and bulk tools.">
              <button
                type="button"
                className={`speed-btn ${uxMode === 'guided' ? 'active' : ''}`}
                onClick={() => setUxMode('guided')}
                aria-pressed={uxMode === 'guided'}
                data-testid="ux-guided-btn"
              >
                Guided
              </button>
              <button
                type="button"
                className={`speed-btn ${uxMode === 'power' ? 'active' : ''}`}
                onClick={() => setUxMode('power')}
                aria-pressed={uxMode === 'power'}
                data-testid="ux-power-btn"
              >
                Power
              </button>
            </div>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setHistoryOpen(true)}
              aria-label={`${activeUndoCount} edits · Open action history and undo snapshots`}
              data-testid="history-btn"
            >
              <History size={14} />
              <span className="font-mono">{activeUndoCount}</span>
            </button>

            </>}
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => setTheme(theme === 'paper' ? 'tape' : 'paper')}
              aria-label={theme === 'paper' ? 'Switch to dark theme' : 'Switch to light theme'}
              title={theme === 'paper' ? 'Dark theme (Studio Tape)' : 'Light theme (Liner Paper)'}
              data-testid="theme-toggle-btn"
            >
              {theme === 'paper' ? <Moon size={15} /> : <Sun size={15} />}
            </button>
          </div>
        </div>
      </header>

      {isSyncingLive && syncProgress && (
        <div className="sync-ribbon" role="status" aria-live="polite" data-testid="live-sync-ribbon">
          <div className="sync-ribbon-inner">
            <div className="row" style={{ gap: 10 }}>
              <span className="eq-bars is-playing" style={{ color: 'var(--status-ok)' }} aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span>{syncProgress.stage}</span>
            </div>
            <div className="row" style={{ gap: 10, minWidth: 160 }}>
              <div className="progress-track flex-1" style={{ width: 120 }} role="progressbar"
                aria-label="Spotify library sync" aria-valuenow={syncPct}>
                <div className="progress-fill ok" style={{ width: `${syncPct}%` }} />
              </div>
              <span className="font-mono text-xs muted">{syncPct}%</span>
            </div>
          </div>
        </div>
      )}

      <main onKeyDown={event => {
        if (!(event.target instanceof HTMLElement) || event.target.role !== 'tab') return;
        const tabs = Array.from(event.target.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]:not(:disabled)') ?? []);
        const current = tabs.indexOf(event.target);
        if (current < 0) return;
        const next = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const tab = tabs[(next + tabs.length) % tabs.length]!;
        tab.focus();
        tab.click();
      }} tabIndex={-1} id="main-content" className="main-content">
        {children}
      </main>

      <footer className="app-footer">
        <div className="app-footer-inner">
          <div className="row-wrap">
            <span>Soundcheck · Client-side Spotify analytics and library tools</span>
            <span className="badge">Browser-local</span>
          </div>
          <div className="footer-links">
            <a href="https://brettadams.ca/">← brettadams.ca</a>
            <a href="https://github.com/brettadams0/soundcheck" target="_blank" rel="noopener noreferrer">
              Source
            </a>
            <a href="https://open.spotify.com/" target="_blank" rel="noopener noreferrer">
              Spotify
            </a>
            <span>Not affiliated with Spotify AB.</span>
          </div>
        </div>
      </footer>

      {!empty && <nav className="mobile-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = route === item.path;
          return (
            <a
              key={item.path}
              href={`#${item.path}`}
              className={`mobile-nav-link ${isActive ? 'active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                navigate(item.path);
              }}
            >
              <Icon size={17} />
              <span>{item.short}</span>
            </a>
          );
        })}
      </nav>}

      {pendingMutation && <DryRunModal />}
      <ActionHistoryDrawer />
      <EntityDetailDrawer />
      {activeWizardId && <GuidedWizardModal />}

      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              <span>{t.text}</span>
              {t.actionId && (
                <button
                  type="button"
                  className="toast-undo"
                  onClick={() => void undoAction(t.actionId!)}
                >
                  Undo
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
