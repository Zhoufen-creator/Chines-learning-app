import { vi } from '../i18n/vi';

export default function DictionaryPage() {
  return (
    <section>
      <h1 className="text-2xl font-bold">{vi.pages.dictionary.title}</h1>
      <p className="mt-2 text-slate-600">{vi.pages.dictionary.comingSoon}</p>
    </section>
  );
}
