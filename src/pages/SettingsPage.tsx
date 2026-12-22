import PreferencesSection from '../components/settings/PreferencesSection';
import { vi } from '../i18n/vi';

export default function SettingsPage() {
  return (
    <section className="max-w-[40rem]">
      <h1 className="text-2xl font-bold">{vi.pages.settings.title}</h1>
      <PreferencesSection />
    </section>
  );
}
