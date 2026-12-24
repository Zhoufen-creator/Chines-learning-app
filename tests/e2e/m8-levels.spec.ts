import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';
import {
  loadAllWords,
  loadLessonDialogueLines,
  type ContentLevel,
  type ContentWord,
} from './support/solvers';
import { installSpeechWithVoice } from './support/speechMock';

const journeyText = vi.pages.journey;
const lessonText = vi.pages.lesson;
const flashcardText = vi.games.flashcard;
const dictionaryText = vi.pages.dictionary;
const progressText = vi.pages.progress;
const reader = vi.dialogue;

interface LevelCase {
  level: ContentLevel;
  city: string;
  stops: number;
  firstLesson: string;
  lastLesson: string;
}

const LEVEL_CASES: readonly LevelCase[] = [
  {
    level: 2,
    city: 'Thượng Hải',
    stops: 36,
    firstLesson: 'h2-l01',
    lastLesson: 'h2-l36',
  },
  {
    level: 3,
    city: 'Thành Đô',
    stops: 48,
    firstLesson: 'h3-l01',
    lastLesson: 'h3-l48',
  },
];

const WORD_TOTALS = { 1: 500, 2: 772, 3: 973 } as const;

/** Flips and grades every card Nhớ until the stage summary appears. */
async function studyStage(page: Page): Promise<void> {
  const summary = page.getByRole('region', { name: lessonText.summary.title });
  const flip = page.getByRole('button', { name: flashcardText.flip });
  const good = page.getByRole('button', {
    name: flashcardText.grades.good,
    exact: true,
  });
  const status = page.getByText(`${lessonText.cardsLeft}:`);
  await expect(status).toBeVisible();
  const stageSize = Number(((await status.textContent()) ?? '').split(':')[1]);
  expect(Number.isInteger(stageSize)).toBe(true);
  expect(stageSize).toBeGreaterThanOrEqual(1);

  for (let left = stageSize; left >= 1; left--) {
    await expect(flip).toBeVisible();
    await page.keyboard.press('Space');
    await expect(good).toBeVisible();
    await page.keyboard.press('3');
    if (left === 1) break;
    await expect(
      page.getByText(`${lessonText.cardsLeft}: ${left - 1}`, { exact: true }),
    ).toBeVisible();
  }
  await expect(summary).toBeVisible();
  await expect(summary).toContainText(`${stageSize}/${stageSize}`);
}

