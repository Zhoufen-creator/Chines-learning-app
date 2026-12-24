import { Link } from 'react-router';
import type { Lesson } from '../../data/schema';
import { vi } from '../../i18n/vi';
import type { JourneyStop } from '../../lib/journey';

interface JourneyMapProps {
  stops: readonly JourneyStop<Lesson>[];
}

/** Ordered list of lesson stops. Status is text; colour is only an aid. */
export default function JourneyMap({ stops }: JourneyMapProps) {
  const text = vi.pages.journey;
  const statusClass = {
    'not-started': 'border-line-strong',
    'in-progress': 'border-warning-ink',
    completed: 'border-success-ink',
  } as const;

  return (
    <ol aria-label={text.mapLabel} className="mt-4 space-y-3">
      {stops.map(({ lesson, status, isNext }) => (
        <li key={lesson.id}>
          <Link
            to={`/bai/${lesson.id}`}
            aria-current={isNext ? 'step' : undefined}
            className={`block rounded-lg border-2 p-3 focus-visible:outline-2 focus-visible:outline-offset-2 ${statusClass[status]} ${
              isNext
                ? 'bg-warning-soft text-ink ring-2 ring-warning-ink/60'
                : ''
            }`}
          >
            <span className="block text-sm text-ink-muted">
              {lesson.mapStop}
            </span>
            <span className="block font-semibold">{lesson.title}</span>
            <span className="mt-1 block text-sm">
              {text.statusLabel}: {text.status[status]}
            </span>
            {isNext ? (
              <span className="mt-1 block text-sm font-semibold">
                {text.nextStop}
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ol>
  );
}
