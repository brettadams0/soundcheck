import React, { Suspense, lazy } from 'react';
import { Disc3 } from 'lucide-react';
import { SoundcheckProvider, useSoundcheck } from './store/SoundcheckContext';
import { AppShell } from './components/AppShell';
import { HomePage } from './pages/HomePage';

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
    <Disc3 size={28} className="route-loading-disc" aria-hidden="true" />
    <span>Cueing studio tape…</span>
  </div>
);

const RouteView: React.FC = () => {
  const { route } = useSoundcheck();
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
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
            return <DataPage />;
          case '/':
          default:
            return <HomePage />;
        }
      })()}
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
