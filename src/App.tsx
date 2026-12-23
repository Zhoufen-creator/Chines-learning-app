import { Navigate, Route, Routes } from 'react-router';
import AppShell from './components/AppShell';
import SettingsSync from './components/SettingsSync';
import DictionaryPage from './pages/DictionaryPage';
import JourneyPage from './pages/JourneyPage';
import LessonPage from './pages/LessonPage';
import LoginCallbackPage from './pages/LoginCallbackPage';
import LoginPage from './pages/LoginPage';
import ProgressPage from './pages/ProgressPage';
import ReviewPage from './pages/ReviewPage';
import SettingsPage from './pages/SettingsPage';
import TodayPage from './pages/TodayPage';

export default function App() {
  return (
    <AppShell>
      <SettingsSync />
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
    </AppShell>
  );
}
