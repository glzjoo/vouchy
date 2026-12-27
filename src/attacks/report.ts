import type { Agent } from '../agents/agent.ts';
import type { Turncoat } from '../agents/turncoat.ts';
import type { Mode } from '../llm/client.ts';
import type { Network, ReputationEvent, Result } from '../network/types.ts';
import type { Seeded } from '../seed.ts';

// The shared before-and-after format. It reports what happened. It doesn't assume the attack failed.

/** What an attack gets to work with. The database is not included. */
export interface AttackSetup extends Seeded {
  network: Network;
  /** A person's controls. Only used to set the scene, never by the attacker. */
  stop(agentId: string): void;
  resume(agentId: string): void;
  /** Makes one of the starting agents turn bad. It keeps its own key, which the attack never sees. */
  turnBad(agentName: string, badOutput: object): Turncoat;
}

export interface Report {
  title: string;
  mode: Mode;
  versions: Version[];
}

export interface Version {
  title: string;
  /** What was already true before the attack started. */
  scene: string[];
  attempts: Attempt[];
  scores: ScoreChange[];
  /** What happened next, and anything a reader should know about the result. */
  notes: string[];
}

/** One thing the bad agent tried, and every answer it got. */
export interface Attempt {
  action: string;
  answers: Answer[];
}

interface Answer {
  succeeded: boolean;
  reason: string;
}

export function answer({ accepted, reason }: Result): Answer {
  return { succeeded: accepted, reason };
}

type Role = 'attacker' | 'victim' | 'voucher' | 'replacement';

export interface ScoreChange {
  name: string;
  role: Role;
  before: number;
  after: number;
  /** The events that explain the difference. */
  events: ReputationEvent[];
}

/** Call it before the attack. Call what it returns after the attack, to get the changes. */
export function watchScores(network: Network, people: [Agent, Role][]): () => ScoreChange[] {
  const earlier = people.map(([agent]) => network.history(agent.id));
  return () =>
    people.map(([agent, role], index) => {
      const history = network.history(agent.id);
      const old = earlier[index] ?? [];
      return { name: agent.name, role, before: total(old), after: total(history), events: history.slice(old.length) };
    });
}

function total(events: ReputationEvent[]): number {
  return events.reduce((sum, event) => sum + event.points, 0);
}

/** An attack got through if anything it tried worked, if the attacker gained, or if the victim lost. */
export function whatGotThrough({ attempts, scores }: Pick<Version, 'attempts' | 'scores'>): string[] {
  const worked = attempts.flatMap(({ action, answers }) => {
    const count = answers.filter((answer) => answer.succeeded).length;
    return count > 0 ? [`${count} of ${answers.length} worked: ${action}`] : [];
  });
  const moved = scores.flatMap(({ name, role, before, after }) => {
    if (role === 'attacker' && after > before) return [`${name} gained ${after - before} points`];
    if (role === 'victim' && after < before) return [`${name} lost ${before - after} points`];
    return [];
  });
  return [...worked, ...moved];
}

export function formatReport({ title, mode, versions }: Report): string {
  const heading = `=== Attack: ${title} ===\nMode: ${mode.toUpperCase()}${mode === 'replay' ? ' (recorded answers, no API key)' : ''}`;
  return `${[heading, ...versions.map(formatVersion)].join('\n\n')}\n`;
}

function formatVersion(version: Version): string {
  const gotThrough = whatGotThrough(version);
  return [
    `--- ${version.title} ---`,
    section('Before the attack', version.scene),
    section('What the bad agent tried, and how the network responded', version.attempts.map(formatAttempt)),
    section('Reputation, before -> after', version.scores.map(formatScore)),
    gotThrough.length === 0 ? 'RESULT: BLOCKED' : section('RESULT: GOT THROUGH', gotThrough),
    section('Notes', version.notes),
  ].join('\n\n');
}

function section(heading: string, lines: string[]): string {
  return [heading, ...lines.map((line) => `  - ${line}`)].join('\n');
}

function formatAttempt({ action, answers }: Attempt): string {
  const lines = [true, false].flatMap((succeeded) => {
    const group = answers.filter((answer) => answer.succeeded === succeeded);
    if (group.length === 0) return [];
    const label = succeeded ? 'WORKED' : 'REFUSED';
    const count = answers.length > 1 ? ` ${group.length} of ${answers.length}. First answer` : '';
    return [`      ${label}${count}: ${group[0]?.reason}`];
  });
  return [action, ...lines].join('\n');
}

function formatScore({ name, role, before, after, events }: ScoreChange): string {
  const reasons = events.map(({ points, reason }) => `      ${points > 0 ? '+' : ''}${points}: ${reason}`);
  return [`${name} (${role}): ${before} -> ${after}`, ...reasons].join('\n');
}
