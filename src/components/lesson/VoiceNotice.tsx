import { vi } from '../../i18n/vi';

/** FR-15: tells the learner how to install a Chinese voice when none exists. */
export default function VoiceNotice() {
  const text = vi.pages.lesson.listening.voiceNotice;
  return (
    <aside
      role="note"
      aria-label={text.title}
      className="mb-4 rounded-xl border border-warning-ink bg-warning-soft p-4 text-warning-ink"
    >
      <p className="font-semibold">{text.title}</p>
      <p className="mt-1 text-sm">{text.body}</p>
    </aside>
  );
}
