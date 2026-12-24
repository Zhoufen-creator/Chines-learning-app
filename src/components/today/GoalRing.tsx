import { vi } from '../../i18n/vi';
import { dailyGoalProgress } from '../../lib/rewards/xp';
import type { DailyGoal } from '../../state/settingsStore';

const SIZE = 160;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export interface GoalRingProps {
  /** XP earned on the local day. */
  xp: number;
  goal: DailyGoal;
}

/**
 * Daily goal ring (FR-9). The progress is also given as text, in the label and
 * in the centre, so it never relies on colour alone. Static: no animation.
 */
export default function GoalRing({ xp, goal }: GoalRingProps) {
  const text = vi.pages.today;
  const shown = Math.max(0, Math.round(xp));
  const fraction = dailyGoalProgress(shown, goal);
  const label = `${text.goalLabelPrefix} ${shown}/${goal} ${text.goalUnit}`;
  const reached = fraction >= 1;

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="h-40 w-40"
    >
      <circle
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={RADIUS}
        fill="none"
        className="stroke-ring-track"
        strokeWidth={STROKE}
      />
      <circle
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={RADIUS}
        fill="none"
        className={reached ? 'stroke-ring-done' : 'stroke-ring-fill'}
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeDasharray={`${CIRCUMFERENCE * fraction} ${CIRCUMFERENCE}`}
        transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
      />
      <text
        x={SIZE / 2}
        y={SIZE / 2 - 2}
        textAnchor="middle"
        fontSize="28"
        fontWeight="700"
        fill="currentColor"
      >
        {`${shown}/${goal}`}
      </text>
      <text
        x={SIZE / 2}
        y={SIZE / 2 + 22}
        textAnchor="middle"
        fontSize="14"
        fill="currentColor"
      >
        {text.goalUnit}
      </text>
    </svg>
  );
}
