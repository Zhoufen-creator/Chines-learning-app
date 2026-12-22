import { useEffect, useState, type KeyboardEvent } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import DialoguePart from '../components/lesson/DialoguePart';
import ListeningPart from '../components/lesson/ListeningPart';
import NewWordsPart from '../components/lesson/NewWordsPart';
import QuizPart from '../components/lesson/QuizPart';
import { useContent } from '../data/content/ContentContext';
import type { Lesson } from '../data/schema';
import { vi } from '../i18n/vi';

/** Lesson parts in FR-2 order; the slug is the URL segment and the saved part id. */
const PARTS = ['tu-moi', 'nghe', 'hoi-thoai', 'kiem-tra'] as const;
type PartSlug = (typeof PARTS)[number];
const DEFAULT_PART: PartSlug = 'tu-moi';

function parsePart(value: string | undefined): PartSlug | null {
  if (value === undefined) return DEFAULT_PART;
  return PARTS.find((part) => part === value) ?? null;
}

function PartTabs({
  lessonId,
  current,
}: {
  lessonId: string;
  current: PartSlug;
}) {
  const text = vi.pages.lesson;
  // Keep Space and Enter on a tab link from reaching the flashcard shortcuts.
  const stopCardKeys = (event: KeyboardEvent) => {
    if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
  };
  return (
    <ul
      aria-label={text.partsLabel}
      onKeyDown={stopCardKeys}
      className="mt-4 flex flex-wrap gap-2"
    >
      {PARTS.map((part, index) => (
        <li key={part}>
          <Link
            to={`/bai/${lessonId}/${part}`}
            aria-current={part === current ? 'page' : undefined}
            className={`block rounded-lg border-2 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 ${
              part === current
                ? 'border-slate-900 font-semibold'
                : 'border-slate-300'
            }`}
          >
            {`${index + 1}. ${text.parts[part]}`}
          </Link>
        </li>
      ))}
    </ul>
  );
}

type LessonState =
  | { lessonId: string; kind: 'ready'; lesson: Lesson }
  | { lessonId: string; kind: 'missing' }
  | { lessonId: string; kind: 'error' };

function LessonBody({ lessonId, part }: { lessonId: string; part: PartSlug }) {
  const content = useContent();
  const text = vi.pages.lesson;
  const [state, setState] = useState<LessonState | null>(null);

  useEffect(() => {
    let cancelled = false;
    const finish = (next: LessonState) => {
      if (!cancelled) setState(next);
    };
    content
      .getLesson(lessonId)
      .then((lesson) =>
        finish(
          lesson === null
            ? { lessonId, kind: 'missing' }
            : { lessonId, kind: 'ready', lesson },
        ),
      )
      .catch(() => finish({ lessonId, kind: 'error' }));
    return () => {
      cancelled = true;
    };
  }, [content, lessonId]);

  const current = state !== null && state.lessonId === lessonId ? state : null;

  if (current === null) {
    return (
      <>
        <h1 className="text-2xl font-bold">{text.title}</h1>
        <p role="status" className="mt-4 text-slate-600">
          {text.loading}
        </p>
      </>
    );
  }
  if (current.kind === 'error') {
    return (
      <>
        <h1 className="text-2xl font-bold">{text.title}</h1>
        <p role="alert" className="mt-4 text-slate-600">
          {text.loadError}
        </p>
      </>
    );
  }
  if (current.kind === 'missing') {
    return (
      <>
        <h1 className="text-2xl font-bold">{text.title}</h1>
        <div className="mt-4 flex flex-col items-start gap-3">
          <p role="alert">{text.notFound}</p>
          <Link to="/hanh-trinh/1" className="underline">
            {text.backToJourney}
          </Link>
        </div>
      </>
    );
  }

  const { lesson } = current;
  return (
    <>
      <h1 className="text-2xl font-bold">{lesson.title}</h1>
      <PartTabs lessonId={lesson.id} current={part} />
      {part === 'tu-moi' ? (
        <NewWordsPart key={lesson.id} lesson={lesson} />
      ) : part === 'nghe' ? (
        <ListeningPart key={lesson.id} lesson={lesson} />
      ) : part === 'hoi-thoai' ? (
        <DialoguePart key={lesson.id} lesson={lesson} />
      ) : (
        <QuizPart key={lesson.id} lesson={lesson} />
      )}
    </>
  );
}

export default function LessonPage() {
  const { lessonId, part: partParam } = useParams();
  const part = parsePart(partParam);

  if (lessonId === undefined) return <Navigate to="/hanh-trinh/1" replace />;
  if (part === null) return <Navigate to={`/bai/${lessonId}`} replace />;

  return (
    <section>
      <LessonBody lessonId={lessonId} part={part} />
    </section>
  );
}
