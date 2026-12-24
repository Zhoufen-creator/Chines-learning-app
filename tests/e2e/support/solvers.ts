import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { vi } from '../../../src/i18n/vi';
import { getSpokenUtterances } from './speechMock';

/** The levels that have a content bundle. */
export type ContentLevel = 1 | 2 | 3;

/** The fields of a built-content word that the solvers need. */
export interface ContentWord {
  id: string;
  hanzi: string;
  pinyin: string;
  tones: number[];
  meaningVi: string[];
  example: { zh: string; vi: string };
}

/** A Chinese sentence with its Vietnamese meaning, as in the content. */
export interface ContentSentence {
  zh: string;
  vi: string;
}

/** A dialogue line of the built content. */
export interface ContentDialogueLine extends ContentSentence {
  speaker: string;
  pinyin: string;
}

interface ContentFile {
  words: ContentWord[];
  lessons: { id: string; wordIds: string[]; dialogueId: string }[];
  dialogues: { id: string; lines: ContentDialogueLine[] }[];
}

const listenPickText = vi.games['listen-pick'];
const toneText = vi.games.tone;
const fillText = vi.games.fill;
const buildText = vi.games.build;
const matchText = vi.games.match;
const hanvietText = vi.games.hanviet;
const flashcardText = vi.games.flashcard;
const feedbackText = vi.gameCommon.feedback;

const contentCache = new Map<ContentLevel, Promise<ContentFile>>();

function loadContent(
  request: APIRequestContext,
  level: ContentLevel,
): Promise<ContentFile> {
  let cached = contentCache.get(level);
  if (cached === undefined) {
    const url = `/content/hsk${level}.json`;
    cached = request.get(url).then(async (response) => {
      if (!response.ok()) throw new Error(`Cannot load ${url}`);
      return (await response.json()) as ContentFile;
    });
    contentCache.set(level, cached);
  }
  return cached;
}

/** The level a lesson id such as "h2-l01" belongs to. */
function levelOfLesson(lessonId: string): ContentLevel {
  const match = /^h([123])-l\d+$/.exec(lessonId);
  if (match === null) throw new Error(`Unknown lesson ${lessonId}`);
  return Number(match[1]) as ContentLevel;
}

/** The bundle of the level that a lesson belongs to. */
function loadLessonContent(
  request: APIRequestContext,
  lessonId: string,
): Promise<ContentFile> {
  return loadContent(request, levelOfLesson(lessonId));
}

/** Words of one lesson from the built content, keyed by hanzi. */
export async function loadLessonWordsByHanzi(
  request: APIRequestContext,
  lessonId: string,
): Promise<ReadonlyMap<string, ContentWord>> {
  const content = await loadLessonContent(request, lessonId);
  const lesson = content.lessons.find((l) => l.id === lessonId);
  if (lesson === undefined) throw new Error(`Unknown lesson ${lessonId}`);
  const ids = new Set(lesson.wordIds);
  const byHanzi = new Map<string, ContentWord>();
  for (const word of content.words) {
    if (!ids.has(word.id)) continue;
    if (byHanzi.has(word.hanzi)) {
      throw new Error(`Two words of ${lessonId} share the hanzi ${word.hanzi}`);
    }
    byHanzi.set(word.hanzi, word);
  }
  return byHanzi;
}

/**
 * Waits until the app has spoken something new (more utterances than
 * `before`) and returns the last text spoken. Both listening games speak the
 * word as soon as a question appears.
 */
export async function waitForNewUtterance(
  page: Page,
  before: number,
): Promise<{ text: string; count: number }> {
  await expect
    .poll(async () => (await getSpokenUtterances(page)).length)
    .toBeGreaterThan(before);
  const spoken = await getSpokenUtterances(page);
  const last = spoken[spoken.length - 1];
  if (last === undefined) throw new Error('No utterance recorded');
  return { text: last.text, count: spoken.length };
}

/**
 * Key that picks the right choice of the listen-pick question on screen: the
 * position (1-4) of the choice whose hanzi equals what was just spoken.
 */
export async function listenPickAnswerKey(
  page: Page,
  spokenText: string,
): Promise<string> {
  const choices = await page
    .getByRole('group', { name: listenPickText.choicesLabel })
    .locator('span[lang="zh-Hans"]')
    .allTextContents();
  const index = choices.indexOf(spokenText);
  if (index < 0) {
    throw new Error(
      `Spoken "${spokenText}" is not among the choices ${choices.join(', ')}`,
    );
  }
  return String(index + 1);
}

/**
 * Key that picks the right tone of the tone question on screen: finds the
 * highlighted character, takes the syllable written with it and returns its
 * tone from the content (1-4, or 5 for the neutral tone).
 */
