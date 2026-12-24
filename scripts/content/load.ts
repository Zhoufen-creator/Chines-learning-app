import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  CharacterSchema,
  DialogueSchema,
  type Dialogue,
  type LessonPart,
  type Lesson,
  type Level,
  type Word,
  LessonPartSchema,
  LessonSchema,
  LevelOutlineSchema,
  LevelsManifestSchema,
  SourceWordSchema,
  WordSchema,
} from '../../src/data/schema';
import {
  CONTENT_FILES,
  LEVELS,
  type ContentSet,
  type Issue,
  type LevelContent,
  type Loaded,
} from './rules';

function isDirectory(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

export interface LoadResult {
  content: ContentSet;
  issues: Issue[];
}

const MAX_SCHEMA_ISSUES_PER_FILE = 10;

/**
 * Reads and parses every known content file under `contentDir`.
 * Missing files are skipped; unreadable or invalid files become errors.
 */
export function loadContent(contentDir: string): LoadResult {
  const issues: Issue[] = [];

  function read<T>(
    displayPath: string,
    schema: z.ZodType<T>,
  ): Loaded<T> | undefined {
    const absolute = join(contentDir, displayPath.replace(/^content\//, ''));
    if (!existsSync(absolute)) return undefined;
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(absolute, 'utf8'));
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      issues.push({
        severity: 'error',
        file: displayPath,
        message: `cannot parse JSON: ${reason}`,
      });
      return undefined;
    }
    const result = schema.safeParse(json);
    if (!result.success) {
      const found = result.error.issues;
      for (const issue of found.slice(0, MAX_SCHEMA_ISSUES_PER_FILE)) {
        const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
        issues.push({
          severity: 'error',
          file: displayPath,
          message: `${path}: ${issue.message}`,
        });
      }
      if (found.length > MAX_SCHEMA_ISSUES_PER_FILE) {
        issues.push({
          severity: 'error',
          file: displayPath,
          message: `and ${found.length - MAX_SCHEMA_ISSUES_PER_FILE} more schema errors`,
        });
      }
      return undefined;
    }
    return { file: displayPath, data: result.data };
  }

  /** Reads every content/hsk<level>/parts/l<nn>.json, in lesson order. */
  function readParts(level: Level, partsDir: string): Loaded<LessonPart>[] {
    const parts: Loaded<LessonPart>[] = [];
    for (const name of readdirSync(partsDir).sort()) {
      const display = `${CONTENT_FILES.partsDir(level)}/${name}`;
      const match = /^l(\d{2})\.json$/.exec(name);
      if (!match) {
        issues.push({
          severity: 'error',
          file: display,
          message: 'unexpected file in the parts folder; expected l<nn>.json',
        });
        continue;
      }
      const part = read(display, LessonPartSchema);
      if (!part) continue;
      const expectedId = `h${level}-l${match[1]}`;
      if (part.data.lesson.id !== expectedId) {
        issues.push({
          severity: 'error',
          file: display,
          id: part.data.lesson.id,
          message: `lesson id should be ${expectedId} to match the file name`,
        });
      }
      parts.push(part);
    }
    return parts.sort(
      (a, b) =>
        a.data.lesson.order - b.data.lesson.order ||
        (a.file < b.file ? -1 : a.file > b.file ? 1 : 0),
    );
  }

  /** Puts the words, lessons and dialogues of all parts into one level. */
  function mergeParts(
    level: Level,
    lc: LevelContent,
    parts: Loaded<LessonPart>[],
  ): void {
    const label = CONTENT_FILES.partsDir(level);
    const words = { file: label, data: [] as Word[], origins: [] as string[] };
    const lessons = {
      file: label,
      data: [] as Lesson[],
      origins: [] as string[],
    };
    const dialogues = {
      file: label,
      data: [] as Dialogue[],
      origins: [] as string[],
    };
    for (const part of parts) {
      for (const word of part.data.words) {
        words.data.push(word);
        words.origins.push(part.file);
      }
      lessons.data.push(part.data.lesson);
      lessons.origins.push(part.file);
      dialogues.data.push(part.data.dialogue);
      dialogues.origins.push(part.file);
    }
    lc.words = words;
    lc.lessons = lessons;
    lc.dialogues = dialogues;
    lc.parts = parts;
  }

  const content: ContentSet = {
    levels: read(CONTENT_FILES.levels, LevelsManifestSchema),
    characters: read(CONTENT_FILES.characters, z.array(CharacterSchema)),
    byLevel: {},
  };
  for (const level of LEVELS) {
    const partsDir = join(contentDir, `hsk${level}`, 'parts');
    const hasParts = isDirectory(partsDir);
    const flatFiles = [
      CONTENT_FILES.words(level),
      CONTENT_FILES.lessons(level),
      CONTENT_FILES.dialogues(level),
    ];
    const conflicts = hasParts
      ? flatFiles.filter((f) =>
          existsSync(join(contentDir, f.replace(/^content\//, ''))),
        )
      : [];
    for (const file of conflicts) {
      issues.push({
        severity: 'error',
        file,
        message: `HSK ${level} has both ${CONTENT_FILES.partsDir(level)}/ and ${file}; keep only one of them`,
      });
    }
    const lc: LevelContent = {
      source: read(CONTENT_FILES.source(level), z.array(SourceWordSchema)),
      outline: read(CONTENT_FILES.outline(level), LevelOutlineSchema),
    };
    if (hasParts && conflicts.length === 0) {
      mergeParts(level, lc, readParts(level, partsDir));
    } else {
      lc.words = read(CONTENT_FILES.words(level), z.array(WordSchema));
      lc.lessons = read(CONTENT_FILES.lessons(level), z.array(LessonSchema));
      lc.dialogues = read(
        CONTENT_FILES.dialogues(level),
        z.array(DialogueSchema),
      );
    }
    content.byLevel[level] = lc;
  }
  return { content, issues };
}
