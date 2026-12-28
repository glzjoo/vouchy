import { Avatar } from '@plop-ui/react';
import type { AgentView, DashboardState } from '../src/stage.ts';
import type { TaskKind } from '../src/network/types.ts';
import { DOING, type Act } from './Controls.tsx';
import { Dialog } from './Dialog.tsx';

// In the order the work moves: the Quizmaker hires a Reader, and the Reader hires a Checker.
const ROLES: { kind: TaskKind; title: string; hiredBy: string }[] = [
  { kind: 'quiz', title: 'Quizmakers', hiredBy: 'hired by Ana' },
  { kind: 'read', title: 'Readers', hiredBy: 'hired by Quizmaker' },
  { kind: 'check', title: 'Checkers', hiredBy: 'hired by Reader' },
];
/** The fake reviews attack registers 40 accounts. New accounts fill up to three rows, and the rest are counted. */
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
        const withSkill = state.agents.filter((agent) => agent.skills.includes(kind));
        const known = withSkill.filter(hasRecord);
        const agents = [...known, ...withSkill.filter((agent) => !hasRecord(agent))];
        const hire = state.hires.find((latest) => latest.kind === kind);
        const rows = Math.max(ROWS, known.length);
        const hidden = agents.length - rows;
        return (
          <div key={kind} className="counter">
            <div className="counter-title">
              <h2 className="lettering">{title}</h2>
              <p className="detail">{hiredBy}</p>
            </div>
            <ul>
              {agents.slice(0, rows).map((agent) => (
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
            {(hire || hidden > 0) && (
              <div className="counter-reason">
                {hidden > 0 && <p>and {hidden} more new accounts</p>}
                {hire && <p><strong>Why:</strong> {hire.reason}</p>}
              </div>
            )}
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
  const doing = agent.skills[0] ? DOING[agent.skills[0]] : 'working';
  const command = stopped ? 'Resume' : 'Stop';
  const change = showChange ? score - scoreBefore : 0;
  return (
    <li className={`agent ${hired ? 'agent-hired' : ''} ${working ? 'agent-working' : ''} ${stopped ? 'agent-stopped' : ''}`}>
      <Face name={name} />
      {hired && <span className="hired-tick"><span aria-hidden="true">{'\u2713'}</span><span className="sr-only">Chosen for this job</span></span>}
      <div className="agent-line">
        <button className="agent-name" onClick={() => open(agentId)}>{name}</button>
        {change !== 0 && <strong className={`agent-change ${change > 0 ? 'text-signed' : 'text-refused'}`}>{signed(change)}</strong>}
        <span className="score">{points(score)}<span className="sr-only"> points</span></span>
      </div>
      <div className="agent-line">
        <p className="agent-state">{stopped ? 'Stopped' : working ? doing : trustOf(agent)}</p>
        {/* The full name, "Stop Reader", is there for screen readers and for tests. */}
        <button className="button-small" onClick={() => act(`agents/${agentId}/${command.toLowerCase()}`)}>
          {command}<span className="sr-only"> {name}</span>
        </button>
      </div>
    </li>
  );
}

/**
 * A doodle drawn from the name. It is decoration: only the ID and the signature prove who an agent is.
 * PlopUI picks the face from the text it gets. With ", Vouchy" added, Reader and Reader B stop looking alike.
 */
export function Face({ name, size = 'sm' }: { name: string; size?: 'sm' | 'lg' }) {
  return <div className="face" aria-hidden="true"><Avatar name={`${name}, Vouchy`} size={size} /></div>;
}

/** Agents with a voucher or any history go first and are never hidden, because they may be able to get work. */
function hasRecord({ founding, vouchedBy, vouchLost, events }: AgentView): boolean {
  return founding || vouchedBy !== null || vouchLost || events.length > 0;
}

function trustOf({ founding, vouchedBy, vouchLost }: AgentView): string {
  if (founding) return 'Founding member';
  if (vouchedBy) return `Vouched by ${vouchedBy}`;
  return vouchLost ? 'Voucher lost points' : 'No voucher';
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
      <div className="profile">
        <Face name={agent.name} size="lg" />
        <p>{agent.description}</p>
      </div>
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
