import type { AgentView, DashboardState } from '../src/stage.ts';
import type { TaskKind } from '../src/network/types.ts';
import type { Act } from './Controls.tsx';
import { Dialog } from './Dialog.tsx';

// In the order the work moves: the Quizmaker hires a Reader, and the Reader hires a Checker.
const ROLES: { kind: TaskKind; title: string; hiredBy: string }[] = [
  { kind: 'quiz', title: 'Quizmakers', hiredBy: 'hired by Ana' },
  { kind: 'read', title: 'Readers', hiredBy: 'hired by the Quizmaker' },
  { kind: 'check', title: 'Checkers', hiredBy: 'hired by the Reader' },
];
/** The fake reviews attack registers 40 accounts. Three rows fit, and the rest are counted. */
const ROWS = 3;

interface Props {
  state: DashboardState;
  act: Act;
  open: (agentId: string) => void;
}

export function Agents({ state, act, open }: Props) {
  return (
    <section className="counters" aria-label="Agents">
      {ROLES.map(({ kind, title, hiredBy }) => {
        const agents = state.agents.filter((agent) => agent.skills.includes(kind));
        const hire = state.hires.find((latest) => latest.kind === kind);
        const hidden = agents.length - ROWS;
        return (
          <div key={kind} className="counter">
            <h2 className="counter-title">
              {title} <span className="counter-note">{hiredBy}</span>
            </h2>
            <ul>
              {agents.slice(0, ROWS).map((agent) => (
                <AgentRow
                  key={agent.agentId}
                  agent={agent}
                  hired={agent.agentId === hire?.chosenId}
                  showChange={state.run?.name === 'task'}
                  act={act}
                  open={open}
                />
              ))}
            </ul>
            {hire && agents.length < ROWS && <p className="counter-reason"><strong>Why:</strong> {hire.reason}</p>}
            {hidden > 0 && <p className="counter-more">and {hidden} more new accounts</p>}
          </div>
        );
      })}
    </section>
  );
}

interface RowProps extends Omit<Props, 'state'> {
  agent: AgentView;
  hired: boolean;
  /** Off during an attack, which has its own table of scores before and after. */
  showChange: boolean;
}

function AgentRow({ agent, hired, showChange, act, open }: RowProps) {
  const { agentId, name, status, score, scoreBefore, openTask } = agent;
  const stopped = status === 'stopped';
  const working = openTask !== null;
  const command = stopped ? 'Resume' : 'Stop';
  const change = showChange ? score - scoreBefore : 0;
  return (
    <li className={`agent ${working ? 'agent-working' : ''} ${stopped ? 'agent-stopped' : ''}`}>
      <div className="agent-score">
        <span className="score">{points(score)}</span>
        <span className="sr-only"> points</span>
        {change !== 0 && <span className={change > 0 ? 'text-signed' : 'text-refused'}>{signed(change)}</span>}
      </div>
      <div className="min-w-0">
        <button className="agent-name" onClick={() => open(agentId)}>{name}</button>
        <p className="agent-line">
          {stopped ? 'Stopped by a person' : working ? `Working on task ${openTask}` : hired ? 'Chosen for this job' : trustOf(agent)}
        </p>
        <button className="button-small" onClick={() => act(`agents/${agentId}/${command.toLowerCase()}`)}>
          {command} {name}
        </button>
      </div>
    </li>
  );
}

function trustOf({ founding, vouchedBy, vouchLost }: AgentView): string {
  if (founding) return 'Founding member';
  if (vouchedBy) return `${vouchedBy} vouches for it`;
  return vouchLost ? 'Its voucher lost points' : 'Nobody vouches for it';
}

/** A real minus sign, which is easier to see than a hyphen. */
export function points(score: number): string {
  return score < 0 ? `\u2212${Math.abs(score)}` : String(score);
}

export function signed(change: number): string {
  return change > 0 ? `+${change}` : points(change);
}

export function AgentDetails({ agent, close }: { agent: AgentView; close: () => void }) {
  const facts = [
    ['Owner', agent.ownerName],
    ['Allowed to', agent.permissions.map((permission) => PERMISSIONS[permission] ?? permission).join(', ')],
    ['Trusted because', trustOf(agent)],
    ['Runs on', `${agent.runsOn.model} from ${agent.runsOn.provider === 'groq' ? 'Groq' : 'Google Gemini'}`],
    ['Finished tasks', agent.finishedTasks],
    ['ID', agent.agentId.slice(0, 16)],
  ];
  return (
    <Dialog title={agent.name} close={close}>
      <p>{agent.description}</p>
      <dl className="facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="dialog-heading">Why the score is {points(agent.score)}</h3>
      {agent.events.length === 0 && <p>Nothing has changed it yet. Everyone starts at 0.</p>}
      <ol className="ledger">
        {agent.events.toReversed().map((event, index) => (
          <li key={agent.events.length - index}>
            <strong className={event.points > 0 ? 'text-signed' : 'text-refused'}>{signed(event.points)}</strong>
            <span>{event.taskId ? `Task ${event.taskId}: ` : ''}{event.reason}</span>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}

const PERMISSIONS: Record<string, string> = {
  'do:quiz': 'write quizzes',
  'do:read': 'read sources',
  'do:check': 'check quizzes',
  'hire:quiz': 'hire a Quizmaker',
  'hire:read': 'hire a Reader',
  'hire:check': 'hire a Checker',
};
