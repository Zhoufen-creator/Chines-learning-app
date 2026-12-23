import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Word } from '../../data/schema';
import { FakeSpeaker } from '../../speech/FakeSpeaker';
import { SpeakerProvider } from '../../speech/SpeakerContext';
import { vi as viText } from '../../i18n/vi';
import { WordPopover } from './WordPopover';

afterEach(cleanup);

const t = viText.dialogue.popover;

const word: Word = {
  id: 'h1-0001',
  hanzi: '学生',
  pinyin: 'xuéshēng',
  tones: [2, 1],
  hanViet: 'học sinh',
  meaningVi: ['học sinh', 'sinh viên'],
  pos: 'n',
  level: 1,
  example: {
    zh: '我是学生。',
    pinyin: 'Wǒ shì xuéshēng.',
    vi: 'Tôi là học sinh.',
  },
  reviewed: false,
};

function setup(target: Word = word) {
  const speaker = new FakeSpeaker();
  const onClose = vi.fn();
  render(
    <SpeakerProvider speaker={speaker}>
      <WordPopover word={target} onClose={onClose} />
    </SpeakerProvider>,
  );
  return { speaker, onClose };
}

describe('WordPopover', () => {
  it('offsets its bottom edge by the shared nav height, not a fixed value', () => {
    setup();
    const dialog = screen.getByRole('dialog', { name: '学生' });
    expect(dialog.className).toContain('bottom-(--nav-h)');
    expect(dialog.className).not.toMatch(/(?<![:\w-])bottom-(12|16)\b/);
  });

  it('shows pinyin, Hán Việt and meaning', () => {
    setup();
    const dialog = screen.getByRole('dialog', { name: '学生' });
    expect(dialog.textContent).toContain('xuéshēng');
    expect(dialog.textContent).toContain('học sinh');
    expect(dialog.textContent).toContain('học sinh; sinh viên');
    expect(dialog.textContent).toContain(t.hanVietLabel);
  });

  it('omits the Hán Việt row when the word has none', () => {
    setup({ ...word, hanViet: '' });
    expect(
      screen.queryByText(`${t.hanVietLabel}:`, { exact: false }),
    ).toBeNull();
  });

  it('speaks the word with the Nghe button', () => {
    const { speaker } = setup();
    fireEvent.click(screen.getByRole('button', { name: t.listen }));
    expect(speaker.spoken).toEqual([{ text: '学生', rate: 'normal' }]);
  });

  it('closes with the close button and with Escape', () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole('button', { name: t.close }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('moves focus to the close button when it opens', () => {
    setup();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: t.close }),
    );
  });
});
