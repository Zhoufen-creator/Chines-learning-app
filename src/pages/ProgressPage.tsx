import { vi } from '../i18n/vi';

export default function ProgressPage() {
  return (
    <section>
      <h1 className="text-2xl font-bold">{vi.pages.progress.title}</h1>
      <p className="mt-2 text-slate-600">{vi.pages.progress.comingSoon}</p>
    </section>
  );
}
