import type { SearchEntry } from '../../data/content/ContentRepository';
import type { Level } from '../../data/schema';

export type LearnedFilter = 'all' | 'learned' | 'unlearned';

export interface SearchFilters {
  /** Levels to include. Undefined or empty means every level. */
  levels?: ReadonlySet<Level>;
  /** Learned means the word has a card; unlearned means it does not. Default 'all'. */
  learned?: LearnedFilter;
  /** Ids of the words that have cards. Required for learned/unlearned filtering. */
  cardWordIds?: ReadonlySet<string>;
}

/** A search entry with its folded forms precomputed. */
export interface IndexedEntry {
  entry: SearchEntry;
  /** Hanzi, as is. */
  hanzi: string;
  /** Lowercase NFC pinyin with tone marks, without spaces and apostrophes. */
  pinyinMarked: string;
  /** Toneless pinyin, ü as v, without spaces and apostrophes. */
  pinyinPlain: string;
  /** pinyinPlain with v as u, so a plain u in a query can match ü. */
  pinyinPlainU: string;
  /** Pinyin letters (NFC, one per letter), marked and with tone marks removed (ü kept). */
  pinyinUnits: readonly string[];
  pinyinUnitBases: readonly string[];
  /** Hán Việt: diacritic-exact and folded (lowercase, no diacritics, đ as d). */
  hanViet: string;
  hanVietFolded: string;
  meanings: string[];
  meaningsFolded: string[];
}

export type SearchIndex = readonly IndexedEntry[];

/** Rank tiers, lower is better. */
const EXACT = 0;
const PREFIX = 1;
const SUBSTRING = 2;
const NO_MATCH = 3;

const COMPACT_RE = /[\s'’]/g;

function normalizeText(s: string): string {
  return s.normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ');
}

/** Lowercase, drop diacritics, đ as d, and ü / u: as v. */
export function foldText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[üǖǘǚǜ]/g, 'v')
    .replace(/u:/g, 'v')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd');
}

function compact(s: string): string {
  return s.replace(COMPACT_RE, '');
}

const TONE_MARK_RE = /[\u0300\u0301\u0304\u030c]/g;

function hasToneMark(s: string): boolean {
  return /[\u0300\u0301\u0304\u030c]/.test(s.normalize('NFD'));
}

/** Splits lowercase compact pinyin into letters (base char plus its marks), u: and v as ü. */
function pinyinUnitsOf(s: string): string[] {
  const nfd = s.replace(/u:/g, 'ü').replace(/v/g, 'ü').normalize('NFD');
  return (nfd.match(/\P{M}\p{M}*/gu) ?? []).map((u) => u.normalize('NFC'));
}

function stripTone(unit: string): string {
  return unit.normalize('NFD').replace(TONE_MARK_RE, '').normalize('NFC');
}

/** Precomputes folded forms once, so each keystroke does not re-fold every row. */
export function buildSearchIndex(entries: readonly SearchEntry[]): SearchIndex {
  return entries.map((entry) => {
    const meanings = entry.meaningVi.map(normalizeText);
    const pinyinMarked = compact(normalizeText(entry.pinyin));
    const pinyinPlain = compact(foldText(entry.pinyin));
    const pinyinUnits = pinyinUnitsOf(pinyinMarked);
    return {
      entry,
      hanzi: entry.hanzi,
      pinyinMarked,
      pinyinPlain,
      pinyinPlainU: pinyinPlain.replace(/v/g, 'u'),
      pinyinUnits,
      pinyinUnitBases: pinyinUnits.map(stripTone),
      hanViet: normalizeText(entry.hanViet),
      hanVietFolded: foldText(normalizeText(entry.hanViet)),
      meanings,
      meaningsFolded: meanings.map(foldText),
    };
  });
}

function tierOf(field: string, query: string): number {
  if (query === '') return NO_MATCH;
  if (field === query) return EXACT;
  if (field.startsWith(query)) return PREFIX;
  if (field.includes(query)) return SUBSTRING;
  return NO_MATCH;
}

/** Whether a query letter matches an entry letter loosely (see looseTonedTier). */
function unitMatches(q: QueryUnit, marked: string, base: string): boolean {
  if (q.unit === marked) return true;
  if (q.toned) return false;
  return q.unit === base || (q.unit === 'u' && base === 'ü');
}

function unitsMatchAt(
  row: IndexedEntry,
  units: readonly QueryUnit[],
  start: number,
): boolean {
  for (let j = 0; j < units.length; j++) {
    const unit = units[j];
    const marked = row.pinyinUnits[start + j];
    const base = row.pinyinUnitBases[start + j];
    if (unit === undefined || marked === undefined || base === undefined)
      return false;
    if (!unitMatches(unit, marked, base)) return false;
  }
  return true;
}

