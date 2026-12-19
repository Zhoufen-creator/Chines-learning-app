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
  /** Keyed by output file name, e.g. "hsk1.json". */
  bundles: Record<string, LevelBundle>;
  searchIndex: SearchEntry[];
}

export const SEARCH_INDEX_FILE = 'search-index.json';

export const bundleFileName = (level: Level): string => `hsk${level}.json`;

/** Pure transform: loaded content tree to the generated runtime assets. */
export function buildContent(content: ContentSet): BuiltContent {
  const characters = content.characters?.data ?? [];
  const bundles: Record<string, LevelBundle> = {};
  const searchIndex: SearchEntry[] = [];

  for (const level of LEVELS) {
    const lc = content.byLevel[level];
    if (!lc) continue;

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
    bundles[bundleFileName(level)] = {
      level,
      words: [...words],
      lessons: [...lessons],
      dialogues: [...(lc.dialogues?.data ?? [])],
      characters: [...characters],
    };
  }

  return { bundles, searchIndex };
}
