import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import JourneyMap from '../components/journey/JourneyMap';
import { useContent } from '../data/content/ContentContext';
import { useProgress } from '../data/progress/ProgressContext';
import type { Lesson, Level } from '../data/schema';
import { vi } from '../i18n/vi';
import { buildJourneyStops, type JourneyStop } from '../lib/journey';

const LEVELS: readonly Level[] = [1, 2, 3];

function parseLevel(value: string | undefined): Level | null {
  return LEVELS.find((level) => String(level) === value) ?? null;
}

type LoadState =
  | { level: Level; kind: 'ready'; stops: JourneyStop<Lesson>[] }
  | { level: Level; kind: 'empty' }
  | { level: Level; kind: 'error' };

function LevelTabs({ current }: { current: Level }) {
  const text = vi.pages.journey;
  return (
    <ul aria-label={text.tabsLabel} className="mt-4 flex flex-wrap gap-2">
      {LEVELS.map((level) => (
        <li key={level}>
          <Link
            to={`/hanh-trinh/${level}`}
            aria-current={level === current ? 'true' : undefined}
            className={`block rounded-lg border-2 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 ${
              level === current
                ? 'border-slate-900 font-semibold'
                : 'border-slate-300'
            }`}
          >
            <span className="block">{`${text.levelLabel} ${level}`}</span>
            <span className="block text-sm text-slate-600">
              {text.cities[level]}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function JourneyLevel({ level }: { level: Level }) {
  const content = useContent();
  const progress = useProgress();
  const [state, setState] = useState<LoadState | null>(null);

  useEffect(() => {
    let cancelled = false;
    const finish = (next: LoadState) => {
      if (!cancelled) setState(next);
    };

    async function load() {
      let lessons: Lesson[];
      try {
        const bundle = await content.getLevel(level);
        if (bundle === null) {
          finish({ level, kind: 'empty' });
          return;
        }
        lessons = bundle.lessons;
      } catch {
        finish({ level, kind: 'error' });
        return;
      }
      if (lessons.length === 0) {
        finish({ level, kind: 'empty' });
        return;
      }

      // Storage failures must not blank the map: show lessons as not started.
      let stops: JourneyStop<Lesson>[];
      try {
        const records = await progress.getAllLessonProgress();
        const cards = await progress.getCards(
          lessons.flatMap((l) => l.wordIds),
        );
        stops = buildJourneyStops(lessons, records, cards);
      } catch {
        stops = buildJourneyStops(lessons, [], []);
      }
      finish({ level, kind: 'ready', stops });
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [content, progress, level]);

  const text = vi.pages.journey;
  const current = state !== null && state.level === level ? state : null;

  return (
    <>
      <LevelTabs current={level} />
      <h2 className="mt-4 text-xl font-semibold">
        {`${text.legTitle} ${text.cities[level]}`}
      </h2>
      {current === null ? (
        <p role="status" className="mt-2 text-slate-600">
          {text.loading}
        </p>
      ) : current.kind === 'ready' ? (
        <JourneyMap stops={current.stops} />
      ) : current.kind === 'empty' ? (
        <p className="mt-2 text-slate-600">{text.comingSoon}</p>
      ) : (
        <p role="alert" className="mt-2 text-slate-600">
          {text.loadError}
        </p>
      )}
    </>
  );
}

export default function JourneyPage() {
  const { level: levelParam } = useParams();
  const level = parseLevel(levelParam);

  return (
    <section>
      <h1 className="text-2xl font-bold">{vi.pages.journey.title}</h1>
      {level === null ? (
        <Navigate to="/hanh-trinh/1" replace />
      ) : (
        <JourneyLevel level={level} />
      )}
    </section>
  );
}
