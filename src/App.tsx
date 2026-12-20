import React, { Suspense, lazy } from 'react';
import { SoundcheckProvider, useSoundcheck } from './store/SoundcheckContext';
import { AppShell } from './components/AppShell';
import { Welcome } from './pages/Welcome';
import { HomePage } from './pages/HomePage';
import { SpotifyRankings } from './components/SpotifyRankings';

const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })),
);
const WorkbenchPage = lazy(() =>
  import('./pages/WorkbenchPage').then((m) => ({ default: m.WorkbenchPage })),
);
const PodcastsPage = lazy(() =>
  import('./pages/PodcastsPage').then((m) => ({ default: m.PodcastsPage })),
);
const SharePage = lazy(() =>
  import('./pages/SharePage').then((m) => ({ default: m.SharePage })),
);
const DataPage = lazy(() =>
  import('./pages/DataPage').then((m) => ({ default: m.DataPage })),
);

const RouteLoadingFallback: React.FC = () => (
  <div className="route-loading" role="status" aria-live="polite">
    <span className="eq-bars is-playing" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
    <span>Loading Soundcheck…</span>
    <span className="loading-grooves" aria-hidden="true"><i /><i /><i /></span>
  </div>
);

const RouteView: React.FC = () => {
  const { route, dataMode, restoring, rankingsPreview } = useSoundcheck();
  if (restoring && rankingsPreview) return <SpotifyRankings rankings={rankingsPreview} />;
  if (restoring) return <RouteLoadingFallback />;
  if (dataMode === 'empty' && route !== '/data') return <Welcome />;
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <div key={route} className="route-stage">
        {(() => {
          switch (route) {
            case '/analytics':
              return <AnalyticsPage />;
            case '/workbench':
              return <WorkbenchPage />;
            case '/podcasts':
              return <PodcastsPage />;
            case '/share':
              return <SharePage />;
            case '/data':
              if (dataMode === 'sample') return (
                <section className="card stack-md">
                  <h1 className="page-title">Practice library</h1>
                  <p>These songs, playlists and plays are examples. Exit to sign in or import your Spotify files. Practice edits disappear when you exit or reload.</p>
                  <div><a className="btn btn-primary" href={window.location.pathname} onClick={event => {
                    event.preventDefault();
                    window.history.replaceState(null, '', window.location.pathname);
                    window.location.reload();
                  }}>Exit practice</a></div>
                </section>
              );
              return <DataPage />;
            case '/':
            default:
              return <HomePage />;
          }
        })()}
      </div>
    </Suspense>
  );
};

export const App: React.FC = () => {
  return (
    <SoundcheckProvider>
      <AppShell>
        <RouteView />
      </AppShell>
    </SoundcheckProvider>
  );
};

export default App;
