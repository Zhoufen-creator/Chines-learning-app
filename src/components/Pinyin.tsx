import { tokenizePinyin } from '../lib/pinyin';
import { useSettingsStore } from '../state/settingsStore';

export interface PinyinProps {
  /** Pinyin with tone marks: one word or a whole line with capitals and punctuation. */
  text: string;
  /** Overrides the tone-colour setting; defaults to settingsStore.toneColors. */
  toneColors?: boolean;
  className?: string;
}

/**
 * Renders pinyin with every syllable coloured by its tone. The text is never
 * altered: tone marks stay visible whether colours are on or off (NFR-3).
 */
export function Pinyin({ text, toneColors, className }: PinyinProps) {
  const storeValue = useSettingsStore((s) => s.toneColors);
  const colored = toneColors ?? storeValue;
  return (
    <span className={className} lang="zh-Latn-pinyin">
      {tokenizePinyin(text).map((token, i) =>
        token.type === 'syllable' ? (
          <span
            key={i}
            data-tone={token.tone}
            style={colored ? { color: `var(--tone-${token.tone})` } : undefined}
          >
            {token.text}
          </span>
        ) : (
          token.text
        ),
      )}
    </span>
  );
}
