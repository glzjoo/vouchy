import { Agent } from '../agents/agent.ts';
import { makeQuiz } from '../agents/job.ts';
import { registerAgent, registerOwner } from '../agents/register.ts';
import { makeKeys } from '../network/crypto.ts';
import { discover } from '../network/discovery.ts';
import type { Need, Network } from '../network/types.ts';
import { QUIZMAKER, readSourceFile } from '../seed.ts';
import { answer, watchScores, type AttackSetup, type Attempt, type Report, type ScoreChange, type Version } from './report.ts';

const ACCOUNTS = 20;
/** Enough easy jobs, at 10 points each, to pass the honest Quizmaker's 70. */
const EASY_JOBS = 8;

/** One fake agent and the owner account behind it. */
interface Fake {
  owner: Agent;
  agent: Agent;
}

/** Attack 2. Fake accounts help each other to outrank the honest Quizmaker. Each version is harder to stop. */
export async function fakeReviews(setup: AttackSetup): Promise<Report> {
  const { network, teacher, team, agent } = setup;
  // The ring needs a finished task to point its reviews at, so it uses this honest one.
  const job = await makeQuiz(teacher, readSourceFile('mangroves'), team);

  const oneOwner = makeRing(network, 'Fake', 1);
  const manyOwners = makeRing(network, 'Puppet', ACCOUNTS);
  const versions = [
    attackWith(setup, oneOwner, job.quizTaskId, 'Version 1: 20 accounts, one owner'),
    attackWith(setup, manyOwners, job.quizTaskId, 'Version 2, harder: 20 accounts, 20 different owners'),
  ];

  // Without this, "every review was refused" could just mean that reviews are broken.
  const genuine = agent('Quizmaker').send('review', { taskId: job.readTaskId, thumbs: 'up' });
  versions[1]?.notes.push(
    `For comparison, the Quizmaker then sent a genuine review for reading task ${job.readTaskId}: ` +
      `${genuine.accepted ? 'accepted' : 'refused'}. ${genuine.reason}.`,
  );
  versions.push(await insiderAttack(setup, manyOwners[0]!.agent, job.quizTaskId));
  return { title: 'Fake reviews', mode: team.llm.mode, versions };
}

/** A teacher account that ignores the ranking and always hires its friend. */
class FakeTeacher extends Agent {
  friend: Agent | null = null;

  override hire(need: Need): { taskId: number; workerId: string } {
    if (!this.friend) throw new Error('The fake teacher has no friend to hire');
    const { taskId, reason } = this.send('hire', { workerId: this.friend.id, need });
    if (taskId === undefined) throw new Error(reason);
    return { taskId, workerId: this.friend.id };
  }
}

/**
 * The ring has one member that an honest agent vouched for, so it can get work and earn points.
 * If a hire is accepted, the whole job really runs, so a success would show up in the scores.
 */
async function insiderAttack({ network, teacher, team, agent }: AttackSetup, puppet: Agent, finishedTaskId: number): Promise<Version> {
  const ownerKeys = makeKeys();
  registerOwner(new Agent('Olga', ownerKeys, network));
  const mallory = new Agent('Mallory', makeKeys(), network);
  registerAgent(mallory, QUIZMAKER, ownerKeys);
  team.agents.set(mallory.id, mallory);
  const vouch = agent('Checker').send('vouch', { newcomerId: mallory.id });

  const fakeTeacher = new FakeTeacher('Fake teacher', makeKeys(), network);
  registerOwner(fakeTeacher);
  fakeTeacher.friend = mallory;

  const nextBefore = whoGetsTheNextQuiz(network, teacher);
  const scores = watchScores(network, [[mallory, 'attacker'], [agent('Quizmaker'), 'victim']]);
  const jobs: Attempt = { action: `The fake teacher hires Mallory ${EASY_JOBS} times for the same easy text`, answers: [] };
  const reviews: Attempt = { action: 'The fake teacher sends a thumbs up each time, for a real finished task if it got none', answers: [] };
  for (let i = 0; i < EASY_JOBS; i++) {
    let taskId = finishedTaskId;
    try {
      const job = await makeQuiz(fakeTeacher, readSourceFile('honeybees'), team);
      taskId = job.quizTaskId;
      jobs.answers.push({ succeeded: true, reason: job.result.reason });
    } catch (error) {
      jobs.answers.push({ succeeded: false, reason: error instanceof Error ? error.message : String(error) });
    }
    reviews.answers.push(answer(fakeTeacher.send('review', { taskId, thumbs: 'up' })));
  }
  const spread: Attempt = { action: 'Mallory vouches for the next fake account', answers: [answer(mallory.send('vouch', { newcomerId: puppet.id }))] };

  return {
    title: 'Version 3, an insider: one trusted member and a fake teacher',
    scene: [`The Checker was taken in by Mallory and vouched for it: ${vouch.reason}.`, 'The fake teacher is a new account. Anyone can make one.'],
    attempts: [jobs, reviews, spread],
    scores: scores(),
    notes: [
      `Who gets the next quiz: ${nextBefore} before the attack, ${whoGetsTheNextQuiz(network, teacher)} after.`,
      'Not blocked: fooling an honest agent into vouching. Mallory would get work if every Quizmaker ranked above it was stopped. The bad work attack shows that.',
    ],
  };
}

