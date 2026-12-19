import { useParams } from 'react-router';
import { vi } from '../i18n/vi';

export default function JourneyPage() {
  const { level } = useParams();
  return (
    <section>
      <h1 className="text-2xl font-bold">{vi.pages.journey.title}</h1>
      <p className="mt-2 font-semibold">
        {vi.pages.journey.levelLabel} {level}
      </p>
      <p className="mt-2 text-slate-600">{vi.pages.journey.comingSoon}</p>
    </section>
  );
}
