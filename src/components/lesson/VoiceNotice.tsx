import { vi } from '../../i18n/vi';

/** FR-15: tells the learner how to install a Chinese voice when none exists. */
export default function VoiceNotice() {
  const text = vi.pages.lesson.listening.voiceNotice;
  return (
    <aside
      role="note"
      aria-label={text.title}
      className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900"
    >
      <p className="font-semibold">{text.title}</p>
      <p className="mt-1 text-sm">{text.body}</p>
    </aside>
  );
}
