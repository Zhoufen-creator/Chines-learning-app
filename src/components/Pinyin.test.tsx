import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, useSettingsStore } from '../state/settingsStore';
import { Pinyin } from './Pinyin';

const LINE = 'Zhāng āyí, qǐng jìn.';

afterEach(() => {
  useSettingsStore.setState({ ...DEFAULT_SETTINGS });
});

describe('Pinyin', () => {
  it('colours each syllable by its tone when toneColors is true', () => {
    const { container } = render(<Pinyin text={LINE} toneColors />);
    const spans = Array.from(
      container.querySelectorAll<HTMLElement>('[data-tone]'),
    );
    expect(spans.map((s) => s.textContent)).toEqual([
      'Zhāng',
      'ā',
      'yí',
      'qǐng',
      'jìn',
    ]);
    expect(spans.map((s) => s.style.color)).toEqual([
      'var(--tone-1)',
      'var(--tone-1)',
      'var(--tone-2)',
      'var(--tone-3)',
      'var(--tone-4)',
    ]);
  });

  it('uses the grey variable for the neutral tone', () => {
    const { container } = render(<Pinyin text="de" toneColors />);
    expect(
      container.querySelector<HTMLElement>('[data-tone]')?.style.color,
    ).toBe('var(--tone-0)');
  });

  it('renders no tone colour when toneColors is false', () => {
    const { container } = render(<Pinyin text={LINE} toneColors={false} />);
    const spans = Array.from(
      container.querySelectorAll<HTMLElement>('[data-tone]'),
    );
    expect(spans).toHaveLength(5);
    for (const span of spans) expect(span.style.color).toBe('');
  });

  it('follows the settings store by default', () => {
    const { container, rerender } = render(<Pinyin text="nǐ" />);
    expect(
      container.querySelector<HTMLElement>('[data-tone]')?.style.color,
    ).toBe('var(--tone-3)');
    useSettingsStore.getState().setToneColors(false);
    rerender(<Pinyin text="nǐ" />);
    expect(
      container.querySelector<HTMLElement>('[data-tone]')?.style.color,
    ).toBe('');
  });

  it('keeps tone marks and punctuation in both modes', () => {
    for (const toneColors of [true, false]) {
      const { container, unmount } = render(
        <Pinyin text={LINE} toneColors={toneColors} />,
      );
      expect(container.textContent).toBe(LINE);
      expect(container.querySelector('[data-tone="2"]')?.textContent).toBe(
        'yí',
      );
      unmount();
    }
  });
});