for (const { level, city, stops, firstLesson, lastLesson } of LEVEL_CASES) {
  test.describe(`M8 HSK ${level} journey`, () => {
    test(`FR-1: /hanh-trinh/${level} shows ${city} with ${stops} stops`, async ({
      page,
    }) => {
      await page.goto(`/hanh-trinh/${level}`);
      await expect(
        page.getByRole('heading', {
          level: 2,
          name: `${journeyText.legTitle} ${city}`,
        }),
      ).toBeVisible();
      const map = page.getByRole('list', { name: journeyText.mapLabel });
      await expect(map.getByRole('listitem')).toHaveCount(stops);
      await expect(map.getByRole('link').first()).toHaveAttribute(
        'href',
        `/bai/${firstLesson}`,
      );
      await expect(map.getByRole('link').last()).toHaveAttribute(
        'href',
        `/bai/${lastLesson}`,
      );
    });

    test(`FR-2: finish the first New Words stage of ${firstLesson} and keep it after reload`, async ({
      page,
    }) => {
      await page.goto(`/hanh-trinh/${level}`);
      await page
        .getByRole('list', { name: journeyText.mapLabel })
        .getByRole('link')
        .first()
        .click();
      await expect(page).toHaveURL(new RegExp(`/bai/${firstLesson}$`));

      const stageText = await page
        .getByText(new RegExp(`^${lessonText.stage} 1/\\d+$`))
        .textContent();
      const total = Number(stageText?.split('/')[1]);
      expect(total).toBeGreaterThanOrEqual(2);

      await studyStage(page);

      await page.reload();
      await expect(page).toHaveURL(new RegExp(`/bai/${firstLesson}$`));
      await expect(
        page.getByText(`${lessonText.stage} 2/${total}`, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(`${lessonText.stage} 1/${total}`, { exact: true }),
      ).toHaveCount(0);
    });

    test(`FR-6: in the dialogue of ${lastLesson} a tapped word shows its card`, async ({
      page,
      request,
    }) => {
      await installSpeechWithVoice(page);
      const lines = await loadLessonDialogueLines(request, lastLesson);
      const lastLine = lines[lines.length - 1];
      if (lastLine === undefined) throw new Error('The dialogue has no lines');
      const levels: ContentLevel[] = level === 2 ? [1, 2] : [1, 2, 3];
      const words: ContentWord[] = [];
      for (const known of levels) {
        words.push(...(await loadAllWords(request, known)));
      }

      await page.goto(`/bai/${lastLesson}/hoi-thoai`);
      const items = page
        .getByRole('list', { name: reader.linesLabel })
        .getByRole('listitem');
      await expect(items).toHaveCount(lines.length);
      const last = items.last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toContainText(lastLine.zh.replace(/\s/g, ''));
      await expect(last).toContainText(lastLine.vi);

      const wordButton = last.locator('button[aria-haspopup="dialog"]').first();
      await expect(wordButton).toBeVisible();
      const hanzi = ((await wordButton.textContent()) ?? '').trim();
      const candidates = words.filter((w) => w.hanzi === hanzi);
      if (candidates.length === 0) {
        throw new Error(`${hanzi} is not in the content`);
      }
      await wordButton.click();
      const popover = page.getByRole('dialog', { name: hanzi });
      await expect(popover).toBeVisible();
      const pinyinLine = ((await popover.textContent()) ?? '').replace(
        /\s+/g,
        ' ',
      );
      const matched = candidates.find(
        (w) =>
          pinyinLine.includes(`${reader.popover.pinyinLabel}: ${w.pinyin}`) &&
          pinyinLine.includes(
            `${reader.popover.meaningLabel}: ${w.meaningVi.join('; ')}`,
          ),
      );
      expect(
        matched,
        `The card of ${hanzi} shows pinyin and meaning: ${pinyinLine}`,
      ).toBeDefined();
    });
  });
}

test.describe('M8 dictionary and progress with three levels', () => {
  test('FR-10: filter by HSK 2 and HSK 3 and find a word of each by toneless pinyin', async ({
    page,
    request,
  }) => {
    await page.goto('/tu-dien');
    const count = page.getByTestId('dictionary-count');
    const chip = (level: number) =>
      page.getByRole('button', {
        name: dictionaryText.levelChip.replace('{level}', String(level)),
        exact: true,
      });
    const countText = (n: number) =>
      dictionaryText.resultCount.replace('{count}', String(n));

    await chip(2).click();
    await expect(chip(2)).toHaveAttribute('aria-pressed', 'true');
    await expect(count).toHaveText(countText(WORD_TOTALS[2]));
    await chip(2).click();

    await chip(3).click();
    await expect(chip(3)).toHaveAttribute('aria-pressed', 'true');
    await expect(count).toHaveText(countText(WORD_TOTALS[3]));
    await chip(3).click();
    await expect(chip(3)).toHaveAttribute('aria-pressed', 'false');

    // One word of each new level, found by pinyin without tone marks.
    const search = page.getByLabel(dictionaryText.searchLabel);
    const results = page.getByRole('list', {
      name: dictionaryText.resultsLabel,
    });
    for (const level of [2, 3] as const) {
      const words = await loadAllWords(request, level);
      const word = words.find((w) =>
        /^[a-z]+(?: [a-z]+)+$/.test(fold(w.pinyin)),
      );
      if (word === undefined) throw new Error(`No word to search at ${level}`);
      await search.fill(fold(word.pinyin).replace(/ /g, ''));
      const found = results
        .getByRole('button')
        .filter({ hasText: word.hanzi })
        .filter({
          hasText: dictionaryText.resultLevel.replace('{level}', String(level)),
        })
        .first();
      await expect(found).toBeVisible();
      await expect(found).toContainText(word.pinyin);
    }
  });

  test('FR-11: the Progress page shows the word totals 500, 772 and 973', async ({
    page,
  }) => {
    await page.goto('/tien-do');
    await expect(
      page.getByRole('heading', { level: 1, name: progressText.title }),
    ).toBeVisible();
    for (const level of [1, 2, 3] as const) {
      await expect(page.getByTestId(`mastered-level-${level}`)).toContainText(
        `${progressText.masteredOf} ${WORD_TOTALS[level]} ${progressText.masteredWords}`,
      );
    }
  });
});

/** Pinyin without tone marks, lower case. */
function fold(pinyin: string): string {
  return pinyin.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
