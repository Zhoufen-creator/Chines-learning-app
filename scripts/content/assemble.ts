import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import type {
  Dialogue,
  Lesson,
  LessonPart,
  Level,
  Word,
} from '../../src/data/schema';
import { checkLessons } from './lessonCheck';
import { loadContent } from './load';
import { CONTENT_FILES, LEVELS, type ContentSet } from './rules';

export interface AssembledLevel {
  words: Word[];
  lessons: Lesson[];
  dialogues: Dialogue[];
}

/** Display paths are relative to the project root; `contentDir` is content/. */
function absolute(contentDir: string, displayPath: string): string {
  return join(contentDir, displayPath.replace(/^content\//, ''));
}

export function isLevel(value: number): value is Level {
  return (LEVELS as readonly number[]).includes(value);
}

/**
 * Puts the parts of a level into the three level files, in outline order.
 * Returns the problems instead when a part is missing, extra or not loaded.
 * Pure: it only reads `set`. Content rules are checked by `assembleLevel`.
 */
export function planAssemble(
  set: ContentSet,
  level: Level,
): { ok: true; level: AssembledLevel } | { ok: false; errors: string[] } {
  const lc = set.byLevel[level];
  const outline = lc?.outline?.data.lessons ?? [];
  if (!lc?.outline) {
    return {
      ok: false,
      errors: [`${CONTENT_FILES.outline(level)} is missing or invalid`],
    };
  }
  const errors: string[] = [];
  const byId = new Map<string, LessonPart>();
  for (const part of lc.parts ?? []) byId.set(part.data.lesson.id, part.data);

  const ordered = [...outline].sort((a, b) => a.order - b.order);
  const parts: LessonPart[] = [];
  for (const entry of ordered) {
    const part = byId.get(entry.id);
    if (part) parts.push(part);
    else
      errors.push(
        `${entry.id}: no valid part in ${CONTENT_FILES.partsDir(level)}`,
      );
  }
  const outlined = new Set(outline.map((l) => l.id));
  for (const id of byId.keys()) {
    if (!outlined.has(id)) {
      errors.push(
        `${id}: part has no entry in ${CONTENT_FILES.outline(level)}`,
      );
    }
  }
  if (outline.length === 0) {
    errors.push(`${CONTENT_FILES.outline(level)} has no lessons`);
  }
  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    level: {
      words: parts.flatMap((p) => p.words),
      lessons: parts.map((p) => p.lesson),
      dialogues: parts.map((p) => p.dialogue),
    },
  };
}

async function prettyJson(path: string, data: unknown): Promise<string> {
  const config = await resolveConfig(path);
  return format(JSON.stringify(data), { ...config, filepath: path });
}

export type AssembleResult =
  { ok: true; files: string[] } | { ok: false; errors: string[] };

/**
 * Turns content/hsk<level>/parts/ into words.json, lessons.json and
 * dialogues.json and deletes the parts folder. Every outline lesson needs a
 * valid part. On any problem nothing on disk is changed.
 */
export async function assembleLevel(
  contentDir: string,
  level: Level,
): Promise<AssembleResult> {
  const partsDir = absolute(contentDir, CONTENT_FILES.partsDir(level));
  if (!existsSync(partsDir)) {
    return {
      ok: false,
      errors: [`${CONTENT_FILES.partsDir(level)} does not exist`],
    };
  }
  const targets = [
    CONTENT_FILES.words(level),
    CONTENT_FILES.lessons(level),
    CONTENT_FILES.dialogues(level),
  ];
  const present = targets.filter((f) => existsSync(absolute(contentDir, f)));
  if (present.length > 0) {
    return {
      ok: false,
      errors: present.map(
        (f) => `${f} already exists; keep only one of it and the parts`,
      ),
    };
  }

  const { content, issues: loadIssues } = loadContent(contentDir);
  const partsLabel = CONTENT_FILES.partsDir(level);
  const errors = loadIssues
    .filter(
      (i) => i.severity === 'error' && i.file.startsWith(`${partsLabel}/`),
    )
    .map((i) => `${i.file}: ${i.message}`);

  const plan = planAssemble(content, level);
  if (!plan.ok) errors.push(...plan.errors);

  const ids = content.byLevel[level]?.outline?.data.lessons.map((l) => l.id);
  if (ids && ids.length > 0) {
    const found = await checkLessons(contentDir, ids);
    for (const i of found) {
      if (i.severity !== 'error') continue;
      errors.push(`${i.file}${i.id ? ` [${i.id}]` : ''}: ${i.message}`);
    }
  }
  if (errors.length > 0 || !plan.ok) {
    return { ok: false, errors: [...new Set(errors)] };
  }

  const outputs = [
    [targets[0], plan.level.words],
    [targets[1], plan.level.lessons],
    [targets[2], plan.level.dialogues],
  ] as const;
  const texts: [string, string][] = [];
  for (const [file, data] of outputs) {
    const path = absolute(contentDir, file);
    texts.push([path, await prettyJson(path, data)]);
  }
  for (const [path, text] of texts) writeFileSync(path, text);
  rmSync(partsDir, { recursive: true, force: true });
  return { ok: true, files: targets };
}