export async function toneAnswerKey(
  page: Page,
  spokenText: string,
  words: ReadonlyMap<string, ContentWord>,
): Promise<string> {
  const word = words.get(spokenText);
  if (word === undefined) {
    throw new Error(`Spoken "${spokenText}" is not a word of the lesson`);
  }
  const askedIndex = await page
    .locator('p[lang="zh-Hans"]')
    .evaluate((paragraph) =>
      Array.from(paragraph.children).findIndex(
        (child) => child.tagName === 'MARK',
      ),
    );
  if (askedIndex < 0) throw new Error('No highlighted character on screen');
  if (Array.from(word.hanzi).length !== word.tones.length) {
    throw new Error(
      `${word.hanzi}: characters and tones do not line up one to one`,
    );
  }
  const tone = word.tones[askedIndex];
  if (tone === undefined)
    throw new Error(`${word.hanzi}: no tone at ${askedIndex}`);
  return tone === 0 ? '5' : String(tone);
}

/** Every word of the built content of one level (HSK 1 by default). */
export async function loadAllWords(
  request: APIRequestContext,
  level: ContentLevel = 1,
): Promise<readonly ContentWord[]> {
  return (await loadContent(request, level)).words;
}

/** Lines of the dialogue that belongs to one lesson. */
export async function loadLessonDialogueLines(
  request: APIRequestContext,
  lessonId: string,
): Promise<readonly ContentDialogueLine[]> {
  const content = await loadLessonContent(request, lessonId);
  const lesson = content.lessons.find((l) => l.id === lessonId);
  if (lesson === undefined) throw new Error(`Unknown lesson ${lessonId}`);
  const dialogue = content.dialogues.find((d) => d.id === lesson.dialogueId);
  if (dialogue === undefined) {
    throw new Error(`Unknown dialogue ${lesson.dialogueId}`);
  }
  return dialogue.lines;
}

/**
 * Every sentence the fill and build games can quote: all dialogue lines and
 * all word examples of one level (HSK 1 by default). They are looked up by
 * their Vietnamese meaning.
 */
export async function loadSentences(
  request: APIRequestContext,
  level: ContentLevel = 1,
): Promise<readonly ContentSentence[]> {
  const content = await loadContent(request, level);
  return [
    ...content.dialogues.flatMap((d) => d.lines),
    ...content.words.map((w) => w.example),
  ];
}

/**
 * Key that picks the missing word of the fill question on screen. Finds the
 * original sentence in the content (same Vietnamese meaning, same text before
 * and after the blank), cuts out the missing text and returns the position
 * (1-4) of the choice that equals it.
 */
export async function fillAnswerKey(
  page: Page,
  sentences: readonly ContentSentence[],
): Promise<string> {
  const section = page.getByRole('region', { name: fillText.title });
  const shown = section.locator('p[lang="zh-Hans"]');
  const parts = ((await shown.textContent()) ?? '').split('\u00a0');
  if (parts.length !== 2) {
    throw new Error(`Expected one blank in "${parts.join('_')}"`);
  }
  const [before = '', after = ''] = parts;
  const meaning = (
    (await shown.locator('xpath=following-sibling::p').textContent()) ?? ''
  ).trim();
  const choices = await page
    .getByRole('group', { name: fillText.choicesLabel })
    .locator('span[lang="zh-Hans"]')
    .allTextContents();

  const candidates = sentences.filter(
    (s) =>
      s.vi === meaning &&
      s.zh.length > before.length + after.length &&
      s.zh.startsWith(before) &&
      s.zh.endsWith(after),
  );
  if (candidates.length === 0) {
    throw new Error(
      `No content sentence for "${before}_${after}" (${meaning})`,
    );
  }
  for (const sentence of candidates) {
    const missing = sentence.zh.slice(
      before.length,
      sentence.zh.length - after.length,
    );
    const index = choices.indexOf(missing);
    if (index >= 0) return String(index + 1);
  }
  throw new Error(
    `The missing word is not among the choices ${choices.join(', ')}`,
  );
}

const PUNCTUATION_OR_SPACE = /[\p{P}\p{S}\s]/gu;

/** Bank indexes that spell `target`, trying each piece in turn; null if none. */
function orderPieces(
  pieces: readonly string[],
  target: string,
  used: readonly number[] = [],
  position = 0,
): number[] | null {
  if (used.length === pieces.length)
    return position === target.length ? [...used] : null;
  const tried = new Set<string>();
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i] as string;
    if (used.includes(i) || tried.has(piece)) continue;
    if (!target.startsWith(piece, position)) continue;
    tried.add(piece);
    const rest = orderPieces(
      pieces,
      target,
      [...used, i],
      position + piece.length,
    );
    if (rest !== null) return rest;
  }
  return null;
}

