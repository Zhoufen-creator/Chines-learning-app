import { z } from 'zod';
import {
  CharacterSchema,
  DialogueSchema,
  LessonSchema,
  LevelSchema,
  WordSchema,
  type Character,
  type Dialogue,
  type Lesson,
  type Level,
  type Word,
} from '../schema';

/** Shape of public/content/hsk<n>.json (see scripts/content/bundle.ts). */
export const LevelBundleSchema = z.object({
  level: LevelSchema,
  words: z.array(WordSchema),
  lessons: z.array(LessonSchema),
  dialogues: z.array(DialogueSchema),
  characters: z.array(CharacterSchema),
});
export type LevelBundle = z.infer<typeof LevelBundleSchema>;

/** One entry of public/content/search-index.json. */
export const SearchEntrySchema = z.object({
  id: z.string().min(1),
  hanzi: z.string().min(1),
  pinyin: z.string().min(1),
  pinyinPlain: z.string(),
  hanViet: z.string(),
  meaningVi: z.array(z.string()),
  level: LevelSchema,
});
export type SearchEntry = z.infer<typeof SearchEntrySchema>;

export const SearchIndexSchema = z.array(SearchEntrySchema);

/** Shape of public/content/lessons.json: the lessons of every complete level. */
export const LessonIndexSchema = z.array(LessonSchema);

const SEARCH_INDEX_FILE = 'search-index.json';
const LESSONS_FILE = 'lessons.json';
const ALL_LEVELS: readonly Level[] = [1, 2, 3];

/** Read-only access to the static learning content. Never backed by Supabase. */
export interface ContentRepository {
  /** The level bundle, or null when its file does not exist (404). */
  getLevel(level: Level): Promise<LevelBundle | null>;
  getLessons(level: Level): Promise<Lesson[]>;
  getLesson(lessonId: string): Promise<Lesson | null>;
  /** Words for the given ids, in the order requested; unknown ids are skipped. */
  getWords(ids: readonly string[]): Promise<Word[]>;
  getDialogue(id: string): Promise<Dialogue | null>;
  getCharacters(): Promise<Character[]>;
  getSearchIndex(): Promise<SearchEntry[]>;
}

export interface FetchContentRepositoryOptions {
  /** Defaults to the Vite base URL (import.meta.env.BASE_URL). */
  baseUrl?: string;
  /** Defaults to the global fetch. */
  fetchFn?: typeof fetch;
}

/** Level number encoded in an id such as "h1-l01" or "h2-0003", or null. */
function levelFromId(id: string): Level | null {
  const match = /^h(\d)-/.exec(id);
  if (!match) return null;
  const parsed = LevelSchema.safeParse(Number(match[1]));
  return parsed.success ? parsed.data : null;
}

export class FetchContentRepository implements ContentRepository {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  /** Cached promises (not results) so concurrent calls share one fetch. */
  private readonly cache = new Map<string, Promise<unknown>>();

  constructor(options: FetchContentRepositoryOptions = {}) {
    const base = options.baseUrl ?? import.meta.env.BASE_URL;
    this.baseUrl = base.endsWith('/') ? base : `${base}/`;
    this.fetchFn = options.fetchFn ?? ((...args) => globalThis.fetch(...args));
  }

  private loadFile<T>(file: string, schema: z.ZodType<T>): Promise<T | null> {
    const cached = this.cache.get(file);
    if (cached) return cached as Promise<T | null>;

    const promise = this.fetchAndParse(file, schema);
    this.cache.set(file, promise);
    // Do not cache failures, so a later call can retry.
    promise.catch(() => {
      if (this.cache.get(file) === promise) this.cache.delete(file);
    });
    return promise;
  }

  private async fetchAndParse<T>(
    file: string,
    schema: z.ZodType<T>,
  ): Promise<T | null> {
    const response = await this.fetchFn(`${this.baseUrl}content/${file}`);
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(
        `Failed to load content file ${file}: HTTP ${response.status}`,
      );
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new Error(`Content file ${file} is not valid JSON`);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new Error(
        `Content file ${file} failed validation: ${parsed.error.message}`,
      );
    }
    return parsed.data;
  }

  /**
   * The lesson index, or null when lessons.json is missing or cannot be
   * loaded; callers then fall back to the level bundles.
   */
  private async loadLessonIndex(): Promise<Lesson[] | null> {
    try {
      return await this.loadFile(LESSONS_FILE, LessonIndexSchema);
    } catch {
      return null;
    }
  }

  private loadBundle(level: Level): Promise<LevelBundle | null> {
    return this.loadFile(`hsk${level}.json`, LevelBundleSchema);
  }

  async getLevel(level: Level): Promise<LevelBundle | null> {
    const index = await this.loadLessonIndex();
    if (index && !index.some((l) => l.level === level)) return null;
    return this.loadBundle(level);
  }

  async getLessons(level: Level): Promise<Lesson[]> {
    const index = await this.loadLessonIndex();
    if (index) return index.filter((l) => l.level === level);
    return (await this.loadBundle(level))?.lessons ?? [];
  }

  async getLesson(lessonId: string): Promise<Lesson | null> {
    const level = levelFromId(lessonId);
    if (level === null) return null;
    const index = await this.loadLessonIndex();
    if (index) return index.find((l) => l.id === lessonId) ?? null;
    const bundle = await this.loadBundle(level);
    return bundle?.lessons.find((l) => l.id === lessonId) ?? null;
  }

  async getWords(ids: readonly string[]): Promise<Word[]> {
    const levels = new Set<Level>();
    for (const id of ids) {
      const level = levelFromId(id);
      if (level !== null) levels.add(level);
    }
    const byId = new Map<string, Word>();
    const bundles = await Promise.all([...levels].map((l) => this.getLevel(l)));
    for (const bundle of bundles) {
      for (const word of bundle?.words ?? []) byId.set(word.id, word);
    }
    const result: Word[] = [];
    for (const id of ids) {
      const word = byId.get(id);
      if (word) result.push(word);
    }
    return result;
  }

  async getDialogue(id: string): Promise<Dialogue | null> {
    const level = levelFromId(id);
    if (level === null) return null;
    const bundle = await this.getLevel(level);
    return bundle?.dialogues.find((d) => d.id === id) ?? null;
  }

  /** Characters are shared by all bundles; read them from the first one present. */
  async getCharacters(): Promise<Character[]> {
    for (const level of ALL_LEVELS) {
      const bundle = await this.getLevel(level);
      if (bundle) return bundle.characters;
    }
    return [];
  }

  async getSearchIndex(): Promise<SearchEntry[]> {
    return (await this.loadFile(SEARCH_INDEX_FILE, SearchIndexSchema)) ?? [];
  }
}

export function createContentRepository(
  options: FetchContentRepositoryOptions = {},
): ContentRepository {
  return new FetchContentRepository(options);
}
