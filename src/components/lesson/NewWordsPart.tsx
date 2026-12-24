import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useContent } from '../../data/content/ContentContext';
import { useProgress } from '../../data/progress/ProgressContext';
import type { ProgressStore } from '../../data/progress/ProgressStore';
import type { Lesson, Word } from '../../data/schema';
import { vi } from '../../i18n/vi';
import type { BadgeId } from '../../lib/rewards/badges';
import { splitIntoStages } from '../../lib/session';
import type { SrsCard } from '../../lib/srs';
import { useRewardsCheck } from '../rewards/useRewardsCheck';
import StageRunner, { type StageResult } from './StageRunner';
import StageSummary from './StageSummary';

const PART_ID = 'tu-moi';
const NEXT_PART_ID = 'nghe';

/**
 * Marks a part completed, keeping the parts, score and completion date that
 * are already saved.
 */
async function savePartCompleted(
  progress: ProgressStore,
  lessonId: string,
  part: string,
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
  newBadges: readonly BadgeId[];
}

export default function NewWordsPart({ lesson }: { lesson: Lesson }) {
  const content = useContent();
  const progress = useProgress();
  const checkRewards = useRewardsCheck();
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
            await savePartCompleted(progress, lesson.id, PART_ID);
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
      <p role="status" className="mt-4 text-ink-muted">
        {text.loading}
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <p role="alert" className="mt-4 text-ink-muted">
        {text.loadError}
      </p>
    );
  }

  const nextPartHref = `/bai/${lesson.id}/${NEXT_PART_ID}`;
  const { stages } = state;

  async function handleFinish(stageIndex: number, result: StageResult) {
    const nextDone = done.map((d, i) => d || i === stageIndex);
    setDone(nextDone);
    const nextOpen = nextDone.indexOf(false);
    let completeFailed = false;
    if (nextOpen === -1) {
      try {
        await savePartCompleted(progress, lesson.id, PART_ID);
      } catch {
        completeFailed = true;
      }
    }
    const newBadges = await checkRewards();
    setSummary({ stageIndex, result, completeFailed, newBadges });
    setActive(nextOpen === -1 ? null : nextOpen);
  }

  if (summary !== null) {
    const hasNext = active !== null;
    return (
      <div className="mt-4">
        <p className="mb-3 text-sm text-ink-muted">
          {`${text.stage} ${summary.stageIndex + 1}/${stages.length}`}
        </p>
        <StageSummary
          studied={summary.result.studied}
          correct={summary.result.correct}
          xp={summary.result.xp}
          newBadges={summary.newBadges}
          onNextStage={hasNext ? () => setSummary(null) : null}
          nextPartHref={nextPartHref}
          completeFailed={summary.completeFailed}
        />
      </div>
    );
  }

  if (stages.length === 0) {
    return <p className="mt-4 text-ink-muted">{text.noWords}</p>;
  }

  if (active === null) {
    return (
      <div className="mt-4 flex flex-col items-start gap-3">
        <p>{text.allDone}</p>
        {healFailed ? (
          <p role="alert" className="text-danger-ink">
            {text.completeError}
          </p>
        ) : null}
        <Link
          to={nextPartHref}
          className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 py-2 font-medium text-on-primary"
        >
          {text.summary.nextPart}
        </Link>
      </div>
    );
  }

  const stageIndex = active;
  return (
    <div className="mt-4">
      <p className="mb-3 text-sm text-ink-muted">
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
