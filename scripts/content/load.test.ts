import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  makePartsTree,
  partDialogueId,
  partLessonId,
  writeJson,
  writePartsTree,
} from './fixtures';
import { loadContent } from './load';
import { validateContent, type Issue } from './rules';

const errorsOf = (issues: Issue[]): Issue[] =>
  issues.filter((i) => i.severity === 'error');

describe('loadContent with lesson parts', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });
  const newDir = (): string => {
    dir = mkdtempSync(join(tmpdir(), 'content-parts-'));
    return dir;
  };

  it('merges the parts in lesson order and validates with 0 errors', async () => {
    const tree = makePartsTree();
    await writePartsTree(newDir(), tree);
    const { content, issues } = loadContent(dir);
    expect(issues).toEqual([]);

    const lc = content.byLevel[2];
    expect(lc?.lessons?.data.map((l) => l.id)).toEqual([
      partLessonId(1),
      partLessonId(2),
    ]);
    expect(lc?.dialogues?.data.map((d) => d.id)).toEqual([
      partDialogueId(1),
      partDialogueId(2),
    ]);
    expect(lc?.words?.data.map((w) => w.id)).toEqual(
      tree.parts.flatMap((p) => p.words.map((w) => w.id)),
    );
    expect(lc?.words?.origins?.[0]).toBe('content/hsk2/parts/l01.json');
    expect(lc?.words?.origins?.at(-1)).toBe('content/hsk2/parts/l02.json');
    expect(errorsOf(validateContent(content))).toEqual([]);
  });

  it('orders the merged level by lesson order, not by file name', async () => {
    const tree = makePartsTree();
    tree.parts[0].lesson.order = 2;
    tree.parts[1].lesson.order = 1;
    await writePartsTree(newDir(), tree);
    const { content } = loadContent(dir);
    expect(content.byLevel[2]?.lessons?.data.map((l) => l.id)).toEqual([
      partLessonId(2),
      partLessonId(1),
    ]);
  });

  it('is an error when a level has both a parts folder and words.json', async () => {
    await writePartsTree(newDir(), makePartsTree());
    writeFileSync(join(dir, 'hsk2', 'words.json'), '[]');
    const { issues } = loadContent(dir);
    const errors = errorsOf(issues);
    expect(errors).toHaveLength(1);
    expect(errors[0].file).toBe('content/hsk2/words.json');
    expect(errors[0].message).toContain('content/hsk2/parts/');
  });

  it('names the part file in a schema error and in a JSON error', async () => {
    const tree = makePartsTree();
    await writePartsTree(newDir(), tree);
    const broken = { ...tree.parts[0], words: [{ id: 'nope' }] };
    await writeJson(dir, 'hsk2/parts/l01.json', broken);
    writeFileSync(join(dir, 'hsk2', 'parts', 'l02.json'), '{not json');
    const { content, issues } = loadContent(dir);
    const files = errorsOf(issues).map((i) => i.file);
    expect(files).toContain('content/hsk2/parts/l01.json');
    expect(files).toContain('content/hsk2/parts/l02.json');
    expect(
      issues.some(
        (i) =>
          i.file === 'content/hsk2/parts/l01.json' &&
          i.message.startsWith('words.0.'),
      ),
    ).toBe(true);
    expect(content.byLevel[2]?.lessons?.data).toEqual([]);
  });

  it('reports a part whose lesson id does not match its file name', async () => {
    const tree = makePartsTree();
    await writePartsTree(newDir(), tree);
    await writeJson(dir, 'hsk2/parts/l05.json', tree.parts[0]);
    const { issues } = loadContent(dir);
    expect(
      errorsOf(issues).some(
        (i) =>
          i.file === 'content/hsk2/parts/l05.json' &&
          i.message.includes('h2-l05'),
      ),
    ).toBe(true);
  });

  it('reports a file in the parts folder with an unexpected name', async () => {
    await writePartsTree(newDir(), makePartsTree());
    writeFileSync(join(dir, 'hsk2', 'parts', 'notes.json'), '[]');
    const { issues } = loadContent(dir);
    expect(errorsOf(issues).map((i) => i.file)).toEqual([
      'content/hsk2/parts/notes.json',
    ]);
  });
});
