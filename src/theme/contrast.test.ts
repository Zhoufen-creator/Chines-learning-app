import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

const TOKENS = [
  'page',
  'surface',
  'surface-muted',
  'ink',
  'ink-muted',
  'line',
  'line-strong',
  'primary',
  'on-primary',
  'accent-ink',
  'accent-soft',
  'success-ink',
  'success-soft',
  'danger-ink',
  'danger-soft',
  'warning-ink',
  'warning-soft',
] as const;

const TONES = ['tone-0', 'tone-1', 'tone-2', 'tone-3', 'tone-4'] as const;

/** Text token on background token, for every pairing the app renders. */
const TEXT_PAIRS: readonly (readonly [string, string])[] = [
  // Body text and secondary text on the page, cards and hover rows.
  ['ink', 'page'],
  ['ink', 'surface'],
  ['ink', 'surface-muted'],
  ['ink-muted', 'page'],
  ['ink-muted', 'surface'],
  ['ink-muted', 'surface-muted'],
  // Primary buttons.
  ['on-primary', 'primary'],
  // Active nav item.
  ['accent-ink', 'accent-soft'],
  // Sync marks and inline errors on surfaces and hover rows.
  ['success-ink', 'surface'],
  ['success-ink', 'surface-muted'],
  ['danger-ink', 'surface'],
  ['danger-ink', 'surface-muted'],
  // Answer feedback panels.
  ['success-ink', 'success-soft'],
  ['danger-ink', 'danger-soft'],
  // Not-saved banner and the next stop on the journey map.
  ['warning-ink', 'warning-soft'],
  ['ink', 'warning-soft'],
  ['ink-muted', 'warning-soft'],
  // Unlocked badge cards.
  ['ink', 'success-soft'],
  ['ink-muted', 'success-soft'],
  // Heatmap: the studied mark on every intensity step.
  ['heat-1-ink', 'heat-1'],
  ['heat-2-ink', 'heat-2'],
  ['heat-3-ink', 'heat-3'],
  ['heat-4-ink', 'heat-4'],
];

/** Heatmap fills and ring colours added with the colour tokens. */
const EXTRA_COLOURS = [
  'heat-1',
  'heat-1-ink',
  'heat-2',
  'heat-2-ink',
  'heat-3',
  'heat-3-ink',
  'heat-4',
  'heat-4-ink',
  'ring-track',
  'ring-fill',
  'ring-done',
] as const;

/** Graphic pairs that need at least 3:1 (WCAG 1.4.11): the goal ring arc on its track and card. */
const GRAPHIC_PAIRS: readonly (readonly [string, string])[] = [
  ['ring-fill', 'surface'],
  ['ring-done', 'surface'],
  ['ring-fill', 'ring-track'],
  ['ring-done', 'ring-track'],
];

/** Custom properties of the first rule whose selector is exactly `selector`. */
function variablesOf(selector: string): Map<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match?.[1]) throw new Error(`No rule for ${selector} in index.css`);
  const vars = new Map<string, string>();
  for (const [, name, value] of match[1].matchAll(
    /--([\w-]+)\s*:\s*([^;]+);/g,
  )) {
    if (name && value) vars.set(name, value.trim());
  }
  return vars;
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match?.[1]) throw new Error(`Expected a #rrggbb colour, got ${hex}`);
  const n = Number.parseInt(match[1], 16);
  const r = channel((n >> 16) & 0xff);
  const g = channel((n >> 8) & 0xff);
  const b = channel(n & 0xff);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

const THEMES = [
  { name: 'light', vars: variablesOf(':root') },
  { name: 'dark', vars: variablesOf(':root.dark') },
] as const;

function get(vars: Map<string, string>, name: string): string {
  const value = vars.get(name);
  if (value === undefined) throw new Error(`--${name} is not defined`);
  return value;
}

describe('colour tokens', () => {
  it('exposes every token to Tailwind as a colour', () => {
    for (const token of [...TOKENS, ...EXTRA_COLOURS]) {
      expect(css).toContain(`--color-${token}: var(--${token});`);
    }
  });

  describe.each(THEMES)('$name theme', ({ vars }) => {
    it('defines all 17 tokens and the tone colours as hex colours', () => {
      for (const name of [...TOKENS, ...TONES, ...EXTRA_COLOURS]) {
        expect(get(vars, name)).toMatch(/^#[0-9a-f]{6}$/i);
      }
    });

    it.each(GRAPHIC_PAIRS)(
      '%s on %s has a contrast of at least 3:1',
      (a, b) => {
        expect(contrast(get(vars, a), get(vars, b))).toBeGreaterThanOrEqual(3);
      },
    );

    it('tells the ring track apart from the card', () => {
      expect(
        contrast(get(vars, 'ring-track'), get(vars, 'surface')),
      ).toBeGreaterThanOrEqual(1.4);
    });

    it.each(TEXT_PAIRS)(
      '%s on %s has a contrast of at least 4.5:1',
      (fg, bg) => {
        expect(contrast(get(vars, fg), get(vars, bg))).toBeGreaterThanOrEqual(
          4.5,
        );
      },
    );

    it.each(
      TONES.flatMap((tone) =>
        (['surface', 'page'] as const).map((bg) => [tone, bg] as const),
      ),
    )('%s on %s has a contrast of at least 4.5:1', (tone, bg) => {
      expect(contrast(get(vars, tone), get(vars, bg))).toBeGreaterThanOrEqual(
        4.5,
      );
    });
  });

  it('makes the primary button dark on light and light on dark', () => {
    const [light, dark] = THEMES;
    expect(luminance(get(light.vars, 'primary'))).toBeLessThan(0.2);
    expect(luminance(get(dark.vars, 'primary'))).toBeGreaterThan(0.5);
  });

  it('keeps the nav height', () => {
    expect(get(THEMES[0].vars, 'nav-h')).toBe('3.5rem');
  });
});
