export interface CandidateSentence {
  zh: string;
  pinyin: string;
  vi: string;
}

/** Local calendar date (YYYY-MM-DD) of `now` in the given IANA time zone. */
export function localDateKey(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string): string =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Picks one sentence deterministically from the local day in `timeZone`:
 * the same day always gives the same sentence, consecutive days move on to the next one.
 */
export function pickSentenceOfDay<T extends CandidateSentence>(
  candidates: readonly T[],
  now: Date,
  timeZone: string,
): T | null {
  if (candidates.length === 0) return null;
  const [y, m, d] = localDateKey(now, timeZone).split('-').map(Number);
  const dayNumber = Math.floor(
    Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86_400_000,
  );
  const index =
    ((dayNumber % candidates.length) + candidates.length) % candidates.length;
  return candidates[index] ?? null;
}
