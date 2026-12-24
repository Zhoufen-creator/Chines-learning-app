import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';
import {
  flashcardText,
  listenPickAnswerKey,
  listenPickText,
  loadAllWords,
  loadLessonWordsByHanzi,
  toneAnswerKey,
  toneText,
  waitForNewUtterance,
} from './support/solvers';
import { installSpeechWithVoice } from './support/speechMock';

const LESSON_ID = 'h1-l01';
const LESSON_TITLE = 'Xin chào, Bắc Kinh!';
const LISTENING_PATH = `/bai/${LESSON_ID}/nghe`;
const SETTINGS_PATH = '/cai-dat';
/** Every WCAG 2.1 A and AA rule of axe; none is switched off. */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
/** More Tab presses than any page needs to reach an element. */
const MAX_TABS = 80;
const TONE_MARK = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/;

const lessonText = vi.pages.lesson;
const feedbackText = vi.gameCommon.feedback;
const dictionaryText = vi.pages.dictionary;

interface Route {
  name: string;
  path: string;
}

/** Every route of the app, the Dictionary with 学生 open. */
async function routes(page: Page): Promise<Route[]> {
  const words = await loadAllWords(page.request);
  const word = words.find((w) => w.hanzi === '学生');
  if (word === undefined) throw new Error('学生 is not in HSK 1');
  return [
    { name: 'Today', path: '/' },
    { name: 'Journey HSK 1', path: '/hanh-trinh/1' },
    { name: 'Journey HSK 2', path: '/hanh-trinh/2' },
    { name: 'Journey HSK 3', path: '/hanh-trinh/3' },
    { name: 'Lesson new words', path: `/bai/${LESSON_ID}/tu-moi` },
    { name: 'Lesson listening', path: LISTENING_PATH },
    { name: 'Lesson dialogue', path: `/bai/${LESSON_ID}/hoi-thoai` },
    { name: 'Lesson quiz', path: `/bai/${LESSON_ID}/kiem-tra` },
    { name: 'Review', path: '/on-tap' },
    {
      name: 'Dictionary with a word',
      path: `/tu-dien?q=xuesheng&w=${word.id}`,
    },
    { name: 'Progress', path: '/tien-do' },
    { name: 'Settings', path: SETTINGS_PATH },
    { name: 'Login', path: '/dang-nhap' },
  ];
}

/** Waits until the page has its heading and no loading message is left. */
async function waitForPage(page: Page): Promise<void> {
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page.getByText(/^Đang tải/)).toHaveCount(0);
}

function htmlIsDark(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    document.documentElement.classList.contains('dark'),
  );
}

for (const theme of ['light', 'dark'] as const) {
  test(`NFR-3: axe finds no WCAG 2.1 A or AA violation on any route (${theme} theme)`, async ({
    page,
  }) => {
    test.slow();
    await installSpeechWithVoice(page);
    // The theme setting defaults to "Theo máy", so the system preference picks it.
    await page.emulateMedia({ colorScheme: theme });
    for (const route of await routes(page)) {
      await page.goto(route.path);
      await waitForPage(page);
      expect(await htmlIsDark(page), route.path).toBe(theme === 'dark');
      const results = await new AxeBuilder({ page })
        .withTags(WCAG_TAGS)
        .analyze();
      const found = results.violations.map((violation) => ({
        rule: violation.id,
        help: violation.help,
        nodes: violation.nodes.map(
          (node) => `${node.target.join(' ')}: ${node.failureSummary ?? ''}`,
        ),
      }));
      expect.soft(found, `${route.name} (${route.path})`).toEqual([]);
    }
  });
}

/** Whether the element is the focused one. */
function isFocused(target: Locator): Promise<boolean> {
  return target.evaluate((element) => element === document.activeElement);
}

/** The focused element matches :focus-visible and draws an outline. */
async function expectFocusOutline(target: Locator): Promise<void> {
  await expect(target).toBeFocused();
  const focus = await target.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      focusVisible: element.matches(':focus-visible'),
      style: style.outlineStyle,
      width: parseFloat(style.outlineWidth),
      color: style.outlineColor,
    };
  });
  expect(focus.focusVisible).toBe(true);
  expect(focus.style).not.toBe('none');
  expect(focus.width).toBeGreaterThan(0);
  expect(focus.color).not.toBe('rgba(0, 0, 0, 0)');
}

