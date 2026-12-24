import type {
  Character,
  Dialogue,
  Level,
  Lesson,
  Word,
} from '../../src/data/schema';
import { stripTones } from '../../src/lib/pinyin';
import { LEVELS, type ContentSet } from './rules';

/** Contents of public/content/hsk<n>.json. */
export interface LevelBundle {
  level: Level;
  words: Word[];
  lessons: Lesson[];
  dialogues: Dialogue[];
  characters: Character[];
}

/** One entry of public/content/search-index.json. */
export interface SearchEntry {
  id: string;
  hanzi: string;
  pinyin: string;
  /** Pinyin with tone marks removed (ü written as v). */
  pinyinPlain: string;
  hanViet: string;
  meaningVi: string[];
  level: Level;
}

export interface BuiltContent {
  /** Keyed by output file name, e.g. "hsk1.json". Complete levels only. */
  bundles: Record<string, LevelBundle>;
  searchIndex: SearchEntry[];
  /** Every lesson of the complete levels, in level and lesson order. */
  lessons: Lesson[];
}

export const SEARCH_INDEX_FILE = 'search-index.json';
export const LESSONS_FILE = 'lessons.json';

export const bundleFileName = (level: Level): string => `hsk${level}.json`;

/** True when content/levels.json marks the level as complete. */
function isComplete(content: ContentSet, level: Level): boolean {
  return (
    content.levels?.data.find((e) => e.level === level)?.status === 'complete'
  );
}

/**
 * Pure transform: loaded content tree to the generated runtime assets. Only
 * levels marked complete in content/levels.json are emitted, so a half-written
 * level never reaches the app.
 */
export function buildContent(content: ContentSet): BuiltContent {
  const characters = content.characters?.data ?? [];
  const bundles: Record<string, LevelBundle> = {};
  const searchIndex: SearchEntry[] = [];
  const allLessons: Lesson[] = [];

  for (const level of LEVELS) {
    const lc = content.byLevel[level];
    if (!lc || !isComplete(content, level)) continue;

    const words = lc.words?.data ?? [];
    for (const w of words) {
      searchIndex.push({
        id: w.id,
        hanzi: w.hanzi,
        pinyin: w.pinyin,
        pinyinPlain: stripTones(w.pinyin),
        hanViet: w.hanViet,
        meaningVi: [...w.meaningVi],
        level: w.level,
      });
    }

    const lessons = lc.lessons?.data ?? [];
    if (lessons.length === 0) continue;
    allLessons.push(...lessons);
    bundles[bundleFileName(level)] = {
      level,
      words: [...words],
      lessons: [...lessons],
      dialogues: [...(lc.dialogues?.data ?? [])],
      characters: [...characters],
    };
  }

  return { bundles, searchIndex, lessons: allLessons };
}
