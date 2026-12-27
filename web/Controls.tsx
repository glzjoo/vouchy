import { Button, WordSticker, type ButtonVariant } from '@plop-ui/react';
import type { DashboardState } from '../src/stage.ts';
import { startTour } from './tour.ts';

export type Act = (path: string) => Promise<void>;

export const RUN_NAMES = {
  task: 'The quiz task',
  impersonation: 'The impersonation attack',
  'fake-reviews': 'The fake reviews attack',
  'bad-work': 'The bad work attack',
};

export function Header({ mode, act }: { mode: DashboardState['mode']; act: Act }) {
  return (
    <header className="masthead">
      <h1><WordSticker size={36} tilt={-2}>Vouchy</WordSticker></h1>
      <p className="mode">
        <strong>{mode === 'replay' ? 'Replay mode' : 'Live mode'}</strong>
        {mode === 'replay' ? ': recorded AI answers, no API key' : ': calling the AI models now'}
      </p>
      <Button size="sm" tilt={0} variant="periwinkle" onClick={(event) => startTour(event.currentTarget)}>Show me around</Button>
      <div className="stop-controls">
        <Button size="sm" tilt={0} variant="tomato" onClick={() => act('stop-all')}>Stop all agents</Button>
        <Button size="sm" tilt={0} variant="plain" onClick={() => act('reset')}>Reset demo</Button>
      </div>
    </header>
  );
}

export function TaskBar({ state, problem, act }: { state: DashboardState; problem: string | null; act: Act }) {
  const running = state.run?.status === 'running';
  return (
    <section className="taskbar" aria-label="Task">
      <RunButton label="Start task" path="start" running={running} act={act} variant="ink" />
      <p role="status" className={problem ? 'text-refused' : ''}>{problem ?? describe(state)}</p>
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

/** One or two sentences on what is happening right now. */
function describe({ run, agents }: DashboardState): string {
  const allStopped = agents.every((agent) => agent.status === 'stopped');
  if (!run && allStopped) return 'Every agent is stopped. Resume the ones you need, or press Reset demo.';
  if (!run) return 'Ana, a made-up teacher, needs a 5-question quiz about mangroves. Start the task and the agents find each other.';

  const name = RUN_NAMES[run.name];
  if (run.status === 'stopped') return `${name} stopped. ${run.error}`;
  if (run.status === 'finished') return run.quiz ? `${name} is finished: ${run.quiz.reason}.` : `${name} is finished. See the result below.`;
  const busy = agents.find((agent) => agent.openTask !== null);
  // The newest task belongs to whoever was hired last, and that is who is working now.
  const newest = agents.reduce((latest, agent) => ((agent.openTask ?? 0) > (latest?.openTask ?? 0) ? agent : latest), busy);
  return `${name} is running.${newest ? ` ${newest.name} is working on task ${newest.openTask}.` : ''}`;
}
