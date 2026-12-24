import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import StageRunner, {
  type StageResult,
} from '../components/lesson/StageRunner';
import { useRewardsCheck } from '../components/rewards/useRewardsCheck';
import { useContent } from '../data/content/ContentContext';
import { useProgress } from '../data/progress/ProgressContext';
import type { Word } from '../data/schema';
import Speed from '../games/speed/Speed';
import type { AnswerResult } from '../games/types';
import { vi } from '../i18n/vi';
import type { BadgeId } from '../lib/rewards/badges';
import { speedItemXp } from '../lib/rewards/xp';
import type { QuestionMakers, Question, SpeedQuestion } from '../lib/session';
import {
  MIN_SPEED_WORDS,
  cardedWords,
  planReview,
} from '../lib/session/review';
import { ratingFromAnswer, type SrsCard } from '../lib/srs';
import { useHasVoice } from '../speech/SpeakerContext';

const SPEED_RECORD_KEY = 'speed60';
const JOURNEY_PATH = '/hanh-trinh/1';

type ReviewData =
  | { kind: 'loading' }
  | { kind: 'error' }
  | {
      kind: 'ready';
      /** Taken once when the data loaded; passed to the pure review helper. */
      now: Date;
      cards: readonly SrsCard[];
      wordsById: ReadonlyMap<string, Word>;
      /** Every word that has a card, for distractors and the speed pool. */
      carded: readonly Word[];
      best: number | null;
    };

interface ReviewRun {
  attempt: number;
  words: readonly Word[];
  makers: QuestionMakers<Question>;
  cards: ReadonlyMap<string, SrsCard>;
}

interface ReviewSummary {
  result: StageResult;
  newBadges: readonly BadgeId[];
}

interface SpeedSummary {
  score: number;
  xp: number;
  best: number;
  newRecord: boolean;
  saveFailed: boolean;
  newBadges: readonly BadgeId[];
}

function BadgeList({
  heading,
  badges,
}: {
  heading: string;
  badges: readonly BadgeId[];
}) {
  if (badges.length === 0) return null;
  return (
    <div className="mt-4">
      <h3 className="text-sm font-medium text-ink-muted">{heading}</h3>
      <ul className="mt-2 flex flex-wrap gap-2">
        {badges.map((id) => (
          <li
            key={id}
            className="rounded-full bg-warning-soft px-3 py-1 text-sm font-medium text-warning-ink"
          >
            {vi.badges[id]}
          </li>
        ))}
      </ul>
    </div>
  );
}

const CARD_CLASS =
  'min-w-0 rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-6';
const PRIMARY_BUTTON =
  'min-h-11 rounded-lg bg-primary px-4 py-2 font-medium text-on-primary disabled:cursor-not-allowed disabled:opacity-50';

export interface ReviewPageProps {
  /** Milliseconds clock of the 60-second challenge; defaults to `Date.now` (tests inject one). */
  speedClock?: () => number;
}

