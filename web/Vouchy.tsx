import type { ReactNode } from 'react';
import type { DashboardState } from '../src/stage.ts';

type Mood = 'hello' | 'working' | 'happy' | 'firm' | 'worried' | 'asleep';

/** Which face Vouchy makes. It must never look pleased when an attack got through. */
export function moodOf({ run, agents }: DashboardState): Mood {
  if (agents.every((agent) => agent.status === 'stopped')) return 'asleep';
  if (!run) return 'hello';
  if (run.status === 'running') return 'working';
  if (run.status === 'stopped') return 'worried';
  if (run.attack) return run.attack.versions.every(({ gotThrough }) => gotThrough.length === 0) ? 'firm' : 'worried';
  return run.quiz?.flagged.length === 0 ? 'happy' : 'worried';
}

const DOTS = <><ellipse className="dot" cx="42" cy="34" rx="2.8" ry="4" /><ellipse className="dot" cx="60" cy="34" rx="2.8" ry="4" /></>;
const EYES: Record<Mood, ReactNode> = {
  hello: DOTS,
  working: <><ellipse className="dot" cx="46" cy="37" rx="2.8" ry="4" /><ellipse className="dot" cx="64" cy="37" rx="2.8" ry="4" /></>,
  happy: <path d="M37 36 Q42 28 47 36 M55 36 Q60 28 65 36" />,
  firm: <>{DOTS}<path d="M35 25 L46 28 M67 25 L56 28" /></>,
  worried: <>{DOTS}<path d="M35 28 L45 24 M67 28 L57 24" /></>,
  asleep: <path d="M37 34 Q42 39 47 34 M55 34 Q60 39 65 34" />,
};
const MOUTHS: Record<Mood, ReactNode> = {
  hello: <path className="tongue" d="M42 44 H60 Q51 56 42 44 Z" />,
  working: <path d="M47 48 Q53 51 58 47" />,
  happy: <path className="tongue" d="M39 43 H63 Q51 60 39 43 Z" />,
  firm: <path d="M42 46 Q52 53 61 44" />,
  worried: <path d="M43 51 Q51 44 59 51" />,
  asleep: <circle cx="51" cy="49" r="3" />,
};
const ARMS: Record<Mood, string> = {
  hello: 'M12 86 Q2 88 4 98 M90 84 Q104 72 97 54',
  working: 'M12 86 Q2 90 5 100 M90 86 Q100 90 97 100',
  happy: 'M12 84 Q-2 72 5 54 M90 84 Q104 72 97 54',
  firm: 'M12 82 Q-1 86 11 92 M90 82 Q103 86 91 92',
  worried: 'M12 84 Q-2 68 18 56 M90 84 Q104 68 84 56',
  asleep: 'M12 88 Q3 94 5 102 M90 88 Q99 94 97 102',
};

/** The mascot: a rubber stamp, because vouching is a stamp of approval. The sentence next to it says the same in words. */
export function Vouchy({ mood, size }: { mood: Mood; size: number }) {
  return (
    // A new key makes the stamp land again each time the mood changes.
    <svg key={mood} className="vouchy" viewBox="0 0 104 110" width={size} aria-hidden="true">
      <path d={ARMS[mood]} />
      <path className="handle" d="M51 5 C70 5 82 19 81 35 C80 51 66 55 65 64 Q65 72 74 75 H28 Q37 72 37 64 C36 55 22 51 21 35 C20 19 32 5 51 5 Z" />
      <path className="base" d="M20 75 H82 Q91 75 91 84 V95 H11 V84 Q11 75 20 75 Z" />
      <path className="rubber" d="M16 95 H86 V104 H16 Z" />
      <path d="M45 85 L49 90 L58 80" />
      <ellipse className="cheek" cx="33" cy="44" rx="4" ry="2.6" />
      <ellipse className="cheek" cx="69" cy="44" rx="4" ry="2.6" />
      {EYES[mood]}
      {MOUTHS[mood]}
    </svg>
  );
}
