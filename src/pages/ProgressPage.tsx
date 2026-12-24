import { useEffect, useState } from 'react';
import BadgeGrid from '../components/progress/BadgeGrid';
import Heatmap from '../components/progress/Heatmap';
import WeeklySummary from '../components/progress/WeeklySummary';
import { useContent } from '../data/content/ContentContext';
import { useProgress } from '../data/progress/ProgressContext';
import type { Lesson, Level } from '../data/schema';
import { vi } from '../i18n/vi';
import { isMastered } from '../lib/rewards/badges';
import { dayNumber, dateKeyOf, weekStartOf } from '../lib/rewards/streak';
import {
  studyCalendar,
  weeklySummary,
  type CalendarDay,
  type WeeklySummary as WeeklySummaryData,
} from '../lib/rewards/summary';
import { levelForXp, localDay, systemTimeZone } from '../lib/rewards/xp';

const LEVELS: readonly Level[] = [1, 2, 3];
const WEEKS = 13;

interface LevelMastery {
  level: Level;
  mastered: number;
  /** Word total of the level; null when the level has no content yet. */
  total: number | null;
}

interface ProgressData {
  totalXp: number;
  playerLevel: number;
  mastery: LevelMastery[];
  today: string;
  calendar: CalendarDay[];
  weekly: WeeklySummaryData;
  /** Local unlock date (YYYY-MM-DD) by badge id. */
  unlockedDates: Record<string, string>;
}

/** Runs one data call; a failure gives the fallback so one call never blanks the page. */
async function guarded<T>(load: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await load();
  } catch {
    return fallback;
  }
}

function calendarRange(now: Date, timeZone: string) {
  const today = localDay(now, timeZone);
  const monday = weekStartOf(dayNumber(today));
  return {
    today,
    from: dateKeyOf(monday - (WEEKS - 1) * 7),
    to: dateKeyOf(monday + 6),
  };
}

function emptyData(now: Date, timeZone: string): ProgressData {
  const { today, from, to } = calendarRange(now, timeZone);
  return {
    totalXp: 0,
    playerLevel: levelForXp(0),
    mastery: LEVELS.map((level) => ({ level, mastered: 0, total: null })),
    today,
    calendar: studyCalendar([], from, to, timeZone),
    weekly: weeklySummary([], now, timeZone),
    unlockedDates: {},
  };
}

async function loadProgress(
  content: ReturnType<typeof useContent>,
  progress: ReturnType<typeof useProgress>,
  now: Date,
  timeZone: string,
): Promise<ProgressData> {
  const [logs, cards, achievements, lessonsByLevel] = await Promise.all([
    guarded(() => progress.getReviewLogs(), []),
    guarded(() => progress.getAllCards(), []),
    guarded(() => progress.getAchievements(), []),
    Promise.all(
      LEVELS.map((level) =>
        guarded(() => content.getLessons(level), [] as Lesson[]),
      ),
    ),
  ]);
  const masteredCards = cards.filter(isMastered);
  const masteredWords = await guarded(
    () => content.getWords(masteredCards.map((card) => card.wordId)),
    [],
  );
  const masteredByLevel = new Map<Level, number>();
  for (const word of masteredWords) {
    masteredByLevel.set(word.level, (masteredByLevel.get(word.level) ?? 0) + 1);
  }

  const mastery = LEVELS.map((level, index): LevelMastery => {
    // Every word is in exactly one lesson, so the lessons give the word total
    // without downloading the level bundle.
    const lessons = lessonsByLevel[index] ?? [];
    const total =
      lessons.length > 0
        ? new Set(lessons.flatMap((lesson) => lesson.wordIds)).size
        : null;
    return { level, mastered: masteredByLevel.get(level) ?? 0, total };
  });

  const totalXp = logs.reduce((sum, log) => sum + log.xp, 0);
  const { today, from, to } = calendarRange(now, timeZone);
  const unlockedDates: Record<string, string> = {};
  for (const achievement of achievements) {
    const at = new Date(achievement.unlockedAt);
    if (!Number.isNaN(at.getTime())) {
      unlockedDates[achievement.id] = localDay(at, timeZone);
    }
  }

  return {
    totalXp,
    playerLevel: levelForXp(totalXp),
    mastery,
    today,
    calendar: studyCalendar(logs, from, to, timeZone),
    weekly: weeklySummary(logs, now, timeZone),
    unlockedDates,
  };
}

const CARD_CLASS =
  'min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6';

export default function ProgressPage() {
  const content = useContent();
  const progress = useProgress();
  const [data, setData] = useState<ProgressData | null>(null);
  const text = vi.pages.progress;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      // The clock and time zone are read once here and passed to pure functions.
      const now = new Date();
      const timeZone = systemTimeZone();
      let next: ProgressData;
      try {
        next = await loadProgress(content, progress, now, timeZone);
      } catch {
        next = emptyData(now, timeZone);
      }
      if (!cancelled) setData(next);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [content, progress]);

  return (
    <section>
      <h1 className="text-2xl font-bold">{text.title}</h1>
      {data === null ? (
        <p aria-live="polite" className="mt-4 text-slate-600">
          {text.loading}
        </p>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <section
            aria-labelledby="progress-player-title"
            className={CARD_CLASS}
          >
            <h2 id="progress-player-title" className="sr-only">
              {text.playerTitle}
            </h2>
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-sm text-slate-500">{text.totalXp}</dt>
                <dd
                  data-testid="progress-total-xp"
                  className="text-3xl font-semibold tabular-nums"
                >
                  {data.totalXp}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">{text.playerLevel}</dt>
                <dd
                  data-testid="progress-level"
                  className="text-3xl font-semibold tabular-nums"
                >
                  {data.playerLevel}
                </dd>
              </div>
            </dl>
          </section>

          <section
            aria-labelledby="progress-weekly-title"
            className={CARD_CLASS}
          >
            <h2 id="progress-weekly-title" className="text-xl font-semibold">
              {text.weeklyTitle}
            </h2>
            <div className="mt-2">
              <WeeklySummary summary={data.weekly} />
            </div>
          </section>

          <section
            aria-labelledby="progress-mastered-title"
            className={CARD_CLASS}
          >
            <h2 id="progress-mastered-title" className="text-xl font-semibold">
              {text.masteredTitle}
            </h2>
            <ul className="mt-3 flex flex-col gap-2">
              {data.mastery.map((item) => (
                <li
                  key={item.level}
                  data-testid={`mastered-level-${item.level}`}
                  className="flex flex-wrap items-baseline gap-x-2"
                >
                  <span className="font-medium">
                    {text.masteredLevel} {item.level}
                  </span>
                  {item.total === null ? (
                    <span className="text-slate-600">{text.notAvailable}</span>
                  ) : (
                    <span>
                      <span className="text-2xl font-semibold tabular-nums">
                        {item.mastered}
                      </span>{' '}
                      <span className="text-slate-600">
                        {text.masteredOf} {item.total} {text.masteredWords}
                      </span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="progress-heatmap-title"
            className={CARD_CLASS}
          >
            <h2 id="progress-heatmap-title" className="text-xl font-semibold">
              {text.heatmapTitle}
            </h2>
            <div className="mt-3">
              <Heatmap days={data.calendar} today={data.today} />
            </div>
          </section>

          <section
            aria-labelledby="progress-badges-title"
            className={`${CARD_CLASS} lg:col-span-2`}
          >
            <h2 id="progress-badges-title" className="text-xl font-semibold">
              {text.badgesTitle}
            </h2>
            <div className="mt-3">
              <BadgeGrid unlockedDates={data.unlockedDates} />
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
