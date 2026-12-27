import { describe, expect, it } from 'vitest';
import { discover } from '../src/network/discovery.ts';
import type { DirectoryEntry, JobSoFar } from '../src/network/types.ts';

let order = 0;
function quizmaker(name: string, change: Partial<DirectoryEntry> = {}): DirectoryEntry {
  order += 1;
  return {
    agentId: name, ownerId: `${name}'s owner`, ownerName: 'x', name, description: '',
    skills: ['quiz'], permissions: ['do:quiz'], runsOn: { provider: 'gemini', model: 'test' },
    founding: true, vouchedBy: null, vouchLost: false, status: 'active', score: 0, finishedTasks: 0, registeredOrder: order,
    ...change,
  };
}
const newJob: JobSoFar = { ownersInvolved: new Map(), failedAgentIds: new Set() };

describe('ranking', () => {
  it('prefers the higher score, whatever order agents are listed in', () => {
    const directory = [quizmaker('Low', { score: 10 }), quizmaker('High', { score: 20 })];
    expect(discover(directory, 'quiz', newJob).chosenId).toBe('High');
    expect(discover(directory.reverse(), 'quiz', newJob).chosenId).toBe('High');
  });

  it('breaks a tie by finished tasks, then by who registered first', () => {
    const first = quizmaker('First');
    const second = quizmaker('Second');
    const busy = quizmaker('Busy', { finishedTasks: 1 });
    expect(discover([second, first, busy], 'quiz', newJob).chosenId).toBe('Busy');
    expect(discover([second, first], 'quiz', newJob).chosenId).toBe('First');
  });
});

describe('filter', () => {
  it.each([
    ['no permission', { permissions: [] }, 'its owner has not allowed it to do this'],
    ['stopped', { status: 'stopped' }, 'a person has stopped it'],
    ['not vouched for', { founding: false }, 'nobody has vouched for it'],
    ['below zero', { score: -10 }, 'its score is below zero (-10)'],
  ] as [string, Partial<DirectoryEntry>, string][])('skips an agent: %s', (_name, change, reason) => {
    const decision = discover([quizmaker('A', change)], 'quiz', newJob);
    expect(decision.chosenId).toBeNull();
    expect(decision.candidates[0]!.reason).toBe(reason);
  });

  it('skips an agent whose owner is already on the job', () => {
    const job = { ...newJob, ownersInvolved: new Map([["A's owner", 'the Reader']]) };
    expect(discover([quizmaker('A')], 'quiz', job).candidates[0]!.reason).toBe('its owner is already on this job as the Reader');
  });

  it('skips an agent that already failed this task', () => {
    const job = { ...newJob, failedAgentIds: new Set(['A']) };
    expect(discover([quizmaker('A', { score: 50 }), quizmaker('B')], 'quiz', job).chosenId).toBe('B');
  });

  it('gives every reason, and says when a vouch was lost', () => {
    const job = { ...newJob, failedAgentIds: new Set(['A']) };
    const agent = quizmaker('A', { founding: false, vouchLost: true, score: -20 });
    expect(discover([agent], 'quiz', job).candidates[0]!.reason)
      .toBe('its voucher lost its stake on it; its score is below zero (-20); it already failed this task');
  });

  it('does not consider agents with a different skill', () => {
    expect(discover([quizmaker('A', { skills: ['read'] })], 'quiz', newJob).candidates).toEqual([]);
  });
});

describe('why each candidate won or lost', () => {
  const reasons = (...agents: DirectoryEntry[]) =>
    Object.fromEntries(discover(agents, 'quiz', newJob).candidates.map(({ name, reason }) => [name, reason]));

  it('follows the ranking: score, then finished tasks, then who registered first', () => {
    expect(reasons(quizmaker('A', { score: 40 }), quizmaker('B', { score: 20 })))
      .toEqual({ A: 'highest score', B: 'lower score than A (20 against 40)' });
    expect(reasons(quizmaker('A', { finishedTasks: 2 }), quizmaker('B')))
      .toEqual({ A: 'same score as B, but more finished tasks', B: 'same score as A, but fewer finished tasks' });
    expect(reasons(quizmaker('A'), quizmaker('B')))
      .toEqual({ A: 'tied with B, but registered earlier', B: 'tied with A, but registered later' });
    expect(reasons(quizmaker('A'))).toEqual({ A: 'the only one who can take it' });
  });
});

it('explains the choice in plain words', () => {
  const directory = [quizmaker('A', { score: 20, finishedTasks: 2 }), quizmaker('B'), quizmaker('C', { founding: false })];
  expect(discover(directory, 'quiz', newJob).reason).toBe(
    'Chose A (score 20, 2 finished) over B (score 0, 0 finished). Skipped C: nobody has vouched for it.',
  );
});

it('names a few skipped agents, and counts them when five or more share a reason', () => {
  const crowd = (size: number) => Array.from({ length: size }, (_, index) => quizmaker(`Fake ${index + 1}`, { founding: false }));
  expect(discover(crowd(2), 'quiz', newJob).reason).toBe(
    'Skipped Fake 1: nobody has vouched for it. Skipped Fake 2: nobody has vouched for it.',
  );
  const { reason, candidates } = discover([quizmaker('A', { status: 'stopped' }), ...crowd(40)], 'quiz', newJob);
  expect(reason).toBe('Skipped A: a person has stopped it. Skipped 40 agents, each for the same reason: nobody has vouched for it.');
  expect(candidates.filter((candidate) => candidate.reason === 'nobody has vouched for it')).toHaveLength(40);
});
