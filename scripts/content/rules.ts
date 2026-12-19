import { pinyin as pinyinPro } from 'pinyin-pro';
import type {
  Character,
  Dialogue,
  Level,
  LevelOutline,
  LevelsManifest,
  Lesson,
  SourceWord,
  Word,
} from '../../src/data/schema';
import { getTones, isPinyinConsistent } from '../../src/lib/pinyin';
import { segment, type Token } from '../../src/lib/segment';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type Severity = 'error' | 'warning' | 'info';

/** One finding of the validator; always names the file and, when known, the id. */
export interface Issue {
  severity: Severity;
  file: string;
  id?: string;
  message: string;
}

/** Parsed data of one file together with its display path. */
export interface Loaded<T> {
  file: string;
  data: T;
}

export interface LevelContent {
  source?: Loaded<SourceWord[]>;
  outline?: Loaded<LevelOutline>;
  words?: Loaded<Word[]>;
  lessons?: Loaded<Lesson[]>;
  dialogues?: Loaded<Dialogue[]>;
}

/** Everything that was loaded and parsed from the content tree. */
export interface ContentSet {
  levels?: Loaded<LevelsManifest>;
  characters?: Loaded<Character[]>;
  byLevel: Partial<Record<Level, LevelContent>>;
}

export interface ValidateOptions {
  /** Returns the pinyin pinyin-pro reads for a sentence. Injectable for tests. */
  readPinyin?: (zh: string) => string;
}

export const LEVELS: readonly Level[] = [1, 2, 3];

/** Display paths of every content file, relative to the project root. */
export const CONTENT_FILES = {
  levels: 'content/levels.json',
  characters: 'content/characters.json',
  source: (level: Level) => `content/source/hsk${level}.json`,
  outline: (level: Level) => `content/hsk${level}/outline.json`,
  words: (level: Level) => `content/hsk${level}/words.json`,
  lessons: (level: Level) => `content/hsk${level}/lessons.json`,
  dialogues: (level: Level) => `content/hsk${level}/dialogues.json`,
} as const;

/** Sentences with at least this many Chinese characters are checked for reuse. */
export const MIN_REPEATED_SENTENCE_LENGTH = 12;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function error(file: string, id: string | undefined, message: string): Issue {
  return { severity: 'error', file, id, message };
}

function warning(file: string, id: string | undefined, message: string): Issue {
  return { severity: 'warning', file, id, message };
}

function info(file: string, id: string | undefined, message: string): Issue {
  return { severity: 'info', file, id, message };
}

function levelContent(set: ContentSet, level: Level): LevelContent {
  return set.byLevel[level] ?? {};
}

function statusOf(set: ContentSet, level: Level): 'complete' | 'in-progress' {
  const entry = set.levels?.data.find((e) => e.level === level);
  return entry?.status ?? 'in-progress';
}

function normalizePinyin(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ');
}

const HAN_RE = /^\p{Script=Han}$/u;

function hanOnly(text: string): string {
  return Array.from(text)
    .filter((ch) => HAN_RE.test(ch))
    .join('');
}

/** Hanzi of every source and authored word of `level` and below. */
export function vocabularyFor(set: ContentSet, level: Level): Set<string> {
  const vocab = new Set<string>();
  for (const l of LEVELS) {
    if (l > level) continue;
    const lc = levelContent(set, l);
    for (const row of lc.source?.data ?? []) vocab.add(row.hanzi);
    for (const word of lc.words?.data ?? []) vocab.add(word.hanzi);
  }
  return vocab;
}

function characterNames(set: ContentSet): string[] {
  return (set.characters?.data ?? []).map((c) => c.hanzi);
}

/** Hanzi of source words above `level`, mapped to the level they belong to. */
function higherLevelWords(set: ContentSet, level: Level): Map<string, Level> {
  const map = new Map<string, Level>();
  for (const l of LEVELS) {
    if (l <= level) continue;
    const lc = levelContent(set, l);
    for (const row of lc.source?.data ?? []) map.set(row.hanzi, l);
    for (const word of lc.words?.data ?? []) map.set(word.hanzi, l);
  }
  return map;
}

