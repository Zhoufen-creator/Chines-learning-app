import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import WordDetail, {
  DetailBackButton,
} from '../components/dictionary/WordDetail';
import { Pinyin } from '../components/Pinyin';
import { useContent } from '../data/content/ContentContext';
import type { SearchEntry } from '../data/content/ContentRepository';
import { useProgress } from '../data/progress/ProgressContext';
import type { Level, Word } from '../data/schema';
import { vi } from '../i18n/vi';
import {
  buildSearchIndex,
  foldText,
  search,
  type LearnedFilter,
} from '../lib/search';

const LEVELS: readonly Level[] = [1, 2, 3];
const PAGE_SIZE = 50;

interface DictionaryData {
  entries: SearchEntry[];
  cardWordIds: ReadonlySet<string>;
}

type DataState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: DictionaryData };

type DetailState =
  | { id: string; status: 'loading' }
  | { id: string; status: 'error' }
  | { id: string; status: 'ready'; word: Word | null };

/** Navigation state set when a result is opened from the list, so Quay lại can go back one step. */
interface FromListState {
  fromList: true;
}

const CHIP_CLASS =
  'min-h-11 rounded-full border-2 border-primary px-4 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:bg-primary aria-pressed:text-on-primary';

/** Whether the query carries combining marks, such as a tone mark added by a Telex keyboard. */
function hasMarks(query: string): boolean {
  return /\p{M}/u.test(query.normalize('NFD'));
}

