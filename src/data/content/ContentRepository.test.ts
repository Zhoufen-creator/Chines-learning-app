import { describe, expect, it, vi } from 'vitest';
import { FetchContentRepository } from './ContentRepository';

const word = (id: string, level: 1 | 2 | 3) => ({
  id,
  hanzi: '你',
  pinyin: 'nǐ',
  tones: [3],
  hanViet: 'nhĩ',
  meaningVi: ['bạn'],
  pos: 'Pron',
  level,
  example: { zh: '你好。', pinyin: 'Nǐ hǎo.', vi: 'Xin chào.' },
  reviewed: false,
});

const bundle = (level: 1 | 2 | 3) => ({
  level,
  words: [word(`h${level}-0001`, level), word(`h${level}-0002`, level)],
  lessons: [
    {
      id: `h${level}-l01`,
      level,
      order: 1,
      title: 'Bài 1',
      topic: 'Chào hỏi',
      mapStop: 'Cổng làng',
      wordIds: [`h${level}-0001`],
      dialogueId: `h${level}-d01`,
      grammarNotes: [],
    },
  ],
  dialogues: [
    {
      id: `h${level}-d01`,
      episode: 1,
      title: 'Tập 1',
      characters: ['minh'],
      lines: [
        { speaker: 'minh', zh: '你好。', pinyin: 'Nǐ hǎo.', vi: 'Chào.' },
      ],
      properNouns: [],
    },
  ],
  characters: [
    { id: 'minh', hanzi: '明', pinyin: 'Míng', nameVi: 'Minh', roleVi: 'Bạn' },
  ],
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function makeFetch(files: Record<string, unknown>) {
  return vi.fn((url: RequestInfo | URL) => {
    const file = String(url).split('/').pop() ?? '';
    return Promise.resolve(
      file in files
        ? jsonResponse(files[file])
        : new Response('', { status: 404 }),
    );
  });
}

describe('FetchContentRepository', () => {
  it('loads hsk1.json once for repeated and concurrent calls', async () => {
    const fetchFn = makeFetch({ 'hsk1.json': bundle(1) });
    const repo = new FetchContentRepository({ baseUrl: '/', fetchFn });
    const [a, b] = await Promise.all([
      repo.getLesson('h1-l01'),
      repo.getLesson('h1-l01'),
    ]);
    const c = await repo.getLesson('h1-l01');
    expect(a?.id).toBe('h1-l01');
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('prefixes fetch URLs with the base URL', async () => {
    const fetchFn = makeFetch({
      'hsk1.json': bundle(1),
      'search-index.json': [],
    });
    const repo = new FetchContentRepository({ baseUrl: '/app/', fetchFn });
    await repo.getLevel(1);
    await repo.getSearchIndex();
    const urls = fetchFn.mock.calls.map(([u]) => String(u));
    expect(urls).toEqual([
      '/app/content/hsk1.json',
      '/app/content/search-index.json',
    ]);
  });

  it('defaults to the Vite base URL', async () => {
    const fetchFn = makeFetch({ 'hsk1.json': bundle(1) });
    const repo = new FetchContentRepository({ fetchFn });
    await repo.getLevel(1);
    expect(String(fetchFn.mock.calls[0]?.[0])).toBe(
      `${import.meta.env.BASE_URL}content/hsk1.json`,
    );
  });

  it('resolves to null when a level file returns 404', async () => {
    const fetchFn = makeFetch({});
    const repo = new FetchContentRepository({ baseUrl: '/', fetchFn });
    expect(await repo.getLevel(2)).toBeNull();
    expect(await repo.getLesson('h2-l01')).toBeNull();
    expect(await repo.getLessons(2)).toEqual([]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('rejects with the file name when validation fails', async () => {
    const broken = { ...bundle(1), words: [{ id: 'bad' }] };
    const fetchFn = makeFetch({ 'hsk1.json': broken });
    const repo = new FetchContentRepository({ baseUrl: '/', fetchFn });
    await expect(repo.getLevel(1)).rejects.toThrow(/hsk1\.json/);
  });

  it('does not cache failures', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 500 }))
      .mockResolvedValueOnce(jsonResponse(bundle(1)));
    const repo = new FetchContentRepository({ baseUrl: '/', fetchFn });
    await expect(repo.getLevel(1)).rejects.toThrow(/hsk1\.json/);
    expect((await repo.getLevel(1))?.level).toBe(1);
  });

  it('returns words in requested order across levels, dialogues and characters', async () => {
    const fetchFn = makeFetch({
      'hsk1.json': bundle(1),
      'hsk2.json': bundle(2),
    });
    const repo = new FetchContentRepository({ baseUrl: '/', fetchFn });
    const words = await repo.getWords(['h2-0002', 'h1-0001', 'h1-9999']);
    expect(words.map((w) => w.id)).toEqual(['h2-0002', 'h1-0001']);
    expect((await repo.getDialogue('h1-d01'))?.id).toBe('h1-d01');
    expect((await repo.getCharacters())[0]?.id).toBe('minh');
    expect(await repo.getLesson('nonsense')).toBeNull();
  });
});