/* ------------------------------------------------------------------ */
/* Rule 1: unique ids                                                  */
/* ------------------------------------------------------------------ */

/** No id may occur twice inside one file or across the files of one kind. */
export function checkDuplicateIds(set: ContentSet): Issue[] {
  const kinds = new Map<string, { file: string; id: string }[]>();
  const add = (kind: string, file: string, ids: Iterable<string>): void => {
    const list = kinds.get(kind) ?? [];
    for (const id of ids) list.push({ file, id });
    kinds.set(kind, list);
  };

  if (set.characters) {
    add(
      'character',
      set.characters.file,
      set.characters.data.map((c) => c.id),
    );
  }
  for (const level of LEVELS) {
    const lc = levelContent(set, level);
    if (lc.source)
      add(
        'source word',
        lc.source.file,
        lc.source.data.map((w) => w.id),
      );
    if (lc.words)
      add(
        'word',
        lc.words.file,
        lc.words.data.map((w) => w.id),
      );
    if (lc.lessons)
      add(
        'lesson',
        lc.lessons.file,
        lc.lessons.data.map((l) => l.id),
      );
    if (lc.dialogues) {
      add(
        'dialogue',
        lc.dialogues.file,
        lc.dialogues.data.map((d) => d.id),
      );
    }
    if (lc.outline) {
      add(
        'outline lesson',
        lc.outline.file,
        lc.outline.data.lessons.map((l) => l.id),
      );
      add(
        'outline group',
        lc.outline.file,
        lc.outline.data.groups.map((g) => g.id),
      );
    }
  }

  const issues: Issue[] = [];
  for (const [kind, entries] of kinds) {
    const firstFile = new Map<string, string>();
    for (const { file, id } of entries) {
      const earlier = firstFile.get(id);
      if (earlier === undefined) {
        firstFile.set(id, file);
      } else {
        const where =
          earlier === file ? 'earlier in the same file' : `in ${earlier}`;
        issues.push(error(file, id, `duplicate ${kind} id, also ${where}`));
      }
    }
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* Rule 2: words against the source list                               */
/* ------------------------------------------------------------------ */

export function checkWordsAgainstSource(set: ContentSet): Issue[] {
  const issues: Issue[] = [];
  for (const level of LEVELS) {
    const lc = levelContent(set, level);
    const status = statusOf(set, level);
    if (!lc.words && !lc.source && status !== 'complete') continue;

    const wordsFile = lc.words?.file ?? CONTENT_FILES.words(level);
    const words = lc.words?.data ?? [];
    const rows = lc.source?.data ?? [];
    const rowById = new Map(rows.map((r) => [r.id, r]));

    if (words.length > 0 && !lc.source) {
      issues.push(
        error(
          wordsFile,
          undefined,
          `no source list ${CONTENT_FILES.source(level)} for HSK ${level}`,
        ),
      );
    }

    for (const word of words) {
      if (word.level !== level) {
        issues.push(
          error(
            wordsFile,
            word.id,
            `word level ${word.level} does not match its file (HSK ${level})`,
          ),
        );
      }
      const row = rowById.get(word.id);
      if (!row) {
        if (lc.source) {
          issues.push(
            error(
              wordsFile,
              word.id,
              `no source row with this id in ${lc.source.file}`,
            ),
          );
        }
        continue;
      }
      if (row.hanzi !== word.hanzi) {
        issues.push(
          error(
            wordsFile,
            word.id,
            `hanzi "${word.hanzi}" differs from source "${row.hanzi}"`,
          ),
        );
      }
      if (normalizePinyin(row.pinyin) !== normalizePinyin(word.pinyin)) {
        issues.push(
          error(
            wordsFile,
            word.id,
            `pinyin "${word.pinyin}" differs from source "${row.pinyin}"`,
          ),
        );
      }
    }

    if (status === 'complete') {
      const authored = new Set(words.map((w) => w.id));
      for (const row of rows) {
        if (!authored.has(row.id)) {
          issues.push(
            error(
              wordsFile,
              row.id,
              `source word "${row.hanzi}" is missing from a complete level`,
            ),
          );
        }
      }
      if (lc.source && words.length !== rows.length) {
        issues.push(
          error(
            wordsFile,
            undefined,
            `complete level has ${words.length} words but the source list has ${rows.length}`,
          ),
        );
      }
    } else if (lc.source) {
      issues.push(
        info(
          wordsFile,
          undefined,
          `HSK ${level} is in progress: ${words.length} of ${rows.length} source words authored`,
        ),
      );
    }
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* Rule 3: lessons, dialogues and outlines                             */
/* ------------------------------------------------------------------ */

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((id, i) => id === sb[i]);
}

export function checkLessonStructure(set: ContentSet): Issue[] {
  const issues: Issue[] = [];
  const allDialogueIds = new Set<string>();
  for (const level of LEVELS) {
    for (const d of levelContent(set, level).dialogues?.data ?? [])
      allDialogueIds.add(d.id);
  }

  for (const level of LEVELS) {
    const lc = levelContent(set, level);
    const status = statusOf(set, level);
    if (!lc.words && !lc.lessons && !lc.outline && status !== 'complete')
      continue;

    const wordsFile = lc.words?.file ?? CONTENT_FILES.words(level);
    const lessonsFile = lc.lessons?.file ?? CONTENT_FILES.lessons(level);
    const authoredIds = new Set((lc.words?.data ?? []).map((w) => w.id));
    const lessons = lc.lessons?.data ?? [];
    const outline = lc.outline?.data;
    const outlineById = new Map((outline?.lessons ?? []).map((l) => [l.id, l]));

    const lessonsOfWord = new Map<string, string[]>();
    for (const lesson of lessons) {
      if (lesson.level !== level) {
        issues.push(
          error(
            lessonsFile,
            lesson.id,
            `lesson level ${lesson.level} does not match its file (HSK ${level})`,
          ),
        );
      }
      for (const wordId of lesson.wordIds) {
        if (!authoredIds.has(wordId)) {
          issues.push(
            error(
              lessonsFile,
              lesson.id,
              `lesson word ${wordId} is not authored in ${wordsFile}`,
            ),
          );
        }
        const list = lessonsOfWord.get(wordId) ?? [];
        list.push(lesson.id);
        lessonsOfWord.set(wordId, list);
      }
      if (!allDialogueIds.has(lesson.dialogueId)) {
        issues.push(
          error(
            lessonsFile,
            lesson.id,
            `dialogue ${lesson.dialogueId} does not exist`,
          ),
        );
      }
      if (outline) {
        const entry = outlineById.get(lesson.id);
        if (!entry) {
          issues.push(
            error(
              lessonsFile,
              lesson.id,
              `lesson has no entry in ${lc.outline?.file ?? CONTENT_FILES.outline(level)}`,
            ),
          );
        } else if (!sameIds(lesson.wordIds, entry.wordIds)) {
          const missing = entry.wordIds.filter(
            (w) => !lesson.wordIds.includes(w),
          );
          const extra = lesson.wordIds.filter(
            (w) => !entry.wordIds.includes(w),
          );
          const parts = [
            missing.length > 0 ? `missing ${missing.join(', ')}` : '',
            extra.length > 0 ? `unexpected ${extra.join(', ')}` : '',
          ].filter(Boolean);
          issues.push(
            error(
              lessonsFile,
              lesson.id,
              `wordIds differ from the outline (${parts.join('; ') || 'duplicates or order'})`,
            ),
          );
        }
      }
    }

    for (const word of lc.words?.data ?? []) {
      const owners = lessonsOfWord.get(word.id) ?? [];
      if (owners.length === 0) {
        issues.push(error(wordsFile, word.id, 'word is not in any lesson'));
      } else if (owners.length > 1) {
        issues.push(
          error(
            wordsFile,
            word.id,
            `word is in ${owners.length} lessons: ${owners.join(', ')}`,
          ),
        );
      }
    }

    if (outline) issues.push(...checkOutline(set, level));

    if (status === 'complete' && outline) {
      const existing = new Set(lessons.map((l) => l.id));
      for (const entry of outline.lessons) {
        if (!existing.has(entry.id)) {
          issues.push(
            error(
              lessonsFile,
              entry.id,
              'outline lesson is missing from a complete level',
            ),
          );
        }
      }
    }
  }
  return issues;
}

function checkOutline(set: ContentSet, level: Level): Issue[] {
  const issues: Issue[] = [];
  const lc = levelContent(set, level);
  const loaded = lc.outline;
  if (!loaded) return issues;
  const file = loaded.file;
  const outline = loaded.data;
  const rows = lc.source?.data ?? [];

  if (outline.level !== level) {
    issues.push(
      error(
        file,
        undefined,
        `outline level ${outline.level} does not match its folder (HSK ${level})`,
      ),
    );
  }

  const lessonsOfWord = new Map<string, string[]>();
  for (const lesson of outline.lessons) {
    for (const wordId of lesson.wordIds) {
      const list = lessonsOfWord.get(wordId) ?? [];
      list.push(lesson.id);
      lessonsOfWord.set(wordId, list);
    }
  }
  const sourceIds = new Set(rows.map((r) => r.id));
  for (const row of rows) {
    const owners = lessonsOfWord.get(row.id) ?? [];
    if (owners.length === 0) {
      issues.push(
        error(
          file,
          row.id,
          `source word "${row.hanzi}" is in no outline lesson`,
        ),
      );
    } else if (owners.length > 1) {
      issues.push(
        error(
          file,
          row.id,
          `source word "${row.hanzi}" is in ${owners.length} outline lessons: ${owners.join(', ')}`,
        ),
      );
    }
  }
  if (lc.source) {
    for (const [wordId, owners] of lessonsOfWord) {
      if (!sourceIds.has(wordId)) {
        issues.push(
          error(
            file,
            owners[0],
            `outline lists ${wordId}, which is not a source word of HSK ${level}`,
          ),
        );
      }
    }
  }

  const rank = new Map(
    [...outline.lessons]
      .sort((a, b) => a.order - b.order)
      .map((l, i) => [l.id, i]),
  );
  const groupsOfLesson = new Map<string, string[]>();
  for (const group of outline.groups) {
    let previous: number | undefined;
    let ordered = true;
    for (const lessonId of group.lessonIds) {
      const r = rank.get(lessonId);
      if (r === undefined) {
        issues.push(
          error(
            file,
            group.id,
            `group lists unknown outline lesson ${lessonId}`,
          ),
        );
        ordered = true;
        previous = undefined;
        continue;
      }
      if (previous !== undefined && r !== previous + 1) ordered = false;
      previous = r;
      const list = groupsOfLesson.get(lessonId) ?? [];
      list.push(group.id);
      groupsOfLesson.set(lessonId, list);
    }
    if (!ordered) {
      issues.push(
        error(
          file,
          group.id,
          `group lessons are not consecutive and ascending: ${group.lessonIds.join(', ')}`,
        ),
      );
    }
  }
  for (const lesson of outline.lessons) {
    const owners = groupsOfLesson.get(lesson.id) ?? [];
    if (owners.length === 0) {
      issues.push(error(file, lesson.id, 'outline lesson is in no group'));
    } else if (owners.length > 1) {
      issues.push(
        error(
          file,
          lesson.id,
          `outline lesson is in ${owners.length} groups: ${owners.join(', ')}`,
        ),
      );
    }
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* Rule 4: pinyin, tones and hanzi                                     */
/* ------------------------------------------------------------------ */

export function checkPinyinAndTones(set: ContentSet): Issue[] {
  const issues: Issue[] = [];
  for (const level of LEVELS) {
    const loaded = levelContent(set, level).words;
    if (!loaded) continue;
    for (const word of loaded.data) {
      if (!isPinyinConsistent(word.hanzi, word.pinyin, word.tones)) {
        issues.push(
          error(
            loaded.file,
            word.id,
            `syllables of "${word.pinyin}", tones [${word.tones.join(', ')}] and hanzi "${word.hanzi}" do not line up`,
          ),
        );
      }
      const expected = getTones(word.pinyin);
      const same =
        expected.length === word.tones.length &&
        expected.every((t, i) => t === word.tones[i]);
      if (!same) {
        issues.push(
          error(
            loaded.file,
            word.id,
            `tones [${word.tones.join(', ')}] differ from the tones of "${word.pinyin}" [${expected.join(', ')}]`,
          ),
        );
      }
    }
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* Rule 5: vocabulary of examples and dialogue lines                   */
/* ------------------------------------------------------------------ */

interface TextUnit {
  level: Level;
  file: string;
  id: string;
  where: string;
  zh: string;
  pinyin: string;
  properNouns: readonly string[];
}

function textUnits(set: ContentSet): TextUnit[] {
  const units: TextUnit[] = [];
  for (const level of LEVELS) {
    const lc = levelContent(set, level);
    if (lc.words) {
      for (const word of lc.words.data) {
        units.push({
          level,
          file: lc.words.file,
          id: word.id,
          where: 'example sentence',
          zh: word.example.zh,
          pinyin: word.example.pinyin,
          properNouns: [],
        });
      }
    }
    if (lc.dialogues) {
      for (const dialogue of lc.dialogues.data) {
        dialogue.lines.forEach((line, i) => {
          units.push({
            level,
            file: lc.dialogues!.file,
            id: dialogue.id,
            where: `line ${i + 1}`,
            zh: line.zh,
            pinyin: line.pinyin,
            properNouns: dialogue.properNouns,
          });
        });
      }
    }
  }
  return units;
}

interface UnknownRun {
  text: string;
  start: number;
  end: number;
}

function unknownRuns(tokens: readonly Token[]): UnknownRun[] {
  const runs: UnknownRun[] = [];
  let offset = 0;
  let current: UnknownRun | null = null;
  for (const token of tokens) {
    const end = offset + token.text.length;
    if (token.kind === 'unknown') {
      if (current && current.end === offset) {
        current.text += token.text;
        current.end = end;
      } else {
        current = { text: token.text, start: offset, end };
        runs.push(current);
      }
    }
    offset = end;
  }
  return runs;
}

export function checkVocabulary(set: ContentSet): Issue[] {
  const issues: Issue[] = [];
  const names = characterNames(set);
  for (const unit of textUnits(set)) {
    const vocab = vocabularyFor(set, unit.level);
    const tokens = segment(unit.zh, vocab, [...unit.properNouns, ...names]);
    const higher = higherLevelWords(set, unit.level);
    for (const run of unknownRuns(tokens)) {
      const hints: string[] = [];
      for (const [hanzi, level] of higher) {
        let from = unit.zh.indexOf(hanzi);
        while (from !== -1) {
          if (from < run.end && from + hanzi.length > run.start) {
            hints.push(`"${hanzi}" belongs to HSK ${level}`);
            break;
          }
          from = unit.zh.indexOf(hanzi, from + 1);
        }
      }
      const chars = Array.from(run.text).join(' ');
      issues.push(
        error(
          unit.file,
          unit.id,
          `unknown token "${run.text}" (character ${chars}) in ${unit.where} "${unit.zh}"${hints.length > 0 ? `: ${hints.join('; ')}` : ''}`,
        ),
      );
    }
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* Rule 6: repeated long sentences                                     */
/* ------------------------------------------------------------------ */

export function checkRepeatedSentences(set: ContentSet): Issue[] {
  const issues: Issue[] = [];
  const seen = new Map<string, { file: string; id: string; where: string }>();
  for (const unit of textUnits(set)) {
    for (const sentence of unit.zh.split(/[。！？!?；;…\n]+/u)) {
      const key = hanOnly(sentence);
      if (Array.from(key).length < MIN_REPEATED_SENTENCE_LENGTH) continue;
      const first = seen.get(key);
      if (!first) {
        seen.set(key, { file: unit.file, id: unit.id, where: unit.where });
      } else {
        issues.push(
          warning(
            unit.file,
            unit.id,
            `sentence "${key}" in ${unit.where} also appears in ${first.file} (${first.id}, ${first.where})`,
          ),
        );
      }
    }
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* Rule 7: dialogue uses a word taught in a later lesson               */
/* ------------------------------------------------------------------ */

export function checkDialogueWordOrder(set: ContentSet): Issue[] {
  const issues: Issue[] = [];
  const dialogues = new Map<string, Dialogue>();
  const dialogueFile = new Map<string, string>();
  for (const level of LEVELS) {
    const loaded = levelContent(set, level).dialogues;
    for (const d of loaded?.data ?? []) {
      dialogues.set(d.id, d);
      dialogueFile.set(d.id, loaded!.file);
    }
  }
  const names = characterNames(set);

  for (const level of LEVELS) {
    const lc = levelContent(set, level);
    if (!lc.outline || !lc.lessons) continue;
    const orderOfLesson = new Map(
      lc.outline.data.lessons.map((l) => [l.id, l.order]),
    );
    const orderOfWord = new Map<string, number>();
    for (const lesson of lc.outline.data.lessons) {
      for (const wordId of lesson.wordIds)
        orderOfWord.set(wordId, lesson.order);
    }
    const idsOfHanzi = new Map<string, string[]>();
    const register = (id: string, hanzi: string): void => {
      const list = idsOfHanzi.get(hanzi) ?? [];
      if (!list.includes(id)) list.push(id);
      idsOfHanzi.set(hanzi, list);
    };
    for (const row of lc.source?.data ?? []) register(row.id, row.hanzi);
    for (const word of lc.words?.data ?? []) register(word.id, word.hanzi);
    const vocab = vocabularyFor(set, level);

    for (const lesson of lc.lessons.data) {
      const lessonOrder = orderOfLesson.get(lesson.id) ?? lesson.order;
      const dialogue = dialogues.get(lesson.dialogueId);
      if (!dialogue) continue;
      const reported = new Set<string>();
      for (const line of dialogue.lines) {
        const tokens = segment(line.zh, vocab, [
          ...dialogue.properNouns,
          ...names,
        ]);
        for (const token of tokens) {
          if (token.kind !== 'word' || reported.has(token.text)) continue;
          const orders = (idsOfHanzi.get(token.text) ?? [])
            .map((id) => orderOfWord.get(id))
            .filter((o): o is number => o !== undefined);
          if (orders.length === 0 || Math.min(...orders) <= lessonOrder)
            continue;
          reported.add(token.text);
          issues.push(
            warning(
              dialogueFile.get(dialogue.id) ?? CONTENT_FILES.dialogues(level),
              dialogue.id,
              `uses word "${token.text}" which the outline teaches in lesson ${Math.min(...orders)}, after lesson ${lessonOrder} (${lesson.id})`,
            ),
          );
        }
      }
    }
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* pinyin-pro cross-check (warnings only)                              */
/* ------------------------------------------------------------------ */

export function readPinyinWithPinyinPro(zh: string): string {
  return pinyinPro(zh, {
    toneType: 'symbol',
    type: 'array',
    nonZh: 'removed',
  }).join(' ');
}

function comparablePinyin(text: string): string {
  // Erhua is written "diǎnr" in the data but read as "diǎn ér" by pinyin-pro.
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}]/gu, '')
    .replace(/ér|er/g, 'r');
}

export function checkPinyinProAgreement(
  set: ContentSet,
  readPinyin: (zh: string) => string = readPinyinWithPinyinPro,
): Issue[] {
  const issues: Issue[] = [];
  for (const unit of textUnits(set)) {
    const expected = readPinyin(unit.zh);
    if (comparablePinyin(expected) !== comparablePinyin(unit.pinyin)) {
      issues.push(
        warning(
          unit.file,
          unit.id,
          `pinyin-pro reads "${expected}" but ${unit.where} has "${unit.pinyin}"`,
        ),
      );
    }
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

/** Runs every rule and returns the findings in rule order. */
export function validateContent(
  set: ContentSet,
  options: ValidateOptions = {},
): Issue[] {
  return [
    ...checkDuplicateIds(set),
    ...checkWordsAgainstSource(set),
    ...checkLessonStructure(set),
    ...checkPinyinAndTones(set),
    ...checkVocabulary(set),
    ...checkRepeatedSentences(set),
    ...checkDialogueWordOrder(set),
    ...checkPinyinProAgreement(set, options.readPinyin),
  ];
}
