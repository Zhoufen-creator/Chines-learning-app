import type {
  Level,
  LessonOutline,
  SourceWord,
  Word,
} from '../../src/data/schema';
import { getTones } from '../../src/lib/pinyin';
import { CONTENT_FILES, LEVELS, type ContentSet } from './rules';

const LESSON_ID_RE = /^h([123])-l(\d{2})$/;

/** The brief is printed in one piece, so it must stay under this many lines. */
export const MAX_BRIEF_LINES = 50;

export const AUTHORING_CONVENTIONS: readonly string[] = [
  '- Pinyin is spaced by syllable (xué shēng), with tone marks.',
  '- Write 不 and 一 with their base tones (bù, yī), not the sandhi tones.',
  '- Keep the neutral tones of the source (bà ba has tones 4, 0).',
  '- Original text only: never copy sentences from HSK books.',
  '- reviewed is false on every word and nothing else is marked reviewed.',
];

export class BriefError extends Error {}

interface LessonRef {
  level: Level;
  entry: LessonOutline;
}

/** A word as the brief shows it; taken from the source list or the words file. */
interface WordRow {
  id: string;
  hanzi: string;
  pinyin: string;
  pos?: string;
}

function wordRows(
  source: readonly SourceWord[] | undefined,
  words: readonly Word[] | undefined,
): WordRow[] {
  const byId = new Map<string, WordRow>();
  for (const w of words ?? []) {
    byId.set(w.id, { id: w.id, hanzi: w.hanzi, pinyin: w.pinyin, pos: w.pos });
  }
  for (const s of source ?? []) {
    byId.set(s.id, { id: s.id, hanzi: s.hanzi, pinyin: s.pinyin, pos: s.pos });
  }
  return [...byId.values()];
}

function rowsOf(set: ContentSet, level: Level): WordRow[] {
  const lc = set.byLevel[level];
  return wordRows(lc?.source?.data, lc?.words?.data);
}

function lessonsOfLevel(set: ContentSet, level: Level): LessonOutline[] {
  const entries = set.byLevel[level]?.outline?.data.lessons ?? [];
  return [...entries].sort((a, b) => a.order - b.order);
}

/** How many lessons (and so episodes) a level has, with fallbacks to the data. */
function lessonCount(set: ContentSet, level: Level): number {
  const lc = set.byLevel[level];
  return (
    lc?.outline?.data.lessons.length ??
    lc?.lessons?.data.length ??
    lc?.dialogues?.data.length ??
    lc?.parts?.length ??
    0
  );
}

function uniqueHanzi(
  ids: Iterable<string>,
  rows: ReadonlyMap<string, WordRow>,
): string[] {
  const seen = new Set<string>();
  for (const id of ids) {
    const row = rows.get(id);
    if (row) seen.add(row.hanzi);
  }
  return [...seen];
}

function group(label: string, items: readonly string[]): string {
  return `${label} (${items.length}): ${items.length > 0 ? items.join(' ') : '(none)'}`;
}

function neighbour(label: string, ref: LessonRef | undefined): string {
  if (!ref) return `${label}: (none)`;
  return `${label}: ${ref.entry.id} "${ref.entry.title}" - ${ref.entry.synopsis}`;
}

/**
 * Everything an author needs to write one lesson, as at most
 * MAX_BRIEF_LINES lines. Long lines are fine; extra lines are not.
 */
export function buildBrief(set: ContentSet, lessonId: string): string[] {
  const match = LESSON_ID_RE.exec(lessonId);
  if (!match) {
    throw new BriefError(`${lessonId} is not a lesson id like h2-l01`);
  }
  const level = Number(match[1]) as Level;
  const lessonNumber = Number(match[2]);
  const own = lessonsOfLevel(set, level);
  const index = own.findIndex((l) => l.id === lessonId);
  if (index < 0) {
    throw new BriefError(
      `${lessonId} has no entry in ${CONTENT_FILES.outline(level)}`,
    );
  }
  const entry = own[index];

  // The whole course in reading order, for the neighbours across levels.
  const course: LessonRef[] = LEVELS.flatMap((l) =>
    lessonsOfLevel(set, l).map((e) => ({ level: l, entry: e })),
  );
  const at = course.findIndex((r) => r.entry.id === lessonId);
  const before = at > 0 ? course[at - 1] : undefined;
  const after = at >= 0 ? course[at + 1] : undefined;

  const lowerLessons = LEVELS.filter((l) => l < level).reduce(
    (sum, l) => sum + lessonCount(set, l),
    0,
  );
  const episode = lowerLessons + index + 1;

  const rows = rowsOf(set, level);
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const ownWordLines = entry.wordIds.map((id) => {
    const row = rowById.get(id);
    if (!row) return `${id} | (not in ${CONTENT_FILES.source(level)})`;
    const tones = getTones(row.pinyin).join(' ');
    return `${row.id} | ${row.hanzi} | ${row.pinyin} | tones ${tones} | ${row.pos ?? '-'}`;
  });

  const earlierIds = own.slice(0, index).flatMap((l) => l.wordIds);
  const laterIds = own.slice(index + 1).flatMap((l) => l.wordIds);
  const taken = new Set(entry.wordIds.map((id) => rowById.get(id)?.hanzi));
  const earlier = uniqueHanzi(earlierIds, rowById).filter((h) => !taken.has(h));
  const later = uniqueHanzi(laterIds, rowById).filter((h) => !taken.has(h));
  const lowerHanzi = new Set<string>();
  for (const l of LEVELS) {
    if (l >= level) continue;
    for (const row of rowsOf(set, l)) lowerHanzi.add(row.hanzi);
  }

  const cast = (set.characters?.data ?? []).map(
    (c) => `${c.id}=${c.hanzi} (${c.pinyin}; ${c.nameVi}; ${c.roleVi})`,
  );
  const dialogueId = `h${level}-d${match[2]}`;

  return [
    `Lesson brief ${lessonId}: HSK ${level}, lesson ${lessonNumber} of ${own.length}`,
    `Title: ${entry.title}`,
    `Topic: ${entry.topic}`,
    `Map stop: ${entry.mapStop}`,
    `Synopsis: ${entry.synopsis}`,
    neighbour('Previous lesson', before),
    neighbour('Next lesson', after),
    `Expected episode number: ${episode}`,
    `Dialogue id: ${dialogueId}`,
    `Part file: ${CONTENT_FILES.part(level, lessonNumber)}`,
    `Words (${ownWordLines.length}), as id | hanzi | pinyin | tones | pos:`,
    ...ownWordLines,
    `Cast, as id=hanzi (pinyin; name; role): ${cast.length > 0 ? cast.join(', ') : '(none)'}`,
    group('Hanzi taught in earlier lessons of this level', earlier),
    group('Hanzi taught later in this level (allowed, better avoided)', later),
    group(`Hanzi of lower levels${level > 1 ? ` (HSK 1-${level - 1})` : ''}`, [
      ...lowerHanzi,
    ]),
    'Authoring conventions:',
    ...AUTHORING_CONVENTIONS,
  ];
}