/**
 * Puts the pieces of the build question on screen in the right order: finds
 * the original sentence in the content by its Vietnamese meaning, drops its
 * punctuation and clicks the bank pieces so that they spell it. Does not press
 * "Kiểm tra". With `wrong` the pieces are placed in an order that spells a
 * different text.
 */
export async function placeBuildPieces(
  page: Page,
  sentences: readonly ContentSentence[],
  options: { wrong?: boolean } = {},
): Promise<void> {
  const section = page.getByRole('region', { name: buildText.title });
  const bank = section.getByRole('group', { name: buildText.bankLabel });
  const answer = section.getByRole('group', { name: buildText.answerLabel });
  const meaning = (
    (await section.locator('p').nth(1).textContent()) ?? ''
  ).trim();
  const pieces = (await bank.getByRole('button').allTextContents()).map((p) =>
    p.trim(),
  );

  let order: number[] | null = null;
  let target = '';
  for (const sentence of sentences) {
    if (sentence.vi !== meaning) continue;
    target = sentence.zh.replace(PUNCTUATION_OR_SPACE, '');
    order = orderPieces(pieces, target);
    if (order !== null) break;
  }
  if (order === null) {
    throw new Error(`No content sentence is spelled by ${pieces.join(' ')}`);
  }
  if (options.wrong === true) {
    const spell = (o: readonly number[]): string =>
      o.map((i) => pieces[i] as string).join('');
    const reversed = [...order].reverse();
    const rotated = [...order.slice(1), ...order.slice(0, 1)];
    const other = [reversed, rotated].find((o) => spell(o) !== target);
    if (other === undefined) {
      throw new Error(`Cannot misplace the pieces of "${target}"`);
    }
    order = other;
  }

  for (const [position, index] of order.entries()) {
    const piece = pieces[index] as string;
    await bank
      .getByRole('button', { name: piece, exact: true })
      .first()
      .click();
    await expect(answer.getByRole('button')).toHaveCount(position + 1);
  }
}

/**
 * Plays the match question on screen. Every hanzi is paired with the first
 * meaning of its word. With `withMistakes` it first makes wrong pairs (waiting
 * for each to clear) that together touch every word, so the round counts as
 * wrong; the round is then finished with the right pairs.
 */
export async function solveMatch(
  page: Page,
  words: ReadonlyMap<string, ContentWord>,
  options: { withMistakes?: boolean } = {},
): Promise<void> {
  const section = page.getByRole('region', {
    name: matchText.title,
    exact: true,
  });
  const lefts = section
    .getByRole('group', { name: matchText.hanziColumn, exact: true })
    .getByRole('button');
  const rights = section
    .getByRole('group', { name: matchText.meaningColumn, exact: true })
    .getByRole('button');
  const hanzi = await lefts.locator('span[lang="zh-Hans"]').allTextContents();
  const meanings = (await rights.allTextContents()).map((m) => m.trim());
  const count = hanzi.length;
  expect(count).toBeGreaterThanOrEqual(2);
  expect(meanings).toHaveLength(count);

  const rightOf = hanzi.map((h) => {
    const meaning = words.get(h)?.meaningVi[0];
    if (meaning === undefined) throw new Error(`${h} is not a lesson word`);
    const index = meanings.indexOf(meaning.trim());
    if (index < 0) {
      throw new Error(`No meaning button "${meaning}" for ${h}`);
    }
    return index;
  });

  if (options.withMistakes === true) {
    // Left a with the meaning of word a+1: even lefts and odd rights are all
    // touched, so every word of the round has a wrong attempt.
    for (let a = 0; a < count; a += 2) {
      const right = rights.nth(rightOf[(a + 1) % count] as number);
      await lefts.nth(a).click();
      await right.click();
      await expect(right).toContainText(matchText.wrongLabel);
      await expect(right).toHaveAttribute('aria-pressed', 'false');
      await expect(lefts.nth(a)).toHaveAttribute('aria-pressed', 'false');
    }
  }

  for (let i = 0; i < count; i++) {
    await lefts.nth(i).click();
    await rights.nth(rightOf[i] as number).click();
    // The last pair ends the round, which may leave the screen at once.
    if (i < count - 1) {
      await expect(lefts.nth(i)).toHaveAttribute('aria-disabled', 'true');
    }
  }
}

/**
 * Key that picks the right choice of the Hán Việt question on screen: the
 * position (1-4) of the choice whose text is the first meaning of the word.
 */
