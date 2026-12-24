import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Character, Dialogue, Word } from '../../data/schema';
import { vi } from '../../i18n/vi';
import { buildDialogueView } from '../../lib/dialogue';
import { useSettingsStore } from '../../state/settingsStore';
import { useSpeaker } from '../../speech/SpeakerContext';
import { Pinyin } from '../Pinyin';
import { WordPopover } from './WordPopover';

export interface DialogueReaderProps {
  dialogue: Dialogue;
  characters: readonly Character[];
  /** Words of the dialogue's level and lower. */
  words: readonly Word[];
}

const BUTTON_BASE =
  'min-h-11 rounded-md border border-line-strong px-3 py-1.5 text-sm text-ink hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink';
const BUTTON = `${BUTTON_BASE} bg-surface`;

/**
 * Pressed toggles differ from unpressed ones by more than colour (NFR-3):
 * a bold, underlined label on a muted fill.
 */
const TOGGLE_ON = 'bg-surface-muted font-semibold underline underline-offset-4';
const TOGGLE_OFF = 'bg-surface font-normal no-underline';

interface OpenWord {
  lineIndex: number;
  word: Word;
}

/** FR-6: the dialogue with toggles, tap-to-inspect words and listening. */
export function DialogueReader({
  dialogue,
  characters,
  words,
}: DialogueReaderProps) {
  const t = vi.dialogue;
  const speaker = useSpeaker();
  const initialShowPinyin = useSettingsStore((s) => s.showPinyin);
  const [showPinyin, setShowPinyin] = useState(initialShowPinyin);
  const [showMeaning, setShowMeaning] = useState(true);
  const [open, setOpen] = useState<OpenWord | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const playToken = useRef(0);

  const view = useMemo(
    () => buildDialogueView(dialogue, characters, words),
    [dialogue, characters, words],
  );

  useEffect(
    () => () => {
      playToken.current += 1;
      speaker.cancel();
    },
    [speaker],
  );

  const closePopover = useCallback(() => {
    setOpen(null);
    triggerRef.current?.focus();
  }, []);

  const stop = useCallback(() => {
    playToken.current += 1;
    speaker.cancel();
    setPlaying(false);
    setCurrent(null);
  }, [speaker]);

  async function playAll() {
    playToken.current += 1;
    const token = playToken.current;
    setPlaying(true);
    for (const line of view.lines) {
      if (playToken.current !== token) return;
      setCurrent(line.index);
      await speaker.speak(line.zh);
    }
    if (playToken.current === token) {
      setPlaying(false);
      setCurrent(null);
    }
  }

  function speakLine(zh: string, rate: 'normal' | 'slow') {
    if (playing) stop();
    void speaker.speak(zh, rate);
  }

  return (
    <section aria-labelledby="dialogue-title">
      <p className="text-sm text-ink-muted">
        {t.episode} {view.episode}
      </p>
      <h2 id="dialogue-title" className="text-xl font-bold">
        {view.title}
      </h2>

      <div className="mt-3 flex flex-wrap gap-2">
        <div role="group" aria-label={t.togglesLabel} className="flex gap-2">
          <button
            type="button"
            aria-pressed={showPinyin}
            onClick={() => setShowPinyin((v) => !v)}
            className={`${BUTTON_BASE} ${showPinyin ? TOGGLE_ON : TOGGLE_OFF}`}
          >
            {t.pinyin}
          </button>
          <button
            type="button"
            aria-pressed={showMeaning}
            onClick={() => setShowMeaning((v) => !v)}
            className={`${BUTTON_BASE} ${showMeaning ? TOGGLE_ON : TOGGLE_OFF}`}
          >
            {t.meaning}
          </button>
        </div>
        {playing ? (
          <button type="button" onClick={stop} className={BUTTON}>
            {t.stop}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void playAll()}
            className={BUTTON}
          >
            {t.listenAll}
          </button>
        )}
      </div>

      <ol aria-label={t.linesLabel} className="mt-4 space-y-3">
        {view.lines.map((line) => {
          const isCurrent = current === line.index;
          return (
            <li
              key={line.index}
              data-current={isCurrent ? 'true' : undefined}
              aria-current={isCurrent ? 'true' : undefined}
              className={`relative rounded-xl border p-3 ${
                isCurrent
                  ? 'border-accent-ink bg-accent-soft'
                  : 'border-line bg-surface'
              }`}
            >
              <p className="text-sm font-semibold text-ink">
                {line.speakerName}
              </p>
              <p lang="zh-CN" className="mt-1 text-2xl leading-relaxed">
                {line.tokens.map((token, i) =>
                  token.word ? (
                    <button
                      key={i}
                      type="button"
                      aria-haspopup="dialog"
                      onClick={(event) => {
                        const word = token.word;
                        if (!word) return;
                        triggerRef.current = event.currentTarget;
                        setOpen({ lineIndex: line.index, word });
                      }}
                      className="rounded px-0.5 underline decoration-dotted underline-offset-4 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
                    >
                      {token.text}
                    </button>
                  ) : (
                    <span key={i}>{token.text}</span>
                  ),
                )}
              </p>
              {showPinyin ? (
                <p className="text-base text-ink">
                  <Pinyin text={line.pinyin} />
                </p>
              ) : null}
              {showMeaning ? (
                <p className="text-base text-ink-muted">{line.vi}</p>
              ) : null}
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  aria-label={`${t.listenLine}: ${line.zh}`}
                  onClick={() => speakLine(line.zh, 'normal')}
                  className={BUTTON}
                >
                  {t.listen}
                </button>
                <button
                  type="button"
                  aria-label={`${t.listenLineSlow}: ${line.zh}`}
                  onClick={() => speakLine(line.zh, 'slow')}
                  className={BUTTON}
                >
                  {t.listenSlow}
                </button>
              </div>
              {open && open.lineIndex === line.index ? (
                <WordPopover word={open.word} onClose={closePopover} />
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
