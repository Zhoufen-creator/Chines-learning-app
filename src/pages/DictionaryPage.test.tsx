import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ContentProvider } from '../data/content/ContentContext';
import type {
  ContentRepository,
  SearchEntry,
} from '../data/content/ContentRepository';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../data/progress/ProgressContext';
import type { CardRecord } from '../data/progress/ProgressStore';
import type { Level, Word } from '../data/schema';
import { vi as viText } from '../i18n/vi';
import { FakeSpeaker } from '../speech/FakeSpeaker';
import { SpeakerProvider } from '../speech/SpeakerContext';
import { DEFAULT_SETTINGS, useSettingsStore } from '../state/settingsStore';
import DictionaryPage from './DictionaryPage';

const t = viText.pages.dictionary;

beforeEach(() => {
  useSettingsStore.setState({ ...DEFAULT_SETTINGS });
});
afterEach(cleanup);

function makeWord(
  id: string,
  level: Level,
  hanzi: string,
  pinyin: string,
  hanViet: string,
  meaningVi: string[],
  extra: Partial<Word> = {},
): Word {
  return {
    id,
    hanzi,
    pinyin,
    tones: [1],
    hanViet,
    meaningVi,
    pos: 'n',
    level,
    example: {
      zh: `${hanzi}例句`,
      pinyin: 'lì jù',
      vi: `Câu ví dụ của ${hanzi}`,
    },
    reviewed: false,
    ...extra,
  };
}

const TEACHER = makeWord(
  'h1-0001',
  1,
  '老师',
  'lǎoshī',
  'lão sư',
  ['giáo viên', 'thầy cô'],
  { emoji: '🧑‍🏫', mnemonic: 'Người già dạy học' },
);
const APPLE = makeWord('h2-0001', 2, '苹果', 'píngguǒ', 'bình quả', [
  'quả táo',
]);
const FRIEND = makeWord('h3-0001', 3, '朋友', 'péngyou', 'bằng hữu', [
  'bạn bè',
]);
const BASE_WORDS: Word[] = [TEACHER, APPLE, FRIEND];

function toEntry(word: Word): SearchEntry {
  return {
    id: word.id,
    hanzi: word.hanzi,
    pinyin: word.pinyin,
    pinyinPlain: word.pinyin,
    hanViet: word.hanViet,
    meaningVi: word.meaningVi,
    level: word.level,
  };
}

function makeContent(words: Word[], fail = false): ContentRepository {
  return {
    getLevel: async () => null,
    getLessons: async () => [],
    getLesson: async () => null,
    getWords: async (ids) =>
      ids.flatMap((id) => words.filter((w) => w.id === id)),
    getDialogue: async () => null,
    getCharacters: async () => [],
    getSearchIndex: async () => {
      if (fail) throw new Error('network');
      return words.map(toEntry);
    },
  };
}

