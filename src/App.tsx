import React from 'react';
import { SoundcheckProvider, useSoundcheck } from './store/SoundcheckContext';
import { AppShell } from './components/AppShell';
import { HomePage } from './pages/HomePage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { WorkbenchPage } from './pages/WorkbenchPage';
import { PodcastsPage } from './pages/PodcastsPage';
import { SharePage } from './pages/SharePage';
import { DataPage } from './pages/DataPage';

const RouteView: React.FC = () => {
  const { route } = useSoundcheck();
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
