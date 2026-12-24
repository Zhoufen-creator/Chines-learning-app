import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useContent } from '../../data/content/ContentContext';
import { useProgress } from '../../data/progress/ProgressContext';
import type { ProgressStore } from '../../data/progress/ProgressStore';
import type {
  Character,
  Dialogue,
  Lesson,
  Level,
  Word,
} from '../../data/schema';
import { vi } from '../../i18n/vi';
import type { BadgeId } from '../../lib/rewards/badges';
import type { Question, QuestionMakers } from '../../lib/session';
import { makeBuildQuestion } from '../../lib/session/makers/build';
import { fillMaker } from '../../lib/session/makers/fill';
import type { SrsCard } from '../../lib/srs';
import { DialogueReader } from '../dialogue/DialogueReader';
import { useRewardsCheck } from '../rewards/useRewardsCheck';
import StageRunner, { type StageResult } from './StageRunner';
import StageSummary from './StageSummary';

const ALL_LEVELS: readonly Level[] = [1, 2, 3];
const PART_ID = 'hoi-thoai';
const NEXT_PART_ID = 'kiem-tra';
const PRACTICE_WORDS = 5;
const QUESTIONS_PER_WORD = 2;

/** Dialogue practice uses only these two games. */
const PRACTICE_MAKERS: QuestionMakers<Question> = {
  fill: fillMaker,
  build: makeBuildQuestion,
};

/**
 * Adds the part to the lesson's completed parts, keeping the other parts, the
 * score and the completion date that are already saved.
 */
async function savePart(progress: ProgressStore, lessonId: string) {
  const existing = await progress.getLessonProgress(lessonId);
  const completedParts = existing?.completedParts ?? [];
  if (completedParts.includes(PART_ID)) return;
  await progress.putLessonProgress({
    lessonId,
    completedParts: [...completedParts, PART_ID],
    bestQuizScore: existing?.bestQuizScore ?? null,
    completedAt: existing?.completedAt ?? null,
  });
}

/** Up to five lesson words, those that appear in the dialogue first. */
function pickPracticeWords(
  lessonWords: readonly Word[],
  dialogue: Dialogue,
): Word[] {
  const appears = (word: Word) =>
    dialogue.lines.some((line) => line.zh.includes(word.hanzi));
  return [
    ...lessonWords.filter(appears),
    ...lessonWords.filter((word) => !appears(word)),
  ].slice(0, PRACTICE_WORDS);
}

type PartState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | {
      kind: 'ready';
      dialogue: Dialogue;
      characters: readonly Character[];
      /** Words of the lesson's level and lower, for tap-to-inspect. */
      readerWords: readonly Word[];
      lessonWords: readonly Word[];
      practiceWords: readonly Word[];
      cards: ReadonlyMap<string, SrsCard>;
      partDone: boolean;
    };

interface Summary {
  result: StageResult;
  completeFailed: boolean;
  newBadges: readonly BadgeId[];
}

export default function DialoguePart({ lesson }: { lesson: Lesson }) {
  const content = useContent();
  const progress = useProgress();
  const checkRewards = useRewardsCheck();
  const text = vi.pages.lesson;
  const part = text.dialogue;
  const [state, setState] = useState<PartState>({ kind: 'loading' });
  /** Number of the running practice stage, or null while reading. */
  const [practice, setPractice] = useState<number | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const levels = ALL_LEVELS.filter((level) => level <= lesson.level);
        const [dialogue, characters, lessonWords, cards, saved, bundles] =
          await Promise.all([
            content.getDialogue(lesson.dialogueId),
            content.getCharacters(),
            content.getWords(lesson.wordIds),
            progress.getCards(lesson.wordIds),
            progress.getLessonProgress(lesson.id),
            Promise.all(
              // A missing lower level only means fewer words to inspect.
              levels.map((level) => content.getLevel(level).catch(() => null)),
            ),
          ]);
        if (cancelled) return;
        if (dialogue === null) {
          setState({ kind: 'error' });
          return;
        }
        const readerWords = new Map<string, Word>();
        for (const bundle of bundles) {
          for (const word of bundle?.words ?? [])
            readerWords.set(word.id, word);
        }
        for (const word of lessonWords) readerWords.set(word.id, word);
        setState({
          kind: 'ready',
          dialogue,
          characters,
          readerWords: [...readerWords.values()],
          lessonWords,
          practiceWords: pickPracticeWords(lessonWords, dialogue),
          cards: new Map(cards.map((c) => [c.wordId, c])),
          partDone: (saved?.completedParts ?? []).includes(PART_ID),
        });
      } catch {
        if (!cancelled) setState({ kind: 'error' });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [content, progress, lesson]);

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

  const ready = state;
  const nextPartHref = `/bai/${lesson.id}/${NEXT_PART_ID}`;

  async function handleFinish(result: StageResult) {
    let completeFailed = false;
    try {
      await savePart(progress, lesson.id);
      setState({ ...ready, partDone: true });
    } catch {
      completeFailed = true;
    }
    const newBadges = await checkRewards();
    setSummary({ result, completeFailed, newBadges });
    setPractice(null);
  }

  if (summary !== null) {
    return (
      <div className="mt-4 max-w-3xl">
        <StageSummary
          studied={summary.result.studied}
          correct={summary.result.correct}
          xp={summary.result.xp}
          newBadges={summary.newBadges}
          onNextStage={null}
          nextPartHref={nextPartHref}
          completeFailed={summary.completeFailed}
          labels={{
            partDone: part.partDone,
            nextPart: part.nextPart,
            completeError: part.completeError,
          }}
        />
        <button
          type="button"
          onClick={() => setSummary(null)}
          className="mt-4 min-h-11 rounded-lg border border-line-strong px-4 py-2"
        >
          {part.backToReader}
        </button>
      </div>
    );
  }

  if (practice !== null) {
    return (
      <div className="mt-4">
        <h2 className="mb-3 text-lg font-semibold">{part.practiceHeading}</h2>
        <StageRunner
          stageId={`${lesson.id}:${PART_ID}:${practice}`}
          words={ready.practiceWords}
          cards={ready.cards}
          extraWords={ready.lessonWords}
          makers={PRACTICE_MAKERS}
          questionsPerWord={QUESTIONS_PER_WORD}
          dialogue={ready.dialogue}
          remainingLabel={part.questionsLeft}
          onFinish={(result) => {
            void handleFinish(result);
          }}
        />
      </div>
    );
  }

  return (
    <div className="mt-4 max-w-3xl">
      <DialogueReader
        dialogue={ready.dialogue}
        characters={ready.characters}
        words={ready.readerWords}
      />
      {ready.partDone ? (
        <div className="mt-6 flex flex-col items-start gap-3">
          <p>{part.allDone}</p>
          <Link
            to={nextPartHref}
            className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 py-2 font-medium text-on-primary"
          >
            {part.nextPart}
          </Link>
        </div>
      ) : null}
      {ready.practiceWords.length > 0 ? (
        <button
          type="button"
          onClick={() => {
            setAttempts(attempts + 1);
            setPractice(attempts + 1);
          }}
          className={`mt-6 min-h-11 rounded-lg px-4 py-2 font-medium ${
            ready.partDone
              ? 'border border-line-strong'
              : 'bg-primary text-on-primary'
          }`}
        >
          {ready.partDone ? part.practiceAgain : part.practice}
        </button>
      ) : null}
    </div>
  );
}