/** Presses Tab (or Shift+Tab) until `target` has the focus, then checks its outline. */
async function tabTo(
  page: Page,
  target: Locator,
  key: 'Tab' | 'Shift+Tab' = 'Tab',
): Promise<void> {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < MAX_TABS; presses++) {
    await page.keyboard.press(key);
    if (await isFocused(target)) {
      await expectFocusOutline(target);
      return;
    }
  }
  throw new Error(`${key} never reached ${target.toString()}`);
}

test('NFR-3: navigation, a flashcard, a listening question, the word card and the sync panel work with the keyboard only', async ({
  page,
  request,
}) => {
  test.slow();
  await installSpeechWithVoice(page);
  const words = await loadLessonWordsByHanzi(request, LESSON_ID);
  await page.goto('/');
  await waitForPage(page);

  // --- From the top of the page into the navigation, then to the journey.
  const nav = page.getByRole('navigation', { name: vi.nav.ariaLabel });
  await tabTo(page, nav.getByRole('link', { name: vi.nav.today, exact: true }));
  const journeyLink = nav.getByRole('link', {
    name: vi.nav.journey,
    exact: true,
  });
  await tabTo(page, journeyLink);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/hanh-trinh\/1$/);

  // --- A lesson.
  const lesson = page.getByRole('link', { name: new RegExp(LESSON_TITLE) });
  await tabTo(page, lesson);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/bai/${LESSON_ID}$`));
  await expect(
    page.getByRole('heading', { level: 1, name: LESSON_TITLE }),
  ).toBeVisible();

  // --- A flashcard: flip it and grade it Nhớ.
  const cardsLeft = page.getByText(`${lessonText.cardsLeft}:`);
  const before = (await cardsLeft.textContent()) ?? '';
  const flip = page.getByRole('button', { name: flashcardText.flip });
  await tabTo(page, flip);
  await page.keyboard.press('Enter');
  const good = page.getByRole('button', {
    name: flashcardText.grades.good,
    exact: true,
  });
  await expect(good).toBeVisible();
  await expect(flip).toHaveCount(0);
  await tabTo(page, good);
  await page.keyboard.press('Enter');
  await expect(cardsLeft).not.toHaveText(before);

  // --- A listening question, answered and continued.
  const listeningTab = page
    .getByRole('list', { name: lessonText.partsLabel })
    .getByRole('link', { name: new RegExp(lessonText.parts.nghe) });
  await tabTo(page, listeningTab, 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${LISTENING_PATH}$`));
  const listenPick = page.getByRole('region', { name: listenPickText.title });
  const tone = page.getByRole('region', { name: toneText.title });
  await expect(listenPick.or(tone)).toBeVisible();
  const heard = await waitForNewUtterance(page, 0);
  const isListenPick = await listenPick.isVisible();
  const key = isListenPick
    ? await listenPickAnswerKey(page, heard.text)
    : await toneAnswerKey(page, heard.text, words);
  const choices = isListenPick
    ? listenPick.getByRole('group', { name: listenPickText.choicesLabel })
    : tone.getByRole('group', { name: toneText.choicesLabel });
  await tabTo(page, choices.locator(`button[aria-keyshortcuts="${key}"]`));
  await page.keyboard.press('Enter');
  const next = page.getByRole('button', { name: feedbackText.continue });
  await expect(
    page.getByText(feedbackText.correct, { exact: true }),
  ).toBeVisible();
  await expectFocusOutline(next);
  await page.keyboard.press('Enter');
  await expect(next).toHaveCount(0);

  // --- The dialogue word card: open it, close it with Escape, focus returns.
  const dialogueTab = page
    .getByRole('list', { name: lessonText.partsLabel })
    .getByRole('link', { name: new RegExp(lessonText.parts['hoi-thoai']) });
  await tabTo(page, dialogueTab, 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/bai/${LESSON_ID}/hoi-thoai$`));
  const wordButton = page
    .getByRole('list', { name: vi.dialogue.linesLabel })
    .locator('button[aria-haspopup="dialog"]')
    .first();
  await tabTo(page, wordButton);
  const hanzi = ((await wordButton.textContent()) ?? '').trim();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog', { name: hanzi });
  await expect(card).toBeVisible();
  await expectFocusOutline(
    card.getByRole('button', { name: vi.dialogue.popover.close }),
  );
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expectFocusOutline(wordButton);

  // --- The sync status panel: open it, close it with Escape.
  const syncButton = page.getByRole('button', {
    name: new RegExp(`^${vi.sync.buttonLabel}:`),
  });
  await tabTo(page, syncButton, 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(syncButton).toHaveAttribute('aria-expanded', 'true');
  const panel = page.getByRole('group', { name: vi.sync.buttonLabel });
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(syncButton).toHaveAttribute('aria-expanded', 'false');
  await expectFocusOutline(syncButton);
});

test('NFR-3: Enter on a navigation link leaves the lesson while a flashcard or the answer feedback waits', async ({
  page,
}) => {
  await installSpeechWithVoice(page);
  const nav = page.getByRole('navigation', { name: vi.nav.ariaLabel });
  const dictionaryLink = nav.getByRole('link', {
    name: vi.nav.dictionary,
    exact: true,
  });

  // A flashcard listens for Space and Enter on the whole page.
  await page.goto(`/bai/${LESSON_ID}/tu-moi`);
  const flip = page.getByRole('button', { name: flashcardText.flip });
  await expect(flip).toBeVisible();
  await tabTo(page, dictionaryLink);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/tu-dien$/);

  // The answer feedback listens for Enter on the whole page.
  await page.goto(LISTENING_PATH);
  const listenPick = page.getByRole('region', { name: listenPickText.title });
  const tone = page.getByRole('region', { name: toneText.title });
  await expect(listenPick.or(tone)).toBeVisible();
  await page.keyboard.press('1');
  const next = page.getByRole('button', { name: feedbackText.continue });
  await expect(next).toBeFocused();
  await tabTo(page, dictionaryLink, 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/tu-dien$/);
});

test('NFR-4: with reduced motion preferred, nothing animates after an answer', async ({
  page,
  request,
}) => {
  await installSpeechWithVoice(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const words = await loadLessonWordsByHanzi(request, LESSON_ID);
  await page.goto(LISTENING_PATH);
  const listenPick = page.getByRole('region', { name: listenPickText.title });
  const tone = page.getByRole('region', { name: toneText.title });
  await expect(listenPick.or(tone)).toBeVisible();
  const heard = await waitForNewUtterance(page, 0);
  await page.keyboard.press(
    (await listenPick.isVisible())
      ? await listenPickAnswerKey(page, heard.text)
      : await toneAnswerKey(page, heard.text, words),
  );
  const next = page.getByRole('button', { name: feedbackText.continue });
  await expect(next).toBeVisible();

  const motion = await page.evaluate(() => {
    const running = document
      .getAnimations()
      .filter((animation) => animation.playState === 'running').length;
    const seconds = (value: string): number[] =>
      value.split(',').map((part) => {
        const text = part.trim();
        return text.endsWith('ms') ? parseFloat(text) / 1000 : parseFloat(text);
      });
    const moving: string[] = [];
    for (const element of Array.from(document.querySelectorAll('*'))) {
      const style = getComputedStyle(element);
      const transition = Math.max(...seconds(style.transitionDuration));
      const animation =
        style.animationName === 'none'
          ? 0
          : Math.max(...seconds(style.animationDuration));
      if (transition > 0 || animation > 0) {
        moving.push(`${element.tagName.toLowerCase()}.${element.className}`);
      }
    }
    return { running, moving };
  });
  expect(motion).toEqual({ running: 0, moving: [] });
});

test('NFR-3: with tone colours off, pinyin keeps its tone marks', async ({
  page,
  request,
}) => {
  const words = await loadAllWords(request);
  const word = words.find((w) => w.hanzi === '学生');
  if (word === undefined) throw new Error('学生 is not in HSK 1');
  expect(word.pinyin).toMatch(TONE_MARK);

  await page.goto(SETTINGS_PATH);
  const toneColors = page.getByLabel(vi.pages.settings.preferences.toneColors);
  await expect(toneColors).toBeChecked();
  await toneColors.uncheck();
  await expect(toneColors).not.toBeChecked();

  // Client-side navigation keeps the setting in memory, no reload needed.
  await page
    .getByRole('navigation', { name: vi.nav.ariaLabel })
    .getByRole('link', { name: vi.nav.dictionary, exact: true })
    .click();
  await page.getByLabel(dictionaryText.searchLabel).fill('xuesheng');
  await page
    .getByRole('list', { name: dictionaryText.resultsLabel })
    .getByRole('button')
    .filter({ hasText: '学生' })
    .first()
    .click();
  const detail = page.getByRole('article', { name: '学生' });
  const pinyin = detail.locator('[lang="zh-Latn-pinyin"]').first();
  await expect(pinyin).toHaveText(word.pinyin);
  await expect(pinyin).toHaveText(TONE_MARK);
  const syllables = pinyin.locator('[data-tone]');
  expect(await syllables.count()).toBeGreaterThan(0);
  for (const syllable of await syllables.all()) {
    await expect(syllable).not.toHaveAttribute('style', /color/);
  }
});