export async function hanvietAnswerKey(
  page: Page,
  words: ReadonlyMap<string, ContentWord>,
): Promise<string> {
  const section = page.getByRole('region', {
    name: hanvietText.title,
    exact: true,
  });
  const hanzi = (
    (await section.locator('span[lang="zh-Hans"]').textContent()) ?? ''
  ).trim();
  const meaning = words.get(hanzi)?.meaningVi[0];
  if (meaning === undefined) {
    throw new Error(`${hanzi} is not a word of the lesson`);
  }
  const choices = (
    await section
      .getByRole('group', { name: hanvietText.choicesLabel, exact: true })
      .getByRole('button')
      .allTextContents()
  ).map((c) => c.trim().replace(/^\d/, '').trim());
  const index = choices.indexOf(meaning.trim());
  if (index < 0) {
    throw new Error(
      `Meaning "${meaning}" of ${hanzi} is not among ${choices.join(', ')}`,
    );
  }
  return String(index + 1);
}

/** A game the dispatcher below can recognise and answer. */
export type GameName =
  'flashcard' | 'match' | 'hanviet' | 'fill' | 'build' | 'listen-pick' | 'tone';

/** What `answerCurrentQuestion` needs to know about the content. */
export interface AnswerContext {
  /** Words of the lesson, keyed by hanzi. */
  words: ReadonlyMap<string, ContentWord>;
  /** Sentences the fill and build questions quote. */
  sentences: readonly ContentSentence[];
  /** Utterances heard so far; updated as listening questions are answered. */
  spoken: { count: number };
}

/** Another key than `key`, to answer on purpose with a wrong choice. */
function otherKey(key: string): string {
  return key === '1' ? '2' : '1';
}

/**
 * Detects which game is on screen, answers it right (or wrong) and, for the
 * games with a feedback bar, checks the feedback and continues. Flashcards are
 * graded Nhớ (or Quên) and match is played to its end. Returns the game.
 */
export async function answerCurrentQuestion(
  page: Page,
  context: AnswerContext,
  mode: 'right' | 'wrong' = 'right',
): Promise<GameName> {
  const region = (name: string): Locator =>
    page.getByRole('region', { name, exact: true });
  const flip = page.getByRole('button', { name: flashcardText.flip });
  const games: [GameName, Locator][] = [
    ['flashcard', flip],
    ['match', region(matchText.title)],
    ['hanviet', region(hanvietText.title)],
    ['fill', region(fillText.title)],
    ['build', region(buildText.title)],
    ['listen-pick', region(listenPickText.title)],
    ['tone', region(toneText.title)],
  ];
  await expect(
    games.map(([, locator]) => locator).reduce((a, b) => a.or(b)),
  ).toBeVisible();
  let game: GameName | null = null;
  for (const [name, locator] of games) {
    if (await locator.isVisible()) {
      game = name;
      break;
    }
  }
  if (game === null) throw new Error('No game is on screen');
  const right = mode === 'right';

  if (game === 'flashcard') {
    const grade = page.getByRole('button', {
      name: right ? flashcardText.grades.good : flashcardText.grades.again,
      exact: true,
    });
    await page.keyboard.press('Space');
    await expect(grade).toBeVisible();
    await page.keyboard.press(right ? '3' : '1');
    return game;
  }
  if (game === 'match') {
    await solveMatch(page, context.words, { withMistakes: !right });
    return game;
  }

  if (game === 'hanviet') {
    const key = await hanvietAnswerKey(page, context.words);
    await page.keyboard.press(right ? key : otherKey(key));
  } else if (game === 'fill') {
    const key = await fillAnswerKey(page, context.sentences);
    await page.keyboard.press(right ? key : otherKey(key));
  } else if (game === 'build') {
    await placeBuildPieces(page, context.sentences, { wrong: !right });
    await region(buildText.title)
      .getByRole('button', { name: buildText.check })
      .click();
  } else {
    // Listening games speak the word as soon as the question appears.
    const heard = await waitForNewUtterance(page, context.spoken.count);
    context.spoken.count = heard.count;
    const key =
      game === 'listen-pick'
        ? await listenPickAnswerKey(page, heard.text)
        : await toneAnswerKey(page, heard.text, context.words);
    await page.keyboard.press(right ? key : otherKey(key));
  }

  await expect(
    page.getByRole('button', { name: feedbackText.continue }),
  ).toBeVisible();
  await expect(
    page.getByText(right ? feedbackText.correct : feedbackText.incorrect, {
      exact: true,
    }),
  ).toBeVisible();
  context.spoken.count = (await getSpokenUtterances(page)).length;
  await page.keyboard.press('Enter');
  return game;
}

export {
  buildText,
  fillText,
  flashcardText,
  hanvietText,
  listenPickText,
  matchText,
  toneText,
};