function card(wordId: string): CardRecord {
  return {
    wordId,
    due: '2026-01-01T00:00:00Z',
    stability: 1,
    difficulty: 1,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 1,
    lapses: 0,
    state: 1,
    lastReview: null,
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

function LocationDisplay() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}

function renderDictionary(options: {
  words?: Word[];
  cards?: CardRecord[];
  fail?: boolean;
  speaker?: FakeSpeaker;
  url?: string;
}) {
  const speaker = options.speaker ?? new FakeSpeaker();
  const store = new MemoryProgressStore({ cards: options.cards ?? [] });
  render(
    <MemoryRouter initialEntries={[options.url ?? '/tu-dien']}>
      <ContentProvider
        repository={makeContent(options.words ?? BASE_WORDS, options.fail)}
      >
        <ProgressProvider store={store}>
          <SpeakerProvider speaker={speaker}>
            <Routes>
              <Route path="/tu-dien" element={<DictionaryPage />} />
            </Routes>
            <LocationDisplay />
          </SpeakerProvider>
        </ProgressProvider>
      </ContentProvider>
    </MemoryRouter>,
  );
  return { speaker, store, user: userEvent.setup() };
}

async function results() {
  return within(await screen.findByRole('list', { name: t.resultsLabel }));
}

describe('FR-10: DictionaryPage', () => {
  it('FR-10: a toneless pinyin query lists the word and the URL holds the query', async () => {
    const { user } = renderDictionary({});
    const box = await screen.findByLabelText(t.searchLabel);
    await user.type(box, 'laoshi');

    const list = await results();
    expect(list.getAllByRole('button')).toHaveLength(1);
    expect(list.getByText('老师')).toBeInTheDocument();
    expect(list.getByText('lão sư')).toBeInTheDocument();
    expect(list.getByText('HSK 1')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('?q=laoshi');
    expect(
      screen.getByRole('heading', { level: 1, name: t.title }),
    ).toBeInTheDocument();
  });

  it('FR-10: the query in the URL is applied on load', async () => {
    renderDictionary({ url: '/tu-dien?q=pingguo' });
    const list = await results();
    expect(list.getAllByRole('button')).toHaveLength(1);
    expect(list.getByText('苹果')).toBeInTheDocument();
    expect(await screen.findByLabelText(t.searchLabel)).toHaveValue('pingguo');
  });

  it('FR-10: a wrong tone mark from a Telex keyboard falls back to unmarked results with a note', async () => {
    const { user } = renderDictionary({});
    await user.type(await screen.findByLabelText(t.searchLabel), 'láoshi');

    const list = await results();
    expect(list.getByText('老师')).toBeInTheDocument();
    expect(screen.getByText(t.foldedNote)).toBeInTheDocument();
  });

  it('FR-10: an exact toned query shows no fallback note', async () => {
    const { user } = renderDictionary({});
    await user.type(await screen.findByLabelText(t.searchLabel), 'lǎoshī');
    expect((await results()).getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByText(t.foldedNote)).not.toBeInTheDocument();
  });

  it('FR-10: a query with no match says so', async () => {
    const { user } = renderDictionary({});
    await user.type(await screen.findByLabelText(t.searchLabel), 'zzzz');
    expect(await screen.findByText(t.noResults)).toBeInTheDocument();
  });

  it('FR-10: level and learned filters narrow the list', async () => {
    const { user } = renderDictionary({ cards: [card('h2-0001')] });
    let list = await results();
    expect(list.getAllByRole('button')).toHaveLength(3);

    const level2 = screen.getByRole('button', { name: 'HSK 2' });
    expect(level2).toHaveAttribute('aria-pressed', 'false');
    await user.click(level2);
    expect(level2).toHaveAttribute('aria-pressed', 'true');
    list = await results();
    expect(list.getAllByRole('button')).toHaveLength(1);
    expect(list.getByText('苹果')).toBeInTheDocument();

    await user.click(level2);
    await user.click(screen.getByRole('button', { name: t.learnedYes }));
    list = await results();
    expect(list.getAllByRole('button')).toHaveLength(1);
    expect(list.getByText('苹果')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t.learnedNo }));
    list = await results();
    expect(list.getAllByRole('button')).toHaveLength(2);
    expect(list.queryByText('苹果')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'HSK 2' }));
    expect(await screen.findByText(t.noResults)).toBeInTheDocument();
  });

  it('FR-5: selecting a result shows its detail and Nghe speaks the hanzi', async () => {
    const speaker = new FakeSpeaker();
    const { user } = renderDictionary({ speaker, cards: [card('h1-0001')] });
    const list = await results();
    await user.click(list.getByText('老师'));

    const detail = await screen.findByRole('article', { name: '老师' });
    const view = within(detail);
    expect(view.getByText('giáo viên')).toBeInTheDocument();
    expect(view.getByText('thầy cô')).toBeInTheDocument();
    expect(view.getByText('老师例句')).toBeInTheDocument();
    expect(view.getByText('Câu ví dụ của 老师')).toBeInTheDocument();
    expect(view.getByText('Người già dạy học')).toBeInTheDocument();
    expect(view.getByTestId('dictionary-status')).toHaveTextContent(
      t.statusLearned,
    );
    expect(screen.getByTestId('location')).toHaveTextContent('w=h1-0001');

    await user.click(view.getByRole('button', { name: t.listen }));
    await user.click(view.getByRole('button', { name: t.listenSlow }));
    expect(speaker.spoken).toEqual([
      { text: '老师', rate: 'normal' },
      { text: '老师', rate: 'slow' },
    ]);
  });

  it('FR-17: a word can be reported from its detail and the report is saved', async () => {
    const { user, store } = renderDictionary({});
    const list = await results();
    await user.click(list.getByText('老师'));

    const detail = await screen.findByRole('article', { name: '老师' });
    await user.click(
      within(detail).getByRole('button', { name: viText.wordReport.open }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText(viText.wordReport.noteLabel),
      'Sai pinyin',
    );
    await user.click(
      within(dialog).getByRole('button', { name: viText.wordReport.submit }),
    );

    expect(
      await within(detail).findByText(viText.wordReport.saved),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const reports = await store.getWordReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ wordId: 'h1-0001', note: 'Sai pinyin' });
  });

  it('FR-10: Quay lại closes the detail and focuses the result', async () => {
    const { user } = renderDictionary({});
    const list = await results();
    await user.click(list.getByText('苹果'));
    const detail = await screen.findByRole('article', { name: '苹果' });
    expect(within(detail).getByTestId('dictionary-status')).toHaveTextContent(
      t.statusNotLearned,
    );

    await user.click(within(detail).getByRole('button', { name: t.back }));
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).not.toHaveTextContent('w=');
    const resultButton = (await results()).getByText('苹果').closest('button');
    expect(resultButton).toHaveFocus();
  });

  it('FR-10: more than 50 results show Xem thêm, which reveals more', async () => {
    const many = Array.from({ length: 120 }, (_, i) =>
      makeWord(
        `h1-${String(i + 10).padStart(4, '0')}`,
        1,
        `字${i}`,
        'yī',
        'nhất',
        ['số một'],
      ),
    );
    const { user } = renderDictionary({ words: many });
    let list = await results();
    expect(list.getAllByRole('button')).toHaveLength(50);

    await user.click(screen.getByRole('button', { name: t.showMore }));
    list = await results();
    expect(list.getAllByRole('button')).toHaveLength(100);

    await user.click(screen.getByRole('button', { name: t.showMore }));
    list = await results();
    expect(list.getAllByRole('button')).toHaveLength(120);
    expect(
      screen.queryByRole('button', { name: t.showMore }),
    ).not.toBeInTheDocument();
  });

  it('FR-10: a load failure shows a message under the heading', async () => {
    renderDictionary({ fail: true });
    expect(await screen.findByRole('alert')).toHaveTextContent(t.loadError);
    expect(
      screen.getByRole('heading', { level: 1, name: t.title }),
    ).toBeInTheDocument();
  });

  it('FR-10: an unknown word id in the URL shows a not-found message', async () => {
    renderDictionary({ url: '/tu-dien?w=h1-9999' });
    expect(await screen.findByText(t.detailNotFound)).toBeInTheDocument();
  });
});
