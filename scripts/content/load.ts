import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  CharacterSchema,
  DialogueSchema,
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

  const content: ContentSet = {
    levels: read(CONTENT_FILES.levels, LevelsManifestSchema),
    characters: read(CONTENT_FILES.characters, z.array(CharacterSchema)),
    byLevel: {},
  };
  for (const level of LEVELS) {
    const lc: LevelContent = {
      source: read(CONTENT_FILES.source(level), z.array(SourceWordSchema)),
      outline: read(CONTENT_FILES.outline(level), LevelOutlineSchema),
      words: read(CONTENT_FILES.words(level), z.array(WordSchema)),
      lessons: read(CONTENT_FILES.lessons(level), z.array(LessonSchema)),
      dialogues: read(CONTENT_FILES.dialogues(level), z.array(DialogueSchema)),
    };
    content.byLevel[level] = lc;
  }
  return { content, issues };
}
