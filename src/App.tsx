import { Navigate, Route, Routes, useLocation } from 'react-router';
import AppShell from './components/AppShell';
import { lazyPage, RouteBoundary } from './components/RouteFallback';
import SettingsSync from './components/SettingsSync';
import TodayPage from './pages/TodayPage';

// Every page except Today is its own chunk, loaded when first opened (NFR-2).
const JourneyPage = lazyPage(() => import('./pages/JourneyPage'));
const LessonPage = lazyPage(() => import('./pages/LessonPage'));
const ReviewPage = lazyPage(() => import('./pages/ReviewPage'));
const DictionaryPage = lazyPage(() => import('./pages/DictionaryPage'));
const ProgressPage = lazyPage(() => import('./pages/ProgressPage'));
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'));
const LoginPage = lazyPage(() => import('./pages/LoginPage'));
const LoginCallbackPage = lazyPage(() => import('./pages/LoginCallbackPage'));

export default function App() {
  const { pathname } = useLocation();
  return (
    <AppShell>
      <SettingsSync />
      <RouteBoundary resetKey={pathname}>
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route
            path="/hanh-trinh"
            element={<Navigate to="/hanh-trinh/1" replace />}
          />
          <Route path="/hanh-trinh/:level" element={<JourneyPage />} />
          <Route path="/bai/:lessonId/:part?" element={<LessonPage />} />
          <Route path="/on-tap" element={<ReviewPage />} />
          <Route path="/tu-dien" element={<DictionaryPage />} />
          <Route path="/tien-do" element={<ProgressPage />} />
          <Route path="/cai-dat" element={<SettingsPage />} />
          <Route path="/dang-nhap" element={<LoginPage />} />
          <Route path="/dang-nhap/xong" element={<LoginCallbackPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </RouteBoundary>
    </AppShell>
  );
}
