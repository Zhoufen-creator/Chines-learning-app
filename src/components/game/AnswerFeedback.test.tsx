import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { vi as viText } from '../../i18n/vi';
import AnswerFeedback from './AnswerFeedback';

const t = viText.gameCommon.feedback;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubMatchMedia(reduce: boolean): void {
  vi.stubGlobal('matchMedia', (query: string): Partial<MediaQueryList> => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

describe('AnswerFeedback', () => {
  it('shows the verdict and the correct answer', () => {
    render(
      <AnswerFeedback
        correct={false}
        correctAnswer="quả táo"
        onContinue={vi.fn()}
      />,
    );
    expect(screen.getByText(t.incorrect)).toBeInTheDocument();
    expect(screen.getByText('quả táo')).toBeInTheDocument();
    cleanup();
    render(
      <AnswerFeedback correct correctAnswer="苹果" onContinue={vi.fn()} />,
    );
    expect(screen.getByText(t.correct)).toBeInTheDocument();
  });

  it('offsets its bottom edge by the shared nav height, not a fixed value', () => {
    render(<AnswerFeedback correct correctAnswer="x" onContinue={vi.fn()} />);
    const panel = screen.getByRole('button', {
      name: t.continue,
    }).parentElement;
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain('bottom-(--nav-h)');
    expect(panel?.className).not.toMatch(/(?<![:\w-])bottom-(12|16)\b/);
  });

  it('focuses Tiếp tục and continues on click', async () => {
    const onContinue = vi.fn();
    render(
      <AnswerFeedback correct correctAnswer="x" onContinue={onContinue} />,
    );
    const button = screen.getByRole('button', { name: t.continue });
    expect(button).toHaveFocus();
    await userEvent.click(button);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('continues once on Enter, even with the button focused', async () => {
    const onContinue = vi.fn();
    render(
      <AnswerFeedback correct correctAnswer="x" onContinue={onContinue} />,
    );
    await userEvent.keyboard('{Enter}');
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('leaves Enter on another focused link to that link', async () => {
    const onContinue = vi.fn();
    const onLink = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    render(
      <>
        <a href="#tu-dien" onClick={onLink}>
          Tra từ
        </a>
        <AnswerFeedback correct correctAnswer="x" onContinue={onContinue} />
      </>,
    );
    screen.getByRole('link', { name: 'Tra từ' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onLink).toHaveBeenCalledTimes(1);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it('animates by default and not under prefers-reduced-motion', () => {
    stubMatchMedia(false);
    const { container, unmount } = render(
      <AnswerFeedback correct correctAnswer="x" onContinue={vi.fn()} />,
    );
    const animated = container.firstElementChild as HTMLElement;
    expect(animated).toHaveAttribute('data-motion', 'on');
    expect(Number(animated.style.opacity)).toBeLessThan(0.5);
    unmount();

    stubMatchMedia(true);
    const reduced = render(
      <AnswerFeedback correct correctAnswer="x" onContinue={vi.fn()} />,
    );
    const root = reduced.container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute('data-motion', 'off');
    expect(Number(root.style.opacity || '1')).toBe(1);
    expect(root.style.transform).not.toContain('16px');
  });
});
