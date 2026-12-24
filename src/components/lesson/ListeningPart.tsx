import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useContent } from '../../data/content/ContentContext';
import { useProgress } from '../../data/progress/ProgressContext';
import type { ProgressStore } from '../../data/progress/ProgressStore';
import type { Lesson, Word } from '../../data/schema';
import { vi } from '../../i18n/vi';
import type { BadgeId } from '../../lib/rewards/badges';
import {
  flashcardMaker,
  splitIntoStages,
  type Question,
  type QuestionMakers,
} from '../../lib/session';
import { hanvietMaker } from '../../lib/session/makers/hanviet';
import { listenPickMaker } from '../../lib/session/makers/listenPick';
import { makeToneQuestion } from '../../lib/session/makers/tone';
import type { SrsCard } from '../../lib/srs';
import { useHasVoice } from '../../speech/SpeakerContext';
import { useRewardsCheck } from '../rewards/useRewardsCheck';
import StageRunner, { type StageResult } from './StageRunner';
import StageSummary from './StageSummary';
import VoiceNotice from './VoiceNotice';

const PART_ID = 'nghe';
const NEXT_PART_ID = 'hoi-thoai';
const QUESTIONS_PER_WORD = 2;

/** Games that need to hear the word; used only when a zh-CN voice exists. */
const LISTENING_MAKERS: QuestionMakers<Question> = {
  'listen-pick': listenPickMaker,
  tone: makeToneQuestion,
};

/** Without a zh-CN voice: flashcards and Hán Việt questions, none that need hearing. */
const NO_VOICE_MAKERS: QuestionMakers<Question> = {
  flashcard: flashcardMaker,
  hanviet: hanvietMaker,
};

/** Saved entry of a finished stage, e.g. `nghe:0`. */
function stageEntry(stageIndex: number): string {
  return `${PART_ID}:${stageIndex}`;
}

/**
 * Adds entries to the lesson's completed parts, keeping the other parts, the
 * score and the completion date that are already saved.
 */
async function saveEntries(
  progress: ProgressStore,
  lessonId: string,
  entries: readonly string[],
): Promise<void> {
  const existing = await progress.getLessonProgress(lessonId);
  const completedParts = existing?.completedParts ?? [];
  const missing = entries.filter((entry) => !completedParts.includes(entry));
  if (missing.length === 0) return;
  await progress.putLessonProgress({
    lessonId,
    completedParts: [...completedParts, ...missing],
    bestQuizScore: existing?.bestQuizScore ?? null,
    completedAt: existing?.completedAt ?? null,
  });
}

type ListeningState =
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

export default function ListeningPart({ lesson }: { lesson: Lesson }) {
  const content = useContent();
  const progress = useProgress();
  const checkRewards = useRewardsCheck();
  const hasVoice = useHasVoice();
  const text = vi.pages.lesson;
  const listening = text.listening;
  const [state, setState] = useState<ListeningState>({ kind: 'loading' });
  const [done, setDone] = useState<readonly boolean[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [healFailed, setHealFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [words, cards, saved] = await Promise.all([
          content.getWords(lesson.wordIds),
          progress.getCards(lesson.wordIds),
          progress.getLessonProgress(lesson.id),
        ]);
        if (cancelled) return;
        const wordMap = new Map(words.map((w) => [w.id, w]));
        const cardMap = new Map<string, SrsCard>(
          cards.map((c) => [c.wordId, c]),
        );
        const stages = splitIntoStages(
          lesson.wordIds.filter((id) => wordMap.has(id)),
        );
        const savedParts = saved?.completedParts ?? [];
        const partDone = savedParts.includes(PART_ID);
        const doneFlags = stages.map(
          (_, index) => partDone || savedParts.includes(stageEntry(index)),
        );
        const firstOpen = doneFlags.indexOf(false);
        setState({ kind: 'ready', words: wordMap, cards: cardMap, stages });
        setDone(doneFlags);
        setActive(firstOpen === -1 ? null : firstOpen);
        setSummary(null);
        if (firstOpen === -1 && stages.length > 0 && !partDone) {
          // Every stage is saved but the part is not (earlier failure).
          try {
            await saveEntries(progress, lesson.id, [PART_ID]);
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

  // Distractors may be any word of the lesson; the pool is keyed by id.
  const lessonWords = useMemo(
    () => (state.kind === 'ready' ? [...state.words.values()] : []),
    [state],
  );

  if (state.kind === 'loading' || hasVoice === null) {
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
    const entries =
      nextOpen === -1
        ? [stageEntry(stageIndex), PART_ID]
        : [stageEntry(stageIndex)];
    let completeFailed = false;
    try {
      await saveEntries(progress, lesson.id, entries);
    } catch {
      completeFailed = true;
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
          labels={{
            partDone: listening.partDone,
            nextPart: listening.nextPart,
            completeError: listening.completeError,
          }}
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
        <p>{listening.allDone}</p>
        {healFailed ? (
          <p role="alert" className="text-danger-ink">
            {listening.completeError}
          </p>
        ) : null}
        <Link
          to={nextPartHref}
          className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 py-2 font-medium text-on-primary"
        >
          {listening.nextPart}
        </Link>
      </div>
    );
  }

  const stageIndex = active;
  return (
    <div className="mt-4">
      {hasVoice ? null : <VoiceNotice />}
      <p className="mb-3 text-sm text-ink-muted">
        {`${text.stage} ${stageIndex + 1}/${stages.length}`}
      </p>
      <StageRunner
        stageId={`${lesson.id}:${PART_ID}:${stageIndex}`}
        words={stageWords}
        cards={state.cards}
        extraWords={lessonWords}
        {...(hasVoice
          ? {
              makers: LISTENING_MAKERS,
              questionsPerWord: QUESTIONS_PER_WORD,
              remainingLabel: listening.questionsLeft,
            }
          : { makers: NO_VOICE_MAKERS })}
        onFinish={(result) => {
          void handleFinish(stageIndex, result);
        }}
      />
    </div>
  );
}