export default function DictionaryPage() {
  const content = useContent();
  const progress = useProgress();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const t = vi.pages.dictionary;

  const query = searchParams.get('q') ?? '';
  const selectedId = searchParams.get('w');

  const [state, setState] = useState<DataState>({ status: 'loading' });
  const [levels, setLevels] = useState<ReadonlySet<Level>>(new Set());
  const [learned, setLearned] = useState<LearnedFilter>('all');
  const [shown, setShown] = useState<{ key: string; count: number } | null>(
    null,
  );
  const [detail, setDetail] = useState<DetailState | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const focusAfterBack = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [entries, cards] = await Promise.all([
          content.getSearchIndex(),
          progress.getAllCards().catch(() => []),
        ]);
        if (cancelled) return;
        setState({
          status: 'ready',
          data: {
            entries,
            cardWordIds: new Set(cards.map((card) => card.wordId)),
          },
        });
      } catch {
        if (!cancelled) setState({ status: 'error' });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [content, progress]);

  // The folded forms are built once per load, not on every keystroke.
  const index = useMemo(
    () =>
      state.status === 'ready' ? buildSearchIndex(state.data.entries) : [],
    [state],
  );

  const cardWordIds = state.status === 'ready' ? state.data.cardWordIds : null;

  const { results, folded } = useMemo(() => {
    if (cardWordIds === null) {
      return { results: [] as SearchEntry[], folded: false };
    }
    const filters = { levels, learned, cardWordIds };
    const exact = search(index, query, filters);
    // A Telex keyboard often adds a wrong tone mark ("laoshi" becomes "láoshi"): retry unmarked.
    if (exact.length === 0 && hasMarks(query)) {
      const fallback = search(index, foldText(query), filters);
      if (fallback.length > 0) return { results: fallback, folded: true };
    }
    return { results: exact, folded: false };
  }, [index, query, levels, learned, cardWordIds]);

  const filterKey = `${query}|${[...levels].sort().join(',')}|${learned}`;
  const count =
    shown !== null && shown.key === filterKey ? shown.count : PAGE_SIZE;
  const visibleResults = results.slice(0, count);

  useEffect(() => {
    if (selectedId === null) return;
    let cancelled = false;
    content.getWords([selectedId]).then(
      (words) => {
        if (!cancelled) {
          setDetail({
            id: selectedId,
            status: 'ready',
            word: words[0] ?? null,
          });
        }
      },
      () => {
        if (!cancelled) setDetail({ id: selectedId, status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [content, selectedId]);

  // After Quay lại on a narrow screen, put focus back on the result that was open.
  useEffect(() => {
    const id = focusAfterBack.current;
    if (selectedId !== null || id === null) return;
    focusAfterBack.current = null;
    const buttons =
      listRef.current?.querySelectorAll<HTMLElement>('[data-word-id]');
    for (const button of buttons ?? []) {
      if (button.dataset.wordId === id) {
        button.focus();
        break;
      }
    }
  }, [selectedId, results]);

  function setQuery(next: string) {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === '') params.delete('q');
        else params.set('q', next);
        return params;
      },
      { replace: true },
    );
  }

  function openWord(id: string) {
    const params = new URLSearchParams(searchParams);
    params.set('w', id);
    const fromList: FromListState = { fromList: true };
    setSearchParams(params, { state: fromList });
  }

  function closeWord() {
    if (selectedId !== null) focusAfterBack.current = selectedId;
    const fromList =
      (location.state as Partial<FromListState> | null)?.fromList === true;
    if (fromList) {
      void navigate(-1);
      return;
    }
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.delete('w');
        return params;
      },
      { replace: true },
    );
  }

  function toggleLevel(level: Level) {
    const next = new Set(levels);
    if (next.has(level)) next.delete(level);
    else next.add(level);
    setLevels(next);
  }

  const selectedLearned =
    selectedId !== null && (cardWordIds?.has(selectedId) ?? false);

  function renderDetail() {
    if (selectedId === null) {
      return (
        <p className="hidden text-ink-muted lg:block">{t.detailPlaceholder}</p>
      );
    }
    if (
      detail === null ||
      detail.id !== selectedId ||
      detail.status === 'loading'
    ) {
      return (
        <div>
          <DetailBackButton onBack={closeWord} />
          <p aria-live="polite" className="text-ink-muted">
            {t.detailLoading}
          </p>
        </div>
      );
    }
    if (detail.status === 'error' || detail.word === null) {
      return (
        <div>
          <DetailBackButton onBack={closeWord} />
          <p role="alert" className="text-danger-ink">
            {detail.status === 'error' ? t.detailError : t.detailNotFound}
          </p>
        </div>
      );
    }
    const word = detail.word;
    return (
      <WordDetail
        key={word.id}
        word={word}
        learned={selectedLearned}
        onBack={closeWord}
        onReport={async (note) => {
          await progress.addWordReport(word.id, note);
        }}
      />
    );
  }

  return (
    <section>
      <h1 className="text-2xl font-bold">{t.title}</h1>
      {state.status === 'loading' ? (
        <p aria-live="polite" className="mt-4 text-ink-muted">
          {t.loading}
        </p>
      ) : state.status === 'error' ? (
        <p role="alert" className="mt-4 text-danger-ink">
          {t.loadError}
        </p>
      ) : (
        <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className={selectedId !== null ? 'max-lg:hidden' : undefined}>
            <label htmlFor="dictionary-search" className="block font-medium">
              {t.searchLabel}
            </label>
            <input
              id="dictionary-search"
              type="search"
              value={query}
              placeholder={t.searchPlaceholder}
              autoComplete="off"
              onChange={(event) => setQuery(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border-2 border-line-strong bg-surface text-ink px-3 py-2"
            />

            <div
              role="group"
              aria-label={t.levelFilterLabel}
              className="mt-3 flex flex-wrap gap-2"
            >
              {LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={levels.has(level)}
                  onClick={() => toggleLevel(level)}
                  className={CHIP_CLASS}
                >
                  {t.levelChip.replace('{level}', String(level))}
                </button>
              ))}
            </div>
            <div
              role="group"
              aria-label={t.learnedFilterLabel}
              className="mt-2 flex flex-wrap gap-2"
            >
              {(
                [
                  ['all', t.learnedAll],
                  ['learned', t.learnedYes],
                  ['unlearned', t.learnedNo],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={learned === value}
                  onClick={() => setLearned(value)}
                  className={CHIP_CLASS}
                >
                  {label}
                </button>
              ))}
            </div>

            <p
              aria-live="polite"
              data-testid="dictionary-count"
              className="mt-3 text-sm text-ink-muted"
            >
              {results.length === 0
                ? t.noResults
                : t.resultCount.replace('{count}', String(results.length))}
            </p>
            {folded ? (
              <p data-testid="dictionary-folded-note" className="text-sm">
                {t.foldedNote}
              </p>
            ) : null}

            <ul
              ref={listRef}
              aria-label={t.resultsLabel}
              className="mt-2 flex flex-col gap-2"
            >
              {visibleResults.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    data-word-id={entry.id}
                    aria-current={entry.id === selectedId ? 'true' : undefined}
                    onClick={() => openWord(entry.id)}
                    className="flex min-h-11 w-full flex-col items-start rounded-lg border border-line-strong bg-surface px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 aria-[current=true]:border-primary aria-[current=true]:bg-surface-muted"
                  >
                    <span className="flex w-full items-baseline gap-3">
                      <span lang="zh-Hans" className="text-2xl font-semibold">
                        {entry.hanzi}
                      </span>
                      <Pinyin text={entry.pinyin} />
                      <span className="ml-auto text-sm text-ink-muted">
                        {t.resultLevel.replace('{level}', String(entry.level))}
                      </span>
                    </span>
                    {entry.hanViet ? (
                      <span className="text-sm text-ink-muted">
                        {entry.hanViet}
                      </span>
                    ) : null}
                    <span className="text-sm text-ink-muted">
                      {entry.meaningVi.slice(0, 2).join('; ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {results.length > count ? (
              <button
                type="button"
                onClick={() =>
                  setShown({ key: filterKey, count: count + PAGE_SIZE })
                }
                className="mt-3 min-h-11 rounded-lg border-2 border-primary px-4 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {t.showMore}
              </button>
            ) : null}
          </div>

          <div className={selectedId === null ? 'max-lg:hidden' : undefined}>
            {renderDetail()}
          </div>
        </div>
      )}
    </section>
  );
}
