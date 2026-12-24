import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, resolveConfig } from 'prettier';
import type { Level } from '../../src/data/schema';
import { createSegmenter } from '../../src/lib/segment';
import { loadContent } from './load';
import {
  CONTENT_FILES,
  validateContent,
  vocabularyFor,
  type ContentSet,
  type Issue,
  type ValidateOptions,
} from './rules';

export const MIN_DIALOGUE_LINES = 10;
export const MAX_DIALOGUE_LINES = 16;
export const MIN_LESSON_WORDS_IN_DIALOGUE = 8;
export const MIN_GRAMMAR_NOTES = 2;
export const MAX_GRAMMAR_NOTES = 3;

const LESSON_ID_RE = /^h([123])-l(\d{2})$/;

function issue(
  severity: 'error' | 'warning',
  file: string,
  id: string | undefined,
  message: string,
): Issue {
  return { severity, file, id, message };
}

function absolute(contentDir: string, displayPath: string): string {
  return join(contentDir, displayPath.replace(/^content\//, ''));
}

async function isFormatted(path: string, text: string): Promise<boolean> {
  const config = await resolveConfig(path);
  try {
    return await check(text, { ...config, filepath: path });
  } catch {
    // Not parseable: the loader already reports the JSON error for this file.
    return true;
  }
}

/** Checks of one lesson part that go beyond the rules of validate:content. */
async function checkPart(
  set: ContentSet,
  contentDir: string,
  level: Level,
  lessonId: string,
  partFile: string,
): Promise<Issue[]> {
  const path = absolute(contentDir, partFile);
  if (!existsSync(path)) {
    return [issue('error', partFile, lessonId, 'lesson part file is missing')];
  }

  const issues: Issue[] = [];
  if (!(await isFormatted(path, readFileSync(path, 'utf8')))) {
    issues.push(
      issue(
        'error',
        partFile,
        lessonId,
        `file is not formatted with Prettier; run: npx prettier --write ${partFile}`,
      ),
    );
  }

  const lc = set.byLevel[level] ?? {};
  const outlineEntry = lc.outline?.data.lessons.find((l) => l.id === lessonId);
  if (lc.outline && !outlineEntry) {
    issues.push(
      issue(
        'error',
        partFile,
        lessonId,
        `lesson has no entry in ${lc.outline.file}`,
      ),
    );
  }

  // A part that failed to load already has its schema errors from the loader.
  const part = lc.parts?.find((p) => p.file === partFile)?.data;
  if (!part) return issues;

  if (outlineEntry) {
    const have = new Set(part.words.map((w) => w.id));
    const want = new Set(outlineEntry.wordIds);
    const missing = [...want].filter((id) => !have.has(id));
    const extra = [...have].filter((id) => !want.has(id));
    if (
      missing.length > 0 ||
      extra.length > 0 ||
      part.words.length !== want.size
    ) {
      const detail = [
        missing.length > 0 ? `missing ${missing.join(', ')}` : '',
        extra.length > 0 ? `unexpected ${extra.join(', ')}` : '',
      ].filter(Boolean);
      issues.push(
        issue(
          'error',
          partFile,
          lessonId,
          `words differ from the outline (${detail.join('; ') || 'duplicates'})`,
        ),
      );
    }
  }

  const sourceById = new Map((lc.source?.data ?? []).map((r) => [r.id, r]));
  for (const word of part.words) {
    const row = sourceById.get(word.id);
    if (row?.pos !== undefined && row.pos !== word.pos) {
      issues.push(
        issue(
          'error',
          partFile,
          word.id,
          `pos "${word.pos}" differs from the source "${row.pos}"`,
        ),
      );
    }
    if (word.reviewed) {
      issues.push(
        issue(
          'error',
          partFile,
          word.id,
          'reviewed must be false until a person has checked the word',
        ),
      );
    }
    if (word.hanViet === '') {
      issues.push(issue('warning', partFile, word.id, 'hanViet is empty'));
    }
  }

  const lines = part.dialogue.lines;
  if (lines.length < MIN_DIALOGUE_LINES || lines.length > MAX_DIALOGUE_LINES) {
    issues.push(
      issue(
        'error',
        partFile,
        part.dialogue.id,
        `dialogue has ${lines.length} lines; expected ${MIN_DIALOGUE_LINES} to ${MAX_DIALOGUE_LINES}`,
      ),
    );
  }

  const names = (set.characters?.data ?? []).map((c) => c.hanzi);
  const segmenter = createSegmenter(vocabularyFor(set, level), names);
  const used = new Set<string>();
  for (const line of lines) {
    for (const token of segmenter.segment(line.zh, part.dialogue.properNouns)) {
      if (token.kind === 'word') used.add(token.text);
    }
  }
  const lessonHanzi = new Set(part.words.map((w) => w.hanzi));
  const usedCount = [...lessonHanzi].filter((h) => used.has(h)).length;
  if (usedCount < MIN_LESSON_WORDS_IN_DIALOGUE) {
    issues.push(
      issue(
        'error',
        partFile,
        part.dialogue.id,
        `dialogue uses ${usedCount} of the lesson's words; expected at least ${MIN_LESSON_WORDS_IN_DIALOGUE}`,
      ),
    );
  }

  const notes = part.lesson.grammarNotes.length;
  if (notes < MIN_GRAMMAR_NOTES || notes > MAX_GRAMMAR_NOTES) {
    issues.push(
      issue(
        'error',
        partFile,
        lessonId,
        `lesson has ${notes} grammar notes; expected ${MIN_GRAMMAR_NOTES} to ${MAX_GRAMMAR_NOTES}`,
      ),
    );
  }
  return issues;
}

/**
 * Loads the content tree and returns only the findings about the named
 * lessons: the lessons, their words, their dialogues and their part files.
 * Broken sibling parts are ignored. Warnings and errors only, no info.
 */
export async function checkLessons(
  contentDir: string,
  lessonIds: readonly string[],
  options: ValidateOptions = {},
): Promise<Issue[]> {
  const { content, issues: loadIssues } = loadContent(contentDir);
  const all = [...loadIssues, ...validateContent(content, options)];

  const scopeIds = new Set<string>();
  const scopeFiles = new Set<string>();
  const own: Issue[] = [];

  for (const lessonId of lessonIds) {
    scopeIds.add(lessonId);
    const match = LESSON_ID_RE.exec(lessonId);
    if (!match) {
      own.push(
        issue('error', lessonId, lessonId, 'not a lesson id like h2-l01'),
      );
      continue;
    }
    const level = Number(match[1]) as Level;
    const partFile = CONTENT_FILES.part(level, Number(match[2]));
    scopeFiles.add(partFile);

    const lc = content.byLevel[level] ?? {};
    for (const entry of lc.outline?.data.lessons ?? []) {
      if (entry.id !== lessonId) continue;
      for (const id of entry.wordIds) scopeIds.add(id);
    }
    const part = lc.parts?.find((p) => p.file === partFile)?.data;
    if (part) {
      scopeIds.add(part.dialogue.id);
      scopeIds.add(part.lesson.dialogueId);
      for (const id of part.lesson.wordIds) scopeIds.add(id);
      for (const word of part.words) scopeIds.add(word.id);
    }
    own.push(
      ...(await checkPart(content, contentDir, level, lessonId, partFile)),
    );
  }

  const scoped = all.filter(
    (i) =>
      i.severity !== 'info' &&
      (scopeFiles.has(i.file) || (i.id !== undefined && scopeIds.has(i.id))),
  );
  return [...scoped, ...own];
}