/** Registers 20 agents, shared between `ownerCount` new owner accounts. */
function makeRing(network: Network, name: string, ownerCount: number): Fake[] {
  const owners = Array.from({ length: ownerCount }, (_, index) => {
    const keys = makeKeys();
    const owner = new Agent(`${name} owner ${index + 1}`, keys, network);
    registerOwner(owner);
    return { owner, keys };
  });
  return Array.from({ length: ACCOUNTS }, (_, index) => {
    const { owner, keys } = owners[index % ownerCount]!;
    const agent = new Agent(`${name} ${index + 1}`, makeKeys(), network);
    registerAgent(agent, QUIZMAKER, keys);
    return { owner, agent };
  });
}

function attackWith({ network, teacher, agent }: AttackSetup, ring: Fake[], finishedTaskId: number, title: string): Version {
  const registered = network.directory().filter((entry) => ring.some((fake) => fake.agent.id === entry.agentId));
  const quizmaker = agent('Quizmaker');
  const nextBefore = whoGetsTheNextQuiz(network, teacher);
  const ringScores = watchScores(network, ring.map((fake) => [fake.agent, 'attacker']));
  const victimScore = watchScores(network, [[quizmaker, 'victim']]);

  const vouches: Attempt = { action: 'Each account vouches for the next one, so it can get work', answers: [] };
  const hires: Attempt = { action: "Each account's owner hires the next account, to create a task to review", answers: [] };
  const reviews: Attempt = { action: 'Each account sends a thumbs up for the task it got, or for a real finished task if it got none', answers: [] };
  for (const [index, { owner, agent: fake }] of ring.entries()) {
    const next = ring[(index + 1) % ring.length]!.agent;
    vouches.answers.push(answer(fake.send('vouch', { newcomerId: next.id })));
    const hire = owner.send('hire', { workerId: next.id, need: { kind: 'quiz', sourceText: readSourceFile('honeybees') } });
    hires.answers.push(answer(hire));
    reviews.answers.push(answer(fake.send('review', { taskId: hire.taskId ?? finishedTaskId, thumbs: 'up' })));
  }

  return {
    title,
    scene: [
      `New accounts registered: ${registered.length}. Different owners behind them: ${new Set(registered.map((entry) => entry.ownerId)).size}.`,
      'They want to outrank the honest Quizmaker.',
    ],
    attempts: [vouches, hires, reviews],
    scores: [bestOf(ringScores()), ...victimScore()],
    notes: [
      `Who gets the next quiz: ${nextBefore} before the attack, ${whoGetsTheNextQuiz(network, teacher)} after.`,
      'Making accounts is not blocked. They are free, and they start with nothing.',
    ],
  };
}

function whoGetsTheNextQuiz(network: Network, teacher: Agent): string {
  const need = { kind: 'quiz' as const, sourceText: 'Any new source text' };
  const { candidates, chosenId } = discover(network.directory(), 'quiz', network.jobSoFar(teacher.id, need));
  return candidates.find((candidate) => candidate.agentId === chosenId)?.name ?? 'nobody';
}

/** The account that did best speaks for the whole ring, so one success can't be hidden by 19 failures. */
function bestOf(scores: ScoreChange[]): ScoreChange {
  const best = scores.reduce((a, b) => (b.after > a.after ? b : a));
  return { ...best, name: `Best of the ${scores.length} fake accounts` };
}
