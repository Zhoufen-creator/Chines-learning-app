import { vi } from '../i18n/vi';

export default function TodayPage() {
  return (
    <section>
      <h1 className="text-2xl font-bold">{vi.pages.today.title}</h1>
      <p className="mt-2 text-slate-600">{vi.pages.today.comingSoon}</p>
    </section>
  );
}
