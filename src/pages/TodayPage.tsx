import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Pinyin } from '../components/Pinyin';
import GoalRing from '../components/today/GoalRing';
import { useContent } from '../data/content/ContentContext';
import { useProgress } from '../data/progress/ProgressContext';
import type { Dialogue, Lesson, Level, Word } from '../data/schema';
import { vi } from '../i18n/vi';
import { buildJourneyStops } from '../lib/journey';
import { computeStreak } from '../lib/rewards/streak';
import {
  pickSentenceOfDay,
  type CandidateSentence,
} from '../lib/rewards/sentenceOfDay';
import {
  dailyXp,
  levelProgress,
  systemTimeZone,
  type LevelProgress,
} from '../lib/rewards/xp';
import { dueWords } from '../lib/session/review';
import { useHasVoice, useSpeaker } from '../speech/SpeakerContext';
import { useSettingsStore } from '../state/settingsStore';

const LEVELS: readonly Level[] = [1, 2, 3];
const JOURNEY_PATH = '/hanh-trinh/1';

interface TodayData {
  todayXp: number;
  totalXp: number;
  player: LevelProgress;
  streak: number;
  due: number;
  /** Where "Tiếp tục bài" goes: the next lesson, or the journey when there is none. */
  continueTo: string;
  sentence: CandidateSentence | null;
}

/** Runs one data call; a failure gives the fallback so one call never blanks the page. */
async function guarded<T>(load: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await load();
  } catch {
    return fallback;
  }
}

const EMPTY_DATA: TodayData = {
  todayXp: 0,
  totalXp: 0,
  player: levelProgress(0),
  streak: 0,
  due: 0,
  continueTo: JOURNEY_PATH,
  sentence: null,
};

/** Sentence candidates deduped by zh and sorted so the daily pick is stable. */
function sentenceCandidates(
  words: readonly Word[],
  startedDialogues: readonly Dialogue[],
): CandidateSentence[] {
  const byZh = new Map<string, CandidateSentence>();
  const add = (s: CandidateSentence) => {
    if (!byZh.has(s.zh))
      byZh.set(s.zh, { zh: s.zh, pinyin: s.pinyin, vi: s.vi });
  };
  for (const word of words) add(word.example);
  for (const dialogue of startedDialogues) {
    for (const line of dialogue.lines) add(line);
  }
  return [...byZh.values()].sort((a, b) => a.zh.localeCompare(b.zh));
}

async function loadToday(
  content: ReturnType<typeof useContent>,
  progress: ReturnType<typeof useProgress>,
  goalNow: Date,
  timeZone: string,
): Promise<TodayData> {
  const [logs, cards, records, lessonsByLevel] = await Promise.all([
    guarded(() => progress.getReviewLogs(), []),
    guarded(() => progress.getAllCards(), []),
    guarded(() => progress.getAllLessonProgress(), []),
    Promise.all(
      LEVELS.map((level) =>
        guarded(() => content.getLessons(level), [] as Lesson[]),
      ),
    ),
  ]);
  const words = await guarded(
    () => content.getWords(cards.map((card) => card.wordId)),
    [],
  );
  const wordsById = new Map(words.map((word) => [word.id, word]));

  const totalXp = logs.reduce((sum, log) => sum + log.xp, 0);

  // First lesson not completed, in the lowest level that still has one.
  let continueTo = JOURNEY_PATH;
  let found = false;
  const startedDialogueIds = new Set<string>();
  for (const lessons of lessonsByLevel) {
    if (lessons.length === 0) continue;
    const stops = buildJourneyStops(lessons, records, cards);
    for (const stop of stops) {
      if (stop.status !== 'not-started') {
        startedDialogueIds.add(stop.lesson.dialogueId);
      }
    }
    const next = stops.find((stop) => stop.isNext);
    if (next !== undefined && !found) {
      continueTo = `/bai/${next.lesson.id}`;
      found = true;
    }
  }

  // Only lessons already started need their dialogue, so a new learner
  // downloads no level bundle on this page.
  const dialogues = await Promise.all(
    [...startedDialogueIds].map((id) =>
      guarded(() => content.getDialogue(id), null),
    ),
  );
  const startedDialogues = dialogues.filter(
    (dialogue): dialogue is Dialogue => dialogue !== null,
  );
  const sentence = pickSentenceOfDay(
    sentenceCandidates(words, startedDialogues),
    goalNow,
    timeZone,
  );

  return {
    todayXp: dailyXp(logs, goalNow, timeZone),
    totalXp,
    player: levelProgress(totalXp),
    streak: computeStreak(logs, goalNow, timeZone).current,
    due: dueWords(cards, wordsById, goalNow).length,
    continueTo,
    sentence,
  };
}

