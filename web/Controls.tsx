import { Button, WordSticker, type ButtonVariant } from '@plop-ui/react';
import type { ReactNode } from 'react';
import type { TaskKind } from '../src/network/types.ts';
import type { DashboardState, Run } from '../src/stage.ts';
import { ONLINE } from './api.ts';
import { moodOf, Vouchy } from './Vouchy.tsx';

export type Act = (path: string) => Promise<void>;

export const RUN_NAMES = {
  task: 'The quiz task',
  impersonation: 'The impersonation attack',
  'fake-reviews': 'The fake reviews attack',
  'bad-work': 'The bad work attack',
};

const REPLAY_NOTE = ONLINE ? 'recorded AI answers. Starts fresh every 5 minutes' : 'recorded AI answers, no API key';

interface HeaderProps {
  state: DashboardState;
  act: Act;
  showWelcome: () => void;
}

export function Header({ state: { mode, run }, act, showWelcome }: HeaderProps) {
  const running = run?.status === 'running';
  return (
    <header className="masthead">
      {/* The drawn logo holds each letter several times, so a screen reader gets the plain word instead. */}
      <h1><span aria-hidden="true"><WordSticker size={36} tilt={-2}>Vouchy</WordSticker></span><span className="sr-only">Vouchy</span></h1>
      <p className="mode">
        <strong>{mode === 'replay' ? 'Replay mode' : 'Live mode'}</strong>: {mode === 'replay' ? REPLAY_NOTE : 'calling the AI models now'}
      </p>
      <div className="masthead-buttons">
        <button id="show-me-around" className="button-quiet" onClick={showWelcome}>Show me around</button>
        <div className="stop-controls">
          {/* It always works. It is only louder while there is something to stop. */}
          <button className={`button-quiet button-stop ${running ? 'button-stop-loud' : ''}`} onClick={() => act('stop-all')}>Stop all agents</button>
          <button className="button-quiet" onClick={() => act('reset')}>Reset demo</button>
        </div>
      </div>
    </header>
  );
}

interface TaskBarProps {
  state: DashboardState;
  problem: string | null;
  act: Act;
  /** The button that opens the finished quiz or the attack report. */
  children: ReactNode;
}

/** Vouchy says what is happening right now. */
export function TaskBar({ state, problem, act, children }: TaskBarProps) {
  const running = state.run?.status === 'running';
  return (
    <section className="taskbar" aria-label="Task">
      <Vouchy mood={problem ? 'worried' : moodOf(state)} size={62} />
      <div className="speech">
        <p role="status" className={problem ? 'text-refused' : ''}>{problem ?? describe(state)}</p>
        {children}
      </div>
      <RunButton label="Start task" path="start" running={running} act={act} variant="ink" />
    </section>
  );
}

interface RunButtonProps {
  label: string;
  path: string;
  running: boolean;
  act: Act;
  variant: ButtonVariant;
}

/**
 * Can't be pressed while something runs. It uses aria-disabled because `disabled` would drop the keyboard focus.
 * PlopUI ignores aria-disabled as a prop, so it is set on the button itself after each render.
 */
export function RunButton({ label, path, running, act, variant }: RunButtonProps) {
  return (
    <Button
      ref={(button) => { button?.setAttribute('aria-disabled', String(running)); }}
      size="sm"
      tilt={0}
      variant={variant}
      onClick={() => !running && act(path)}
    >
      {label}
    </Button>
  );
}

/** One or two sentences on what is happening right now. A result starts on its own line. */
function describe({ run, agents }: DashboardState): string {
  const allStopped = agents.every((agent) => agent.status === 'stopped');
  if (!run && allStopped) return 'Every agent is stopped. Resume the ones you need, or press Reset demo.';
  if (!run) return 'Ana, a made-up teacher, needs a 5-question quiz about mangroves. Press Start task and watch the agents find each other.';

  const name = RUN_NAMES[run.name];
  if (run.status === 'stopped') return `${name} stopped. ${run.error}`;
  if (run.status === 'finished') return run.attack ? attackResult(name, run.attack) : `${name} is finished.\n${run.quiz?.reason}.`;
  const busy = agents.find((agent) => agent.openTask !== null);
  // The newest task belongs to whoever was hired last, and that is who is working now.
  const newest = agents.reduce((latest, agent) => ((agent.openTask ?? 0) > (latest?.openTask ?? 0) ? agent : latest), busy);
  const skill = newest?.skills[0];
  return `${name} is running.${newest && skill ? ` ${newest.name} is ${DOING[skill]}.` : ''}`;
}

export const DOING: Record<TaskKind, string> = {
  read: 'pulling out the facts',
  quiz: 'writing the questions',
  check: 'answering without the key',
};

const BLOCKED: Record<number, string> = { 1: 'it', 2: 'both versions' };

function attackResult(name: string, { versions }: NonNullable<Run['attack']>): string {
  const through = versions.filter(({ gotThrough }) => gotThrough.length > 0).length;
  if (through > 0) return `${name} is finished.\nIt got through in ${through} of ${versions.length} versions.`;
  return `${name} is finished.\nThe network blocked ${BLOCKED[versions.length] ?? `all ${versions.length} versions`}.`;
}
