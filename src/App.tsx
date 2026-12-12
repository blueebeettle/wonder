import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ExplorationSessionProvider } from './contexts/ExplorationSessionContext';
import { AppLayout } from './layouts/AppLayout';
import { ChallengesPage } from './pages/ChallengesPage';
import { ExplorePage } from './pages/ExplorePage';
import { HomePage } from './pages/HomePage';
import { ProfilePage } from './pages/ProfilePage';
import { SavedPage } from './pages/SavedPage';
import { TrailsPage } from './pages/TrailsPage';

export function App() {
  return (
    <BrowserRouter>
      <ExplorationSessionProvider>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/explore" element={<ExplorePage />} />
            <Route path="/trails" element={<TrailsPage />} />
            <Route path="/saved" element={<SavedPage />} />
            <Route path="/challenges" element={<ChallengesPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </ExplorationSessionProvider>
    </BrowserRouter>
  );
}

export default App;