export default function ReviewPage({ speedClock }: ReviewPageProps) {
  const content = useContent();
  const progress = useProgress();
  const checkRewards = useRewardsCheck();
  const hasVoice = useHasVoice();
  const text = vi.pages.review;
  const [data, setData] = useState<ReviewData>({ kind: 'loading' });
  const [loadKey, setLoadKey] = useState(0);
  const [run, setRun] = useState<ReviewRun | null>(null);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [speedRun, setSpeedRun] = useState(1);
  const [speedSummary, setSpeedSummary] = useState<SpeedSummary | null>(null);
  const [attempts, setAttempts] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const now = new Date();
        const cards = await progress.getAllCards();
        const [words, record] = await Promise.all([
          content.getWords(cards.map((card) => card.wordId)),
          progress.getRecord(SPEED_RECORD_KEY),
        ]);
        if (cancelled) return;
        const wordsById = new Map(words.map((w) => [w.id, w]));
        setData({
          kind: 'ready',
          now,
          cards,
          wordsById,
          carded: cardedWords(cards, wordsById),
          best: record?.value ?? null,
        });
      } catch {
        if (!cancelled) setData({ kind: 'error' });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [content, progress, loadKey]);

  let body: React.JSX.Element;
  if (data.kind === 'error') {
    body = (
      <p role="alert" className="mt-4 text-ink-muted">
        {text.loadError}
      </p>
    );
  } else if (data.kind === 'loading' || hasVoice === null) {
    body = (
      <p role="status" className="mt-4 text-ink-muted">
        {text.loading}
      </p>
    );
  } else {
    body = renderReady(data, hasVoice);
  }

  return (
    <section>
      <h1 className="text-2xl font-bold">{text.title}</h1>
      {body}
    </section>
  );

  function renderReady(
    ready: Extract<ReviewData, { kind: 'ready' }>,
    voice: boolean,
  ): React.JSX.Element {
    const plan = planReview({
      cards: ready.cards,
      words: ready.wordsById,
      now: ready.now,
      hasVoice: voice,
    });

    function start() {
      const cardMap = new Map(ready.cards.map((c) => [c.wordId, c]));
      setSummary(null);
      setRun({
        attempt: attempts + 1,
        words: plan.words,
        makers: plan.makers,
        cards: cardMap,
      });
      setAttempts(attempts + 1);
    }

    async function finishReview(result: StageResult) {
      const newBadges = await checkRewards();
      setRun(null);
      setSummary({ result, newBadges });
    }

    async function finishSpeed(result: AnswerResult) {
      const items = result.items ?? [];
      const score = result.score ?? items.filter((item) => item.correct).length;
      let saveFailed = false;
      let xp = 0;
      let previous = ready.best ?? 0;
      let best = previous;
      try {
        previous = (await progress.getRecord(SPEED_RECORD_KEY))?.value ?? 0;
        best = previous;
      } catch {
        saveFailed = true;
      }
      try {
        for (const item of items) {
          const itemXp = speedItemXp(item.correct);
          await progress.logAnswer(item.wordId, {
            game: 'speed',
            correct: item.correct,
            rating: ratingFromAnswer(item.correct),
            xp: itemXp,
          });
          xp += itemXp;
        }
      } catch {
        saveFailed = true;
      }
      try {
        best = (await progress.putRecordIfBetter(SPEED_RECORD_KEY, score))
          .value;
      } catch {
        saveFailed = true;
      }
      const newBadges = await checkRewards();
      setData({ ...ready, best });
      setSpeedSummary({
        score,
        xp,
        best,
        newRecord: !saveFailed && score > previous,
        saveFailed,
        newBadges,
      });
    }

    if (run !== null) {
      return (
        <div className="mt-4">
          <StageRunner
            stageId={`review:${run.attempt}`}
            words={run.words}
            cards={run.cards}
            extraWords={ready.carded}
            makers={run.makers}
            remainingLabel={text.due.questionsLeft}
            onFinish={(result) => {
              void finishReview(result);
            }}
          />
        </div>
      );
    }

    if (summary !== null) {
      const t = text.summary;
      const { result } = summary;
      return (
        <section
          aria-label={t.title}
          className="mx-auto mt-4 max-w-md rounded-2xl border border-line bg-surface p-6 text-center shadow-sm"
        >
          <h2 className="text-xl font-semibold">{t.title}</h2>
          <dl className="mt-4 grid grid-cols-3 gap-3">
            <div>
              <dt className="text-sm text-ink-muted">{t.studied}</dt>
              <dd className="text-3xl font-semibold">{result.studied}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">{t.correct}</dt>
              <dd className="text-3xl font-semibold">
                {`${result.correct}/${result.studied}`}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">{t.xp}</dt>
              <dd className="text-3xl font-semibold">{`+${result.xp}`}</dd>
            </div>
          </dl>
          <BadgeList heading={t.newBadges} badges={summary.newBadges} />
          <button
            type="button"
            onClick={() => {
              setSummary(null);
              setLoadKey((k) => k + 1);
            }}
            className={`mt-6 ${PRIMARY_BUTTON}`}
          >
            {t.back}
          </button>
        </section>
      );
    }

    const canPlaySpeed = ready.carded.length >= MIN_SPEED_WORDS;
    const speedWords = ready.carded;
    const [speedHead, ...speedRest] = speedWords;
    const speedQuestion: SpeedQuestion | null =
      speedHead === undefined
        ? null
        : {
            id: `speed60:${speedRun}`,
            game: 'speed',
            wordId: speedHead.id,
            poolIds: speedWords.map((w) => w.id),
          };
    const speedText = text.speed;

    return (
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="review-due-title" className={CARD_CLASS}>
          <h2 id="review-due-title" className="text-xl font-semibold">
            {text.due.title}
          </h2>
          {plan.due.length === 0 ? (
            <div className="mt-3 flex flex-col items-start gap-3">
              <p>{text.due.empty}</p>
              <p className="text-ink-muted">{text.due.emptyHint}</p>
              <Link
                to={JOURNEY_PATH}
                className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 py-2 font-medium text-on-primary"
              >
                {text.due.toJourney}
              </Link>
            </div>
          ) : (
            <div className="mt-3 flex flex-col items-start gap-3">
              <p>
                {text.due.count}:{' '}
                <span className="text-2xl font-bold tabular-nums">
                  {plan.due.length}
                </span>
              </p>
              <p className="text-sm text-ink-muted">{text.due.note}</p>
              <button type="button" onClick={start} className={PRIMARY_BUTTON}>
                {text.due.start}
              </button>
            </div>
          )}
        </section>

        <div className="flex min-w-0 flex-col gap-3">
          <p className="font-medium">
            {ready.best === null
              ? speedText.noBest
              : `${speedText.best}: ${ready.best}`}
          </p>
          {canPlaySpeed && speedQuestion !== null && speedHead !== undefined ? (
            <Speed
              question={speedQuestion}
              word={speedHead}
              extraWords={speedRest}
              onAnswer={(result) => {
                void finishSpeed(result);
              }}
              {...(speedClock !== undefined ? { clock: speedClock } : {})}
            />
          ) : (
            <section className={CARD_CLASS}>
              <h2 className="text-xl font-semibold">{vi.games.speed.title}</h2>
              <p className="mt-3 text-ink-muted">{speedText.needWords}</p>
              <button
                type="button"
                disabled
                className={`mt-3 ${PRIMARY_BUTTON}`}
              >
                {vi.games.speed.start}
              </button>
            </section>
          )}
          {speedSummary !== null ? (
            <section aria-label={speedText.resultTitle} className={CARD_CLASS}>
              <h2 className="text-xl font-semibold">{speedText.resultTitle}</h2>
              <dl className="mt-3 grid grid-cols-3 gap-3 text-center">
                <div>
                  <dt className="text-sm text-ink-muted">
                    {vi.games.speed.scoreLabel}
                  </dt>
                  <dd className="text-3xl font-semibold">
                    {speedSummary.score}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-ink-muted">{speedText.best}</dt>
                  <dd className="text-3xl font-semibold">
                    {speedSummary.best}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-ink-muted">{speedText.xp}</dt>
                  <dd className="text-3xl font-semibold">
                    {`+${speedSummary.xp}`}
                  </dd>
                </div>
              </dl>
              {speedSummary.newRecord ? (
                <p role="status" className="mt-3 font-medium text-success-ink">
                  {speedText.newRecord}
                </p>
              ) : null}
              {speedSummary.saveFailed ? (
                <p role="alert" className="mt-2 text-danger-ink">
                  {speedText.saveError}
                </p>
              ) : null}
              <BadgeList
                heading={speedText.newBadges}
                badges={speedSummary.newBadges}
              />
              <button
                type="button"
                onClick={() => {
                  setSpeedSummary(null);
                  setSpeedRun((n) => n + 1);
                }}
                className={`mt-4 ${PRIMARY_BUTTON}`}
              >
                {speedText.playAgain}
              </button>
            </section>
          ) : null}
        </div>
      </div>
    );
  }
}
