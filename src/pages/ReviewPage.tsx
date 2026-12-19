import { vi } from '../i18n/vi';

export default function ReviewPage() {
  return (
    <section>
      <h1 className="text-2xl font-bold">{vi.pages.review.title}</h1>
      <p className="mt-2 text-slate-600">{vi.pages.review.comingSoon}</p>
    </section>
  );
}
