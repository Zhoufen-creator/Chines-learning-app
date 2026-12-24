import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runAssembleLevel } from '../assemble-level';
import { assembleLevel } from './assemble';
import { makePartsTree, writePartsTree } from './fixtures';
import { loadContent } from './load';

/** Every file under `dir` with its text, to prove nothing changed. */
function snapshot(dir: string, base = dir): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) Object.assign(out, snapshot(path, base));
    else out[path.slice(base.length)] = readFileSync(path, 'utf8');
  }
  return out;
}

describe('assembleLevel', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  async function setup(): Promise<ReturnType<typeof makePartsTree>> {
    const tree = makePartsTree();
    dir = mkdtempSync(join(tmpdir(), 'assemble-'));
    await writePartsTree(dir, tree);
    return tree;
  }

  it('writes the three files in lesson order and removes the parts folder', async () => {
    const tree = await setup();
    const before = loadContent(dir).content.byLevel[2];

    const result = await assembleLevel(dir, 2);
    expect(result).toEqual({
      ok: true,
      files: [
        'content/hsk2/words.json',
        'content/hsk2/lessons.json',
        'content/hsk2/dialogues.json',
      ],
    });
    expect(existsSync(join(dir, 'hsk2', 'parts'))).toBe(false);

    const loaded = loadContent(dir);
    expect(loaded.issues).toEqual([]);
    const after = loaded.content.byLevel[2];
    expect(after?.words?.data).toEqual(before?.words?.data);
    expect(after?.lessons?.data).toEqual(before?.lessons?.data);
    expect(after?.dialogues?.data).toEqual(before?.dialogues?.data);
    expect(after?.lessons?.data.map((l) => l.id)).toEqual(
      tree.parts.map((p) => p.lesson.id),
    );
    expect(after?.words?.data.map((w) => w.id)).toEqual(
      tree.parts.flatMap((p) => p.words.map((w) => w.id)),
    );
    // Prettier format: two-space indent, trailing newline.
    const text = readFileSync(join(dir, 'hsk2', 'lessons.json'), 'utf8');
    expect(text).toMatch(/^\[\n {2}\{/);
    expect(text.endsWith('}\n]\n')).toBe(true);
  });

  it('refuses and changes nothing when a part is missing', async () => {
    await setup();
    rmSync(join(dir, 'hsk2', 'parts', 'l02.json'));
    const before = snapshot(dir);
    const result = await assembleLevel(dir, 2);
    expect(result.ok).toBe(false);
    expect(snapshot(dir)).toEqual(before);

    const run = await runAssembleLevel(['2'], dir);
    expect(run.exitCode).toBe(1);
    expect(run.lines.join('\n')).toContain('h2-l02');
    expect(snapshot(dir)).toEqual(before);
  });

  it('refuses and changes nothing when a part is invalid', async () => {
    await setup();
    writeFileSync(join(dir, 'hsk2', 'parts', 'l01.json'), '{ "lesson": 1 }\n');
    const before = snapshot(dir);
    const run = await runAssembleLevel(['2'], dir);
    expect(run.exitCode).toBe(1);
    expect(snapshot(dir)).toEqual(before);
    expect(existsSync(join(dir, 'hsk2', 'words.json'))).toBe(false);
  });

  it('refuses a part that breaks a lesson rule', async () => {
    const tree = await setup();
    tree.parts[1].lesson.grammarNotes = [];
    await writePartsTree(dir, tree);
    const before = snapshot(dir);
    const result = await assembleLevel(dir, 2);
    expect(result.ok).toBe(false);
    expect(snapshot(dir)).toEqual(before);
  });

  it('refuses when a flat file already exists', async () => {
    await setup();
    writeFileSync(join(dir, 'hsk2', 'words.json'), '[]\n');
    const before = snapshot(dir);
    const result = await assembleLevel(dir, 2);
    expect(result.ok).toBe(false);
    expect(snapshot(dir)).toEqual(before);
  });

  it('rejects a bad level argument or a level without parts', async () => {
    await setup();
    expect((await runAssembleLevel([], dir)).exitCode).toBe(1);
    expect((await runAssembleLevel(['4'], dir)).exitCode).toBe(1);
    expect((await runAssembleLevel(['x'], dir)).exitCode).toBe(1);
    expect((await runAssembleLevel(['3'], dir)).exitCode).toBe(1);
    expect((await runAssembleLevel(['2'], join(dir, 'none'))).exitCode).toBe(1);
  });

  it('reports success through the script wrapper', async () => {
    await setup();
    const run = await runAssembleLevel(['2'], dir);
    expect(run.exitCode).toBe(0);
    expect(run.lines.at(-1)).toContain('assembled');
  });
});
