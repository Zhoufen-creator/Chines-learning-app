import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import StageRunner, {
  type StageResult,
} from '../components/lesson/StageRunner';
import StageSummary from '../components/lesson/StageSummary';
import { useContent } from '../data/content/ContentContext';
import { useProgress } from '../data/progress/ProgressContext';
import type { ProgressStore } from '../data/progress/ProgressStore';
import type { Lesson, Word } from '../data/schema';
import { vi } from '../i18n/vi';
import { splitIntoStages } from '../lib/session';
import type { SrsCard } from '../lib/srs';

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

/**
 * Marks a part completed, keeping the parts, score and completion date that
 * are already saved.
 */
async function savePartCompleted(
  progress: ProgressStore,
  lessonId: string,
  part: PartSlug,
): Promise<void> {
  const existing = await progress.getLessonProgress(lessonId);
  const completedParts = existing?.completedParts ?? [];
  if (completedParts.includes(part)) return;
  await progress.putLessonProgress({
    lessonId,
    completedParts: [...completedParts, part],
    bestQuizScore: existing?.bestQuizScore ?? null,
    completedAt: existing?.completedAt ?? null,
  });
}

type WordsState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | {
      kind: 'ready';
      words: ReadonlyMap<string, Word>;
      cards: ReadonlyMap<string, SrsCard>;
      /** Word ids per stage in lesson order, so stages are stable across reloads. */
      stages: readonly (readonly string[])[];
    };

interface Summary {
  stageIndex: number;
  result: StageResult;
  completeFailed: boolean;
}

function NewWordsPart({ lesson }: { lesson: Lesson }) {
  const content = useContent();
  const progress = useProgress();
  const text = vi.pages.lesson;
  const [state, setState] = useState<WordsState>({ kind: 'loading' });
  /** A stage is done when every one of its words has a card. */
  const [done, setDone] = useState<readonly boolean[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [healFailed, setHealFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [words, cards] = await Promise.all([
          content.getWords(lesson.wordIds),
          progress.getCards(lesson.wordIds),
        ]);
        if (cancelled) return;
        const wordMap = new Map(words.map((w) => [w.id, w]));
        const cardMap = new Map<string, SrsCard>(
          cards.map((c) => [c.wordId, c]),
        );
        const stages = splitIntoStages(
          lesson.wordIds.filter((id) => wordMap.has(id)),
        );
        const doneFlags = stages.map((ids) =>
          ids.every((id) => cardMap.has(id)),
        );
        const firstOpen = doneFlags.indexOf(false);
        setState({ kind: 'ready', words: wordMap, cards: cardMap, stages });
        setDone(doneFlags);
        setActive(firstOpen === -1 ? null : firstOpen);
        setSummary(null);
        if (firstOpen === -1 && stages.length > 0) {
          // Every stage is done but the part may not have been saved (earlier failure).
          try {
            await savePartCompleted(progress, lesson.id, DEFAULT_PART);
          } catch {
            if (!cancelled) setHealFailed(true);
          }
        }
      } catch {
        if (!cancelled) setState({ kind: 'error' });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [content, progress, lesson]);

  const stageWords = useMemo(() => {
    if (state.kind !== 'ready' || active === null) return [];
    return (state.stages[active] ?? []).flatMap((id) => {
      const word = state.words.get(id);
      return word ? [word] : [];
    });
  }, [state, active]);

  if (state.kind === 'loading') {
    return (
      <p role="status" className="mt-4 text-slate-600">
        {text.loading}
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <p role="alert" className="mt-4 text-slate-600">
        {text.loadError}
      </p>
    );
  }

  const nextPartHref = `/bai/${lesson.id}/${PARTS[1]}`;
  const { stages } = state;

  async function handleFinish(stageIndex: number, result: StageResult) {
    const nextDone = done.map((d, i) => d || i === stageIndex);
    setDone(nextDone);
    const nextOpen = nextDone.indexOf(false);
    let completeFailed = false;
    if (nextOpen === -1) {
      try {
        await savePartCompleted(progress, lesson.id, DEFAULT_PART);
      } catch {
        completeFailed = true;
      }
    }
    setSummary({ stageIndex, result, completeFailed });
    setActive(nextOpen === -1 ? null : nextOpen);
  }

  if (summary !== null) {
    const hasNext = active !== null;
    return (
      <div className="mt-4">
        <p className="mb-3 text-sm text-slate-600">
          {`${text.stage} ${summary.stageIndex + 1}/${stages.length}`}
        </p>
        <StageSummary
          studied={summary.result.studied}
          correct={summary.result.correct}
          onNextStage={hasNext ? () => setSummary(null) : null}
          nextPartHref={nextPartHref}
          completeFailed={summary.completeFailed}
        />
      </div>
    );
  }

  if (stages.length === 0) {
    return <p className="mt-4 text-slate-600">{text.noWords}</p>;
  }

  if (active === null) {
    return (
      <div className="mt-4 flex flex-col items-start gap-3">
        <p>{text.allDone}</p>
        {healFailed ? (
          <p role="alert" className="text-red-700">
            {text.completeError}
          </p>
        ) : null}
        <Link
          to={nextPartHref}
          className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white"
        >
          {text.summary.nextPart}
        </Link>
      </div>
    );
  }

  const stageIndex = active;
  return (
    <div className="mt-4">
      <p className="mb-3 text-sm text-slate-600">
        {`${text.stage} ${stageIndex + 1}/${stages.length}`}
      </p>
      <StageRunner
        stageId={`${lesson.id}:${stageIndex}`}
        words={stageWords}
        cards={state.cards}
        onFinish={(result) => {
          void handleFinish(stageIndex, result);
        }}
      />
    </div>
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
      {part === DEFAULT_PART ? (
        <NewWordsPart key={lesson.id} lesson={lesson} />
      ) : (
        <p className="mt-4 text-slate-600">{text.partComingSoon}</p>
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
