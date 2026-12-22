import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { vi } from '../../../src/i18n/vi';
import { getSpokenUtterances } from './speechMock';

const CONTENT_URL = '/content/hsk1.json';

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

let contentCache: Promise<ContentFile> | null = null;

function loadContent(request: APIRequestContext): Promise<ContentFile> {
  contentCache ??= request.get(CONTENT_URL).then(async (response) => {
    if (!response.ok()) throw new Error(`Cannot load ${CONTENT_URL}`);
    return (await response.json()) as ContentFile;
  });
  return contentCache;
}

/** Words of one lesson from the built content, keyed by hanzi. */
export async function loadLessonWordsByHanzi(
  request: APIRequestContext,
  lessonId: string,
): Promise<ReadonlyMap<string, ContentWord>> {
  const content = await loadContent(request);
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

/** Every word of the built content (all levels in the file). */
export async function loadAllWords(
  request: APIRequestContext,
): Promise<readonly ContentWord[]> {
  return (await loadContent(request)).words;
}

/** Lines of the dialogue that belongs to one lesson. */
export async function loadLessonDialogueLines(
  request: APIRequestContext,
  lessonId: string,
): Promise<readonly ContentDialogueLine[]> {
  const content = await loadContent(request);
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
 * all word examples. They are looked up by their Vietnamese meaning.
 */
export async function loadSentences(
  request: APIRequestContext,
): Promise<readonly ContentSentence[]> {
  const content = await loadContent(request);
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
 * "Kiểm tra".
 */
export async function placeBuildPieces(
  page: Page,
  sentences: readonly ContentSentence[],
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
  for (const sentence of sentences) {
    if (sentence.vi !== meaning) continue;
    order = orderPieces(pieces, sentence.zh.replace(PUNCTUATION_OR_SPACE, ''));
    if (order !== null) break;
  }
  if (order === null) {
    throw new Error(`No content sentence is spelled by ${pieces.join(' ')}`);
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

export { buildText, fillText, listenPickText, toneText };
