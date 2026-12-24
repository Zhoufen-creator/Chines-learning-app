import { useId, type ReactNode } from 'react';
import { vi } from '../../i18n/vi';
import {
  DAILY_GOALS,
  SPEECH_RATES,
  THEMES,
  useSettingsStore,
} from '../../state/settingsStore';

const text = vi.pages.settings.preferences;

interface RadioGroupProps<T extends string | number> {
  legend: string;
  name: string;
  options: readonly T[];
  value: T;
  label: (option: T) => string;
  onChange: (option: T) => void;
}

function RadioGroup<T extends string | number>({
  legend,
  name,
  options,
  value,
  label,
  onChange,
}: RadioGroupProps<T>) {
  const groupId = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="font-semibold">{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((option) => {
          const id = `${groupId}-${String(option)}`;
          return (
            <div key={option}>
              <input
                id={id}
                type="radio"
                name={`${groupId}-${name}`}
                value={String(option)}
                checked={value === option}
                onChange={() => onChange(option)}
                className="peer sr-only"
              />
              <label
                htmlFor={id}
                className="block min-h-11 cursor-pointer rounded-md border border-line-strong bg-surface px-4 py-2.5 text-sm peer-checked:border-accent-ink peer-checked:bg-accent-soft peer-checked:font-bold peer-checked:text-accent-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-ink"
              >
                {label(option)}
              </label>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

interface ToggleRowProps {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}

function ToggleRow({ label, hint, checked, onChange }: ToggleRowProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        aria-describedby={hintId}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 size-5 shrink-0 accent-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
      />
      <div>
        <label htmlFor={id} className="font-semibold">
          {label}
        </label>
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      </div>
    </div>
  );
}

function Group({ children }: { children: ReactNode }) {
  return <div className="border-t border-line pt-4">{children}</div>;
}

export default function PreferencesSection() {
  const settings = useSettingsStore();
  return (
    <section
      aria-labelledby="preferences-heading"
      className="mt-4 flex flex-col gap-4"
    >
      <h2 id="preferences-heading" className="text-xl font-bold">
        {text.title}
      </h2>
      <Group>
        <RadioGroup
          legend={text.dailyGoal}
          name="dailyGoal"
          options={DAILY_GOALS}
          value={settings.dailyGoal}
          label={(goal) => text.dailyGoalUnit.replace('{xp}', String(goal))}
          onChange={settings.setDailyGoal}
        />
      </Group>
      <Group>
        <ToggleRow
          label={text.toneColors}
          hint={text.toneColorsHint}
          checked={settings.toneColors}
          onChange={settings.setToneColors}
        />
      </Group>
      <Group>
        <ToggleRow
          label={text.showPinyin}
          hint={text.showPinyinHint}
          checked={settings.showPinyin}
          onChange={settings.setShowPinyin}
        />
      </Group>
      <Group>
        <RadioGroup
          legend={text.speechRate}
          name="speechRate"
          options={SPEECH_RATES}
          value={settings.speechRate}
          label={(rate) => text.speechRateOptions[rate]}
          onChange={settings.setSpeechRate}
        />
      </Group>
      <Group>
        <ToggleRow
          label={text.soundEffects}
          hint={text.soundEffectsHint}
          checked={settings.soundEffects}
          onChange={settings.setSoundEffects}
        />
      </Group>
      <Group>
        <RadioGroup
          legend={text.theme}
          name="theme"
          options={THEMES}
          value={settings.theme}
          label={(theme) => text.themeOptions[theme]}
          onChange={settings.setTheme}
        />
      </Group>
    </section>
  );
}
