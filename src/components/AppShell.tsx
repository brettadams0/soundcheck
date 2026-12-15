import React from 'react';
import {
  BarChart3,
  Database,
  Disc3,
  Headphones,
  History,
  Home,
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
import { AuditionBar } from './AuditionBar';
import { GuidedWizardModal } from './GuidedWizardModal';

const NAV_ITEMS: { path: RoutePath; label: string; short: string; icon: React.FC<{ size?: number }>; accent?: 'music' | 'podcast' }[] = [
  { path: '/', label: 'Home', short: 'Home', icon: Home },
  { path: '/analytics', label: 'Analytics', short: 'Stats', icon: BarChart3, accent: 'music' },
  { path: '/workbench', label: 'Workbench', short: 'Music', icon: SlidersHorizontal, accent: 'music' },
  { path: '/podcasts', label: 'Podcasts', short: 'Pods', icon: Headphones, accent: 'podcast' },
  { path: '/share', label: 'Share Studio', short: 'Share', icon: Share2 },
  { path: '/data', label: 'Data & Connect', short: 'Data', icon: Database },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    route,
    navigate,
    dataMode,
    uxMode,
    setUxMode,
    theme,
    setTheme,
    actionHistory,
    setHistoryOpen,
    auditionItem,
    toasts,
    undoAction,
  } = useSoundcheck();

  const activeUndoCount = actionHistory.filter((a) => !a.undone).length;

  return (
    <div className={`app-shell ${auditionItem ? 'has-audition' : ''}`}>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="top-header">
        <div className="top-header-inner">
          <a
            href="#/"
            className="brand-lockup"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
          >
            <span className="brand-mark" aria-hidden="true">
              <Disc3 size={18} color="#F0643C" />
            </span>
            <span>
              <span className="brand-name">Soundcheck</span>
              <span className="brand-tag">Listening Tape Studio</span>
            </span>
          </a>

          <nav className="primary-nav" aria-label="Primary navigation">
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
          </nav>

          <div className="header-controls">
            <button
              type="button"
              className="mode-indicator"
              onClick={() => navigate('/data')}
              title="Switch Data Mode (Demo Studio / Local Export / Live Spotify)"
              data-testid="data-mode-pill"
            >
              <span className={`mode-dot ${dataMode}`} aria-hidden="true" />
              <span className="mode-indicator-label">
                {dataMode === 'demo' ? 'Demo Tape' : dataMode === 'export' ? 'Local Export' : 'Live Spotify'}
              </span>
            </button>

            <div className="speed-toggle" role="group" aria-label="Experience mode">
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
              aria-label="Open action history and undo snapshots"
              data-testid="history-btn"
            >
              <History size={15} />
              <span className="font-mono">{activeUndoCount}</span>
            </button>

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => setTheme(theme === 'paper' ? 'tape' : 'paper')}
              aria-label={theme === 'paper' ? 'Switch to Studio Tape dark theme' : 'Switch to Liner Paper light theme'}
              title={theme === 'paper' ? 'Studio Tape (Dark)' : 'Liner Paper (Light)'}
              data-testid="theme-toggle-btn"
            >
              {theme === 'paper' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="main-content">
        {children}
      </main>

      <footer className="app-footer">
        <div className="app-footer-inner">
          <div className="row-wrap">
            <span>Soundcheck — Your Spotify listening tape, decoded, curated, and cleaned.</span>
            <span className="badge">100% Client-Side</span>
          </div>
          <div className="footer-links">
            <a href="https://open.spotify.com/" target="_blank" rel="noopener noreferrer">
              Open in Spotify
            </a>
            <a href="https://brettadams.ca/" target="_blank" rel="noopener noreferrer">
              brettadams.ca
            </a>
            <span>Not affiliated with Spotify AB.</span>
          </div>
        </div>
      </footer>

      <nav className="mobile-nav" aria-label="Mobile navigation">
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
      </nav>

      <DryRunModal />
      <ActionHistoryDrawer />
      <EntityDetailDrawer />
      <GuidedWizardModal />
      <AuditionBar />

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
