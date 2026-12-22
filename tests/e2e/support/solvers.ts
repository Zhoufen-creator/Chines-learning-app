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
}

interface ContentFile {
  words: ContentWord[];
  lessons: { id: string; wordIds: string[] }[];
}

const listenPickText = vi.games['listen-pick'];
const toneText = vi.games.tone;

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

export { listenPickText, toneText };
