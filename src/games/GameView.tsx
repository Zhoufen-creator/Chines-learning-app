import type { ComponentType } from 'react';
import { vi } from '../i18n/vi';
import type { GameCode, Question } from '../lib/session/types';
import Build from './build/Build';
import Fill from './fill/Fill';
import Flashcard from './flashcard/Flashcard';
import Hanviet from './hanviet/Hanviet';
import ListenPick from './listen-pick/ListenPick';
import Match from './match/Match';
import Tone from './tone/Tone';
import type { GameProps } from './types';

/** Each registered game takes the question variant of its own code. */
type GameRegistry = {
  [G in GameCode]?: ComponentType<GameProps<Extract<Question, { game: G }>>>;
};

/** Games that exist so far; later tasks add their component here. */
const GAMES: GameRegistry = {
  flashcard: Flashcard,
  build: Build,
  fill: Fill,
  'listen-pick': ListenPick,
  tone: Tone,
  match: Match,
  hanviet: Hanviet,
};

/** Renders the game that matches `question.game`. */
export default function GameView(props: GameProps) {
  // The registry pairs every code with a component for exactly that code's
  // question, so the lookup by `question.game` is safe.
  const Game = GAMES[props.question.game] as
    ComponentType<GameProps> | undefined;
  if (Game === undefined) {
    return (
      <p role="alert" className="text-danger-ink">
        {vi.gameCommon.unavailable}
      </p>
    );
  }
  return <Game {...props} />;
}
