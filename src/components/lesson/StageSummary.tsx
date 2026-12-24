import { Link } from 'react-router';
import { vi } from '../../i18n/vi';
import type { BadgeId } from '../../lib/rewards/badges';

interface StageSummaryProps {
  /** Words studied in the stage. */
  studied: number;
  /** Words never graded Quên in the stage. */
  correct: number;
  /** XP earned in the stage. */
  xp: number;
  /** Badges unlocked by finishing the stage; default none. */
  newBadges?: readonly BadgeId[];
  /** Set when another stage follows; the button starts it. */
  onNextStage: (() => void) | null;
  /** Where to go after the last stage (the next lesson part). */
  nextPartHref: string;
  /** True when saving the finished part failed. */
  completeFailed: boolean;
  /** Texts for a part other than New Words; default New Words. */
  labels?: {
    partDone: string;
    nextPart: string;
    completeError: string;
  };
}

export default function StageSummary({
  studied,
  correct,
  xp,
  newBadges = [],
  onNextStage,
  nextPartHref,
  completeFailed,
  labels,
}: StageSummaryProps) {
  const text = vi.pages.lesson.summary;
  const errorText = labels?.completeError ?? vi.pages.lesson.completeError;
  return (
    <section
      aria-label={text.title}
      className="mx-auto max-w-md rounded-2xl border border-line bg-surface p-6 text-center shadow-sm"
    >
      <h2 className="text-xl font-semibold">{text.title}</h2>
      <dl className="mt-4 grid grid-cols-3 gap-3">
        <div>
          <dt className="text-sm text-ink-muted">{text.studied}</dt>
          <dd className="text-3xl font-semibold">{studied}</dd>
        </div>
        <div>
          <dt className="text-sm text-ink-muted">{text.correct}</dt>
          <dd className="text-3xl font-semibold">{`${correct}/${studied}`}</dd>
        </div>
        <div>
          <dt className="text-sm text-ink-muted">{text.xp}</dt>
          <dd className="text-3xl font-semibold">{`+${xp}`}</dd>
        </div>
      </dl>
      {newBadges.length > 0 ? (
        <div className="mt-4">
          <h3 className="text-sm font-medium text-ink">{text.newBadges}</h3>
          <ul className="mt-2 flex flex-wrap justify-center gap-2">
            {newBadges.map((id) => (
              <li
                key={id}
                className="rounded-full bg-warning-soft px-3 py-1 text-sm font-medium text-warning-ink"
              >
                {vi.badges[id]}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {completeFailed ? (
        <p role="alert" className="mt-4 text-danger-ink">
          {errorText}
        </p>
      ) : null}
      {onNextStage !== null ? (
        <button
          type="button"
          onClick={onNextStage}
          className="mt-6 min-h-11 rounded-lg bg-primary px-4 py-2 font-medium text-on-primary"
        >
          {text.nextStage}
        </button>
      ) : (
        <div className="mt-6 flex flex-col items-center gap-3">
          <p>{labels?.partDone ?? text.partDone}</p>
          <Link
            to={nextPartHref}
            className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 py-2 font-medium text-on-primary"
          >
            {labels?.nextPart ?? text.nextPart}
          </Link>
        </div>
      )}
    </section>
  );
}
