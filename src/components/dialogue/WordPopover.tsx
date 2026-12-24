import { useEffect, useRef } from 'react';
import { vi } from '../../i18n/vi';
import { useSpeaker } from '../../speech/SpeakerContext';
import type { Word } from '../../data/schema';
import { Pinyin } from '../Pinyin';

export interface WordPopoverProps {
  word: Word;
  /** Called on Escape and on the close button. The caller restores focus. */
  onClose: () => void;
}

/**
 * Word card opened from the dialogue reader (FR-6). A bottom sheet above the
 * nav on small screens, a floating card under its line on wide ones; the
 * parent line must be `relative`.
 */
export function WordPopover({ word, onClose }: WordPopoverProps) {
  const t = vi.dialogue.popover;
  const speaker = useSpeaker();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    closeRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onCloseRef.current();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      role="dialog"
      aria-label={word.hanzi}
      className="fixed inset-x-0 bottom-(--nav-h) z-20 max-h-[60vh] overflow-y-auto rounded-t-2xl border border-line bg-surface p-4 text-ink shadow-lg lg:absolute lg:inset-x-auto lg:bottom-auto lg:left-0 lg:top-full lg:mt-2 lg:w-80 lg:rounded-2xl"
    >
      <div className="flex items-start justify-between gap-2">
        <p lang="zh-CN" className="text-3xl font-bold">
          {word.hanzi}
        </p>
        <button
          ref={closeRef}
          type="button"
          onClick={() => onClose()}
          className="min-h-11 rounded-md px-2 py-1 text-sm text-ink-muted hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
        >
          {t.close}
        </button>
      </div>
      <dl className="mt-2 space-y-1 text-sm">
        <div>
          <dt className="inline font-semibold">{t.pinyinLabel}: </dt>
          <dd className="inline text-lg">
            <Pinyin text={word.pinyin} />
          </dd>
        </div>
        {word.hanViet ? (
          <div>
            <dt className="inline font-semibold">{t.hanVietLabel}: </dt>
            <dd className="inline">{word.hanViet}</dd>
          </div>
        ) : null}
        <div>
          <dt className="inline font-semibold">{t.meaningLabel}: </dt>
          <dd className="inline">{word.meaningVi.join('; ')}</dd>
        </div>
      </dl>
      <button
        type="button"
        onClick={() => void speaker.speak(word.hanzi)}
        className="mt-3 min-h-11 rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
      >
        {t.listen}
      </button>
    </div>
  );
}
