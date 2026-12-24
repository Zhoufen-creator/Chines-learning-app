import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { LessonPart } from '../../src/data/schema';
import { runValidateLesson } from '../validate-lesson';
import {
  makePartsTree,
  partLessonId,
  writeJson,
  writePartsTree,
  type PartsTree,
} from './fixtures';
import { checkLessons } from './lessonCheck';
import type { Issue } from './rules';

const errorsOf = (issues: Issue[]): Issue[] =>
  issues.filter((i) => i.severity === 'error');
const warningsOf = (issues: Issue[]): Issue[] =>
  issues.filter((i) => i.severity === 'warning');
const text = (issues: Issue[]): string =>
  issues.map((i) => `${i.file} ${i.id ?? ''} ${i.message}`).join('\n');

const L1 = partLessonId(1);
const L2 = partLessonId(2);

describe('scoped lesson check', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  /** Writes the tree after `edit` changed part 1 and returns the check of lesson 1. */
  async function checkAfter(
    edit: (part: LessonPart, tree: PartsTree) => void,
  ): Promise<Issue[]> {
    const tree = makePartsTree();
    edit(tree.parts[0], tree);
    dir = mkdtempSync(join(tmpdir(), 'lesson-check-'));
    await writePartsTree(dir, tree);
    return checkLessons(dir, [L1]);
  }

  it('passes a valid lesson with no findings', async () => {
    expect(await checkAfter(() => {})).toEqual([]);
  });

  it('warns, but does not fail, on an empty hanViet', async () => {
    const issues = await checkAfter((part) => {
      part.words[0].hanViet = '';
    });
    expect(errorsOf(issues)).toEqual([]);
    expect(text(warningsOf(issues))).toContain('hanViet is empty');
  });

  it('ignores sibling parts with invalid JSON or unknown words', async () => {
    const tree = makePartsTree();
    dir = mkdtempSync(join(tmpdir(), 'lesson-check-'));
    await writePartsTree(dir, tree);
    expect(errorsOf(await checkLessons(dir, [L1, L2]))).toEqual([]);

    writeFileSync(join(dir, 'hsk2', 'parts', 'l02.json'), '{not json');
    expect(await checkLessons(dir, [L1])).toEqual([]);
    expect(errorsOf(await checkLessons(dir, [L2])).length).toBeGreaterThan(0);

    const sibling = structuredClone(tree.parts[1]);
    sibling.dialogue.lines[0].zh = '猫猫猫。';
    sibling.words[0].example.zh = '猫。';
    await writeJson(dir, 'hsk2/parts/l02.json', sibling);
    expect(await checkLessons(dir, [L1])).toEqual([]);
    expect(errorsOf(await checkLessons(dir, [L2])).length).toBeGreaterThan(0);
  });

  it('fails when the part is missing', async () => {
    const tree = makePartsTree();
    dir = mkdtempSync(join(tmpdir(), 'lesson-check-'));
    await writePartsTree(dir, tree);
    rmSync(join(dir, 'hsk2', 'parts', 'l01.json'));
    const errors = errorsOf(await checkLessons(dir, [L1]));
    expect(text(errors)).toContain('content/hsk2/parts/l01.json');
    expect(text(errors)).toContain('missing');
  });

  it('fails an unformatted file', async () => {
    const tree = makePartsTree();
    dir = mkdtempSync(join(tmpdir(), 'lesson-check-'));
    await writePartsTree(dir, tree);
    writeFileSync(
      join(dir, 'hsk2', 'parts', 'l01.json'),
      JSON.stringify(tree.parts[0]),
    );
    expect(text(errorsOf(await checkLessons(dir, [L1])))).toContain(
      'not formatted with Prettier',
    );
  });

  it('fails words that differ from the outline', async () => {
    const issues = await checkAfter((part) => {
      part.words.pop();
    });
    expect(text(errorsOf(issues))).toContain('words differ from the outline');
  });

  it('fails a pos that differs from the source', async () => {
    const issues = await checkAfter((part) => {
      part.words[3].pos = 'V';
    });
    expect(text(errorsOf(issues))).toContain('differs from the source');
  });

  it('fails reviewed true', async () => {
    const issues = await checkAfter((part) => {
      part.words[0].reviewed = true;
    });
    expect(text(errorsOf(issues))).toContain('reviewed must be false');
  });

  it('fails 9 dialogue lines, and 17', async () => {
    const nine = await checkAfter((part) => {
      part.dialogue.lines.pop();
    });
    expect(text(errorsOf(nine))).toContain('9 lines');
    const seventeen = await checkAfter((part) => {
      part.dialogue.lines.push(...part.dialogue.lines.slice(0, 7));
    });
    expect(text(errorsOf(seventeen))).toContain('17 lines');
  });

  it('fails a dialogue that uses only 7 of the lesson words', async () => {
    const issues = await checkAfter((part) => {
      part.dialogue.lines = part.dialogue.lines.map((line, k) => ({
        ...line,
        zh: `${part.words[k % 7].hanzi}。`,
        pinyin: `${part.words[k % 7].pinyin}.`,
      }));
    });
    expect(errorsOf(issues)).toHaveLength(1);
    expect(text(errorsOf(issues))).toContain('uses 7 of the lesson');
  });

  it('fails 1 grammar note, and 4', async () => {
    const one = await checkAfter((part) => {
      part.lesson.grammarNotes = ['Một.'];
    });
    expect(text(errorsOf(one))).toContain('1 grammar notes');
    const four = await checkAfter((part) => {
      part.lesson.grammarNotes = ['a', 'b', 'c', 'd'];
    });
    expect(text(errorsOf(four))).toContain('4 grammar notes');
  });

  it('fails an argument that is not a lesson id', async () => {
    dir = mkdtempSync(join(tmpdir(), 'lesson-check-'));
    await writePartsTree(dir, makePartsTree());
    expect(text(errorsOf(await checkLessons(dir, ['lesson-1'])))).toContain(
      'not a lesson id',
    );
  });
});

describe('runValidateLesson', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  it('exits 0 for a good lesson and prints only the total', async () => {
    dir = mkdtempSync(join(tmpdir(), 'lesson-run-'));
    await writePartsTree(dir, makePartsTree());
    const result = await runValidateLesson([L1], dir);
    expect(result.exitCode).toBe(0);
    expect(result.lines).toEqual([
      'validate-lesson: 0 error(s), 0 warning(s).',
    ]);
  });

  it('exits 1 for a lesson with errors and prints warnings before errors', async () => {
    const tree = makePartsTree();
    tree.parts[0].words[0].reviewed = true;
    tree.parts[0].words[1].hanViet = '';
    dir = mkdtempSync(join(tmpdir(), 'lesson-run-'));
    await writePartsTree(dir, tree);
    const result = await runValidateLesson([L1, L2], dir);
    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(3);
    expect(result.lines[0]).toMatch(/^warning /);
    expect(result.lines[1]).toMatch(/^error /);
    expect(result.lines[2]).toBe('validate-lesson: 1 error(s), 1 warning(s).');
  });

  it('exits 1 without lesson ids', async () => {
    const result = await runValidateLesson([], 'content');
    expect(result.exitCode).toBe(1);
  });
});
