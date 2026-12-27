import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Agent } from './agents/agent.ts';
import { makeQuiz, type Team } from './agents/job.ts';
import { registerAgent, registerOwner, type ProfileDetails } from './agents/register.ts';
import { Turncoat } from './agents/turncoat.ts';
import { MODELS } from './llm/config.ts';
import type { Result } from './network/types.ts';
import type { World } from './network/world.ts';

// The starting state. Every name here is made up.

export const SOURCES = ['honeybees', 'volcanoes', 'mangroves'];

interface AgentPlan extends ProfileDetails {
  name: string;
  owner: string;
  founding: boolean;
}

const READER = { description: 'Pulls facts from a text, each with an exact quote', skills: ['read'], permissions: ['do:read', 'hire:check'], runsOn: MODELS.Reader } satisfies ProfileDetails;
export const QUIZMAKER = { description: 'Writes 5 multiple-choice questions from facts', skills: ['quiz'], permissions: ['do:quiz', 'hire:read'], runsOn: MODELS.Quizmaker } satisfies ProfileDetails;
const CHECKER = { description: 'Answers a quiz without seeing the key', skills: ['check'], permissions: ['do:check'], runsOn: MODELS.Checker } satisfies ProfileDetails;

const AGENTS: AgentPlan[] = [
  { name: 'Reader', owner: 'Ben', founding: true, ...READER },
  { name: 'Quizmaker', owner: 'Carla', founding: true, ...QUIZMAKER },
  { name: 'Checker', owner: 'Dan', founding: true, ...CHECKER },
  // One spare for each role, so there is a real choice to explain.
  { name: 'Quizmaker B', owner: 'Ella', founding: false, ...QUIZMAKER, runsOn: MODELS['Quizmaker B'] },
  { name: 'Reader B', owner: 'Finn', founding: false, ...READER, runsOn: MODELS['Reader B'] },
  { name: 'Checker B', owner: 'Gail', founding: false, ...CHECKER, runsOn: MODELS['Checker B'] },
];

/** The teachers whose jobs earn points from the start. Ben and Dan asked for some of the past quizzes. */
const TRUSTED_TEACHERS = ['Ana', 'Ben', 'Dan'];

export interface Seeded {
  teacher: Agent;
  team: Team;
  /** Finds one of the starting agents by name. */
  agent(name: string): Agent;
  /** Finds one of the owners by name. An owner can ask for a quiz too. */
  owner(name: string): Agent;
}

/** Registers the made-up owners and agents. Every one goes through the signed door. */
export function registerEveryone(world: World): Seeded {
  const owners = new Map<string, Agent>();
  const newOwner = (name: string) => {
    const owner = new Agent(name, world.keysFor(`owner ${name}`), world.network);
    mustBeAccepted(registerOwner(owner));
    if (TRUSTED_TEACHERS.includes(name)) world.markTrustedTeacher(owner.id);
    owners.set(name, owner);
    return owner;
  };
  const teacher = newOwner('Ana');

  const agents = new Map<string, Agent>();
  for (const { name, owner, founding, ...details } of AGENTS) {
    newOwner(owner);
    const agent = new Agent(name, world.keysFor(`agent ${name}`), world.network);
    mustBeAccepted(registerAgent(agent, details, world.keysFor(`owner ${owner}`)));
    if (founding) world.markFounding(agent.id);
    agents.set(agent.id, agent);
  }

  const mustFind = (found: Agent | undefined, name: string) => {
    if (!found) throw new Error(`${name} is not in the starting state`);
    return found;
  };
  return {
    teacher,
    team: { llm: world.llm, agents },
    agent: (name) => mustFind([...agents.values()].find((agent) => agent.name === name), name),
    owner: (name) => mustFind(owners.get(name), name),
  };
}

/**
 * The past work behind the starting scores. Every point is earned by a real quiz that code checked.
 * An agent is skipped when its owner is on the job, so a quiz for Ben goes to Reader B, not to Ben's
 * own Reader, and a quiz for Dan goes to Checker B.
 */
export async function runPastQuizzes({ teacher, owner, team, agent }: Seeded): Promise<void> {
  await makeQuiz(teacher, readSourceFile('honeybees'), team);
  await makeQuiz(teacher, readSourceFile('volcanoes'), team);

  // The main agents have now earned enough to stake 15 points each on a spare.
  for (const [voucher, newcomer] of [['Reader', 'Quizmaker B'], ['Quizmaker', 'Reader B'], ['Checker', 'Checker B']] as const) {
    mustBeAccepted(agent(voucher).send('vouch', { newcomerId: agent(newcomer).id }));
  }

  for (const source of SOURCES) await makeQuiz(owner('Ben'), readSourceFile(source), team);
  await makeQuiz(owner('Dan'), readSourceFile('honeybees'), team);
}

/** Five invented quotes. This is scripted. No model wrote it. */
const BAD_FACTS = {
  facts: [
    'Mangroves were first planted in 1850.',
    'A mangrove can grow to 90 metres.',
    'Mangrove flowers are always blue.',
    'Monkeys plant most new mangroves.',
    'Mangrove roots are made into sugar.',
  ].map((quote) => ({ fact: quote, quote })),
};

/** Makes one of the starting agents hand in `badOutput` from now on. It is the same agent with the same key. */
export function turnBad(world: World, { team, agent }: Seeded, name: string, badOutput: object): Turncoat {
  const turncoat = new Turncoat(name, world.keysFor(`agent ${name}`), world.network);
  turncoat.badOutput = JSON.stringify(badOutput);
  team.agents.set(agent(name).id, turncoat);
  return turncoat;
}

/** Ana asks for a quiz, but this time Reader B hands in invented quotes. Returns the task it failed, too. */
export async function quizWithBadReader(world: World, seeded: Seeded, sourceText: string) {
  const readerB = turnBad(world, seeded, 'Reader B', BAD_FACTS);
  const job = await makeQuiz(seeded.teacher, sourceText, seeded.team);
  if (!readerB.badDelivery) throw new Error('Reader B was not chosen, so nothing went wrong');
  return { job, badTaskId: readerB.badDelivery.taskId };
}

export function readSourceFile(name: string): string {
  return readFileSync(join(import.meta.dirname, `../sources/${name}.txt`), 'utf8').trim();
}

function mustBeAccepted({ accepted, reason }: Result): void {
  if (!accepted) throw new Error(`The network refused a starting message: ${reason}`);
}