/**
 * Tier of a partly toned pinyin query: a letter the user marked must carry that exact tone,
 * an unmarked letter matches any tone, and plain u also matches ü. So 'xuésheng' finds
 * xuéshēng, while 'xúesheng' (tone on the wrong letter) does not.
 */
function looseTonedTier(
  row: IndexedEntry,
  units: readonly QueryUnit[],
): number {
  const n = row.pinyinUnits.length;
  const m = units.length;
  if (m === 0 || m > n) return NO_MATCH;
  if (unitsMatchAt(row, units, 0)) return m === n ? EXACT : PREFIX;
  for (let s = 1; s + m <= n; s++) {
    if (unitsMatchAt(row, units, s)) return SUBSTRING;
  }
  return NO_MATCH;
}

/**
 * Rank key of an entry for a query: tier * 2 + (0 for a diacritic-exact match, 1 for a
 * folded one). Lower is better; NO_MATCH * 2 means no match.
 */
function matchKey(row: IndexedEntry, q: PreparedQuery): number {
  let best = NO_MATCH * 2;
  const consider = (tier: number, folded: boolean): void => {
    if (tier === NO_MATCH) return;
    const key = tier * 2 + (folded ? 1 : 0);
    if (key < best) best = key;
  };

  consider(tierOf(row.hanzi, q.raw), false);

  if (q.toned) {
    const strict = tierOf(row.pinyinMarked, q.compactMarked);
    consider(strict, false);
    if (strict !== EXACT) consider(looseTonedTier(row, q.units), true);
  } else {
    const strict = tierOf(row.pinyinPlain, q.compactFolded);
    consider(strict, false);
    if (strict !== EXACT && q.compactFoldedU !== null)
      consider(tierOf(row.pinyinPlainU, q.compactFoldedU), true);
  }

  consider(tierOf(row.hanViet, q.normalized), false);
  consider(tierOf(row.hanVietFolded, q.folded), true);
  for (const m of row.meanings) consider(tierOf(m, q.normalized), false);
  for (const m of row.meaningsFolded) consider(tierOf(m, q.folded), true);

  return best;
}

interface QueryUnit {
  unit: string;
  toned: boolean;
}

interface PreparedQuery {
  raw: string;
  normalized: string;
  folded: string;
  compactMarked: string;
  compactFolded: string;
  /**
   * compactFolded for the u-for-ü match, or null when the query spells ü itself (v, u: or ü),
   * since then only ü should match.
   */
  compactFoldedU: string | null;
  toned: boolean;
  /** Pinyin letters of a toned query, for the partly toned match. */
  units: QueryUnit[];
}

function prepareQuery(query: string): PreparedQuery | null {
  const normalized = normalizeText(query);
  if (normalized === '') return null;
  const compactMarked = compact(normalized);
  const compactFolded = compact(foldText(normalized));
  const toned = hasToneMark(normalized);
  return {
    raw: query.normalize('NFC').trim(),
    normalized,
    folded: foldText(normalized),
    compactMarked,
    compactFolded,
    compactFoldedU:
      compactFolded.includes('u') && !compactFolded.includes('v')
        ? compactFolded
        : null,
    toned,
    units: toned
      ? pinyinUnitsOf(compactMarked).map((unit) => ({
          unit,
          toned: hasToneMark(unit),
        }))
      : [],
  };
}

function passesFilters(row: IndexedEntry, filters: SearchFilters): boolean {
  const { levels, learned = 'all', cardWordIds } = filters;
  if (levels !== undefined && levels.size > 0 && !levels.has(row.entry.level))
    return false;
  if (learned !== 'all') {
    const hasCard = cardWordIds?.has(row.entry.id) ?? false;
    if (learned === 'learned' ? !hasCard : hasCard) return false;
  }
  return true;
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Searches the index. An empty (or whitespace-only) query returns every entry that passes the
 * filters, in id order. Otherwise results rank by the best field match (exact, prefix,
 * substring); within a tier an exact match (diacritic-exact Vietnamese, fully toned pinyin,
 * ü typed as ü/v/u:) comes before a loose one (folded Vietnamese, partly toned pinyin, u for ü);
 * ties go by level then id.
 */
export function search(
  index: SearchIndex,
  query: string,
  filters: SearchFilters = {},
): SearchEntry[] {
  const q = prepareQuery(query);
  const passing = index.filter((row) => passesFilters(row, filters));

  if (q === null) {
    return passing.map((r) => r.entry).sort((a, b) => compareIds(a.id, b.id));
  }

  const ranked: { entry: SearchEntry; key: number }[] = [];
  for (const row of passing) {
    const key = matchKey(row, q);
    if (key < NO_MATCH * 2) ranked.push({ entry: row.entry, key });
  }
  ranked.sort(
    (a, b) =>
      a.key - b.key ||
      a.entry.level - b.entry.level ||
      compareIds(a.entry.id, b.entry.id),
  );
  return ranked.map((r) => r.entry);
}