const CARD_CLASS =
  'min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6';
const LINK_CLASS =
  'inline-flex min-h-11 items-center rounded-lg bg-slate-900 px-4 py-2 font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2';

export default function TodayPage() {
  const content = useContent();
  const progress = useProgress();
  const speaker = useSpeaker();
  const hasVoice = useHasVoice();
  const dailyGoal = useSettingsStore((s) => s.dailyGoal);
  const showPinyin = useSettingsStore((s) => s.showPinyin);
  const [data, setData] = useState<TodayData | null>(null);
  const text = vi.pages.today;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      // The clock and time zone are read once here and passed to pure functions.
      const now = new Date();
      const timeZone = systemTimeZone();
      let next: TodayData;
      try {
        next = await loadToday(content, progress, now, timeZone);
      } catch {
        next = EMPTY_DATA;
      }
      if (!cancelled) setData(next);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [content, progress]);

  const shown = data ?? EMPTY_DATA;

  return (
    <section>
      <h1 className="text-2xl font-bold">{text.title}</h1>
      {data === null ? (
        <p aria-live="polite" className="mt-4 text-slate-600">
          {vi.pages.journey.loading}
        </p>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <section
            aria-labelledby="today-goal-title"
            className={`${CARD_CLASS} flex flex-col items-center gap-3`}
          >
            <h2 id="today-goal-title" className="text-xl font-semibold">
              {text.goalTitle}
            </h2>
            <GoalRing xp={shown.todayXp} goal={dailyGoal} />
          </section>

          <section aria-labelledby="today-stats-title" className={CARD_CLASS}>
            <h2 id="today-stats-title" className="sr-only">
              {text.playerTitle}
            </h2>
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-sm text-slate-500">{text.streakTitle}</dt>
                <dd>
                  <span
                    data-testid="today-streak"
                    className="text-3xl font-semibold tabular-nums"
                  >
                    {shown.streak}
                  </span>{' '}
                  <span className="text-sm text-slate-600">
                    {text.streakDays}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">{text.playerLevel}</dt>
                <dd
                  data-testid="today-level"
                  className="text-3xl font-semibold tabular-nums"
                >
                  {shown.player.level}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-sm text-slate-500">{text.totalXp}</dt>
                <dd
                  data-testid="today-total-xp"
                  className="text-3xl font-semibold tabular-nums"
                >
                  {shown.totalXp}
                </dd>
              </div>
            </dl>
          </section>

          <section aria-labelledby="today-due-title" className={CARD_CLASS}>
            <h2 id="today-due-title" className="text-xl font-semibold">
              {text.dueTitle}
            </h2>
            <p className="mt-3">
              <span
                data-testid="today-due"
                className="text-3xl font-semibold tabular-nums"
              >
                {shown.due}
              </span>{' '}
              <span className="text-slate-600">{text.dueCount}</span>
            </p>
            <Link to="/on-tap" className={`mt-3 ${LINK_CLASS}`}>
              {text.dueLink}
            </Link>
          </section>

          <div className={`${CARD_CLASS} flex items-start`}>
            <Link to={shown.continueTo} className={LINK_CLASS}>
              {text.continueLink}
            </Link>
          </div>

          {shown.sentence !== null ? (
            <section
              aria-labelledby="today-sentence-title"
              className={`${CARD_CLASS} lg:col-span-2`}
            >
              <h2 id="today-sentence-title" className="text-xl font-semibold">
                {text.sentenceTitle}
              </h2>
              <p lang="zh-CN" className="mt-3 text-2xl">
                {shown.sentence.zh}
              </p>
              {showPinyin ? (
                <p className="mt-1">
                  <Pinyin text={shown.sentence.pinyin} />
                </p>
              ) : null}
              <p className="mt-1 text-slate-700">{shown.sentence.vi}</p>
              <button
                type="button"
                disabled={hasVoice !== true}
                aria-label={text.listenLabel}
                onClick={() => {
                  if (shown.sentence !== null) {
                    void speaker.speak(shown.sentence.zh);
                  }
                }}
                className="mt-3 min-h-11 rounded-lg border-2 border-slate-900 px-4 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50"
              >
                {text.listen}
              </button>
            </section>
          ) : null}
        </div>
      )}
    </section>
  );
}
