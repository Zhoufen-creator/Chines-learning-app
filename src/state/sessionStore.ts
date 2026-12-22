import { create } from 'zustand';
import { requeueMissed, type Question } from '../lib/session';

/**
 * Ephemeral UI state of the stage that is currently being played. Nothing
 * here is persisted: progress lives in ProgressStore, so reloading the page
 * only loses the position inside the stage.
 */
export interface SessionState {
  /** Identifies the running stage; null when no stage is running. */
  stageId: string | null;
  /** Questions still to ask; the first one is on screen. */
  queue: readonly Question[];
  /** Questions already answered, oldest first (used to cap same-game runs). */
  asked: readonly Question[];
  /** Number of distinct words in the stage. */
  totalWords: number;
  /** Word ids graded Quên at least once in this stage. */
  missedWordIds: readonly string[];
  /** Consecutive correct answers in this stage; 0 after a wrong one. */
  combo: number;
  /** True while an answer is being written to the store. */
  saving: boolean;
  /** True after the last write failed; the card stays on screen. */
  saveFailed: boolean;
  /** Changes on every answer attempt so the game remounts with a fresh card. */
  step: number;
  /** True once the queue is empty. */
  finished: boolean;

  startStage: (
    stageId: string,
    questions: readonly Question[],
    totalWords: number,
  ) => void;
  /** Marks a write as started; false when one is already pending or no card is shown. */
  beginSave: (stageId: string) => boolean;
  failSave: (stageId: string) => void;
  /**
   * Records a saved answer and moves on; a wrong answer resets the combo and,
   * unless `requeue` is false, is re-queued at the end.
   */
  completeAnswer: (
    stageId: string,
    correct: boolean,
    requeue?: boolean,
  ) => void;
  reset: () => void;
}

const INITIAL = {
  stageId: null,
  queue: [],
  asked: [],
  totalWords: 0,
  missedWordIds: [],
  combo: 0,
  saving: false,
  saveFailed: false,
  step: 0,
  finished: false,
} as const satisfies Partial<SessionState>;

export const useSessionStore = create<SessionState>()((set, get) => ({
  ...INITIAL,

  startStage: (stageId, questions, totalWords) =>
    set({
      ...INITIAL,
      stageId,
      queue: questions,
      totalWords,
      finished: questions.length === 0,
    }),

  beginSave: (stageId) => {
    const state = get();
    if (state.stageId !== stageId || state.saving || state.queue.length === 0) {
      return false;
    }
    set({ saving: true, saveFailed: false });
    return true;
  },

  failSave: (stageId) => {
    if (get().stageId !== stageId) return;
    set((state) => ({
      saving: false,
      saveFailed: true,
      step: state.step + 1,
    }));
  },

  completeAnswer: (stageId, correct, requeue = true) => {
    const state = get();
    const [current, ...rest] = state.queue;
    if (state.stageId !== stageId || current === undefined) return;
    const asked = [...state.asked, current];
    const queue =
      correct || !requeue ? rest : requeueMissed(rest, current, asked);
    const missed =
      correct || state.missedWordIds.includes(current.wordId)
        ? state.missedWordIds
        : [...state.missedWordIds, current.wordId];
    set({
      queue,
      asked,
      missedWordIds: missed,
      combo: correct ? state.combo + 1 : 0,
      saving: false,
      saveFailed: false,
      step: state.step + 1,
      finished: queue.length === 0,
    });
  },

  reset: () => set({ ...INITIAL }),
}));
