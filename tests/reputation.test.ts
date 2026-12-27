import { describe, expect, it } from 'vitest';
import { Agent } from '../src/agents/agent.ts';
import { makeQuiz, type QuizJob } from '../src/agents/job.ts';
import { registerAgent, registerOwner } from '../src/agents/register.ts';
import { makeKeys } from '../src/network/crypto.ts';
import { FAILED_CHECK, MOST_REVIEW_POINTS, PASSED_CHECK, reviewWeight } from '../src/network/reputation.ts';
import { QUIZMAKER } from '../src/seed.ts';
import { countRows, madeWith, SOURCE, startWorld, type TestWorld } from './helpers.ts';

const scoreOf = (test: TestWorld, agent: Agent) => test.world.network.directory().find((entry) => entry.agentId === agent.id)!.score;
const vouchedBy = (test: TestWorld, agent: Agent) => test.world.network.directory().find((entry) => entry.agentId === agent.id)!.vouchedBy;
const vouch = (voucher: Agent, newcomer: Agent) => voucher.send('vouch', { newcomerId: newcomer.id });

/** Runs `quizzes` honest quizzes. The three main agents earn 10 points for each. */
async function worldAfter(quizzes: number): Promise<{ test: TestWorld; jobs: QuizJob[] }> {
  const test = startWorld();
  const jobs: QuizJob[] = [];
  for (let i = 0; i < quizzes; i++) jobs.push(await makeQuiz(test.teacher, SOURCE, test.team));
  return { test, jobs };
}

/** Takes a quiz task and hands in rubbish. */
function failAQuiz({ teacher }: TestWorld, worker: Agent, sourceText = `${SOURCE} Another source.`): void {
  const { taskId } = teacher.send('hire', { workerId: worker.id, need: { kind: 'quiz', sourceText } });
  worker.accept(taskId!);
  expect(worker.send('deliver', { taskId: taskId!, output: '{}', madeWith }).check?.verdict).toBe('failed');
}

function newAgent(test: TestWorld, name: string): Agent {
  const ownerKeys = makeKeys();
  const agent = new Agent(name, makeKeys(), test.world.network);
  registerOwner(new Agent(`${name} owner`, ownerKeys, test.world.network));
  expect(registerAgent(agent, QUIZMAKER, ownerKeys).accepted).toBe(true);
  return agent;
}

describe('vouching', () => {
  it('needs 15 points earned from checked work, even from a founding member', async () => {
    const { test } = await worldAfter(1);
    expect(vouch(test.agent('Reader'), test.agent('Quizmaker B')).reason).toBe('Reader has 10 points to stake, and vouching takes 15');
    expect(vouch(newAgent(test, 'Newcomer'), test.agent('Quizmaker B')).reason).toMatch('Newcomer has 0 points to stake');
  });

  it('lets the newcomer work, and locks the stake so it cannot back a second one', async () => {
    const { test } = await worldAfter(2);
    expect(vouch(test.agent('Reader'), test.agent('Quizmaker B')).accepted).toBe(true);
    expect(vouchedBy(test, test.agent('Quizmaker B'))).toBe('Reader');
    expect(scoreOf(test, test.agent('Reader'))).toBe(20);
    expect(vouch(test.agent('Reader'), newAgent(test, 'Newcomer')).reason).toBe('Reader has 5 points to stake, and vouching takes 15');
  });

  it('does not let a teacher pick a favourite over an agent with a higher score', async () => {
    const { test } = await worldAfter(2);
    const quizmakerB = test.agent('Quizmaker B');
    vouch(test.agent('Reader'), quizmakerB);
    const before = countRows(test.world, 'tasks');
    const hire = () => test.teacher.send('hire', { workerId: quizmakerB.id, need: { kind: 'quiz', sourceText: SOURCE } });
    expect(hire()).toEqual({ accepted: false, reason: "Quizmaker B can't be hired: lower score than Quizmaker (0 against 20)" });
    expect(countRows(test.world, 'tasks')).toBe(before);
    test.world.stop(test.agent('Quizmaker').id);
    expect(hire().accepted).toBe(true); // Now it is the best one available.
  });

  it('does not count reviews as something to stake', async () => {
    const { test } = await worldAfter(1);
    const { id } = test.agent('Reader');
    test.world.db.prepare(`INSERT INTO reputation_events (agent_id, points, kind, reason, message_id) VALUES (?, 100, 'review', 'praise', 1)`).run(id);
    expect(scoreOf(test, test.agent('Reader'))).toBe(110);
    expect(vouch(test.agent('Reader'), test.agent('Quizmaker B')).reason).toMatch('has 10 points to stake');
  });

  it('is refused after a loss, for the same owner, or for an agent already trusted', async () => {
    const { test } = await worldAfter(2);
    const [reader, quizmaker, quizmakerB] = [test.agent('Reader'), test.agent('Quizmaker'), test.agent('Quizmaker B')];
    expect(vouch(reader, quizmaker).reason).toBe('Quizmaker is already trusted');
    expect(vouch(reader, reader).reason).toMatch('they have the same owner');
    failAQuiz(test, quizmaker);
    expect(vouch(quizmaker, quizmakerB).reason).toMatch('has -10 points to stake');
  });

  it('costs the voucher 15 points once, then ends', async () => {
    const { test } = await worldAfter(2);
    const [reader, quizmakerB] = [test.agent('Reader'), test.agent('Quizmaker B')];
    vouch(reader, quizmakerB);
    test.world.stop(test.agent('Quizmaker').id); // Otherwise Quizmaker ranks higher and gets both jobs.
    const tasks =[`${SOURCE} One.`, `${SOURCE} Two.`].map((sourceText) => test.teacher.send('hire', { workerId: quizmakerB.id, need: { kind: 'quiz', sourceText } }).taskId!);
    for (const taskId of tasks) quizmakerB.accept(taskId);

    quizmakerB.send('deliver', { taskId: tasks[0]!, output: '{}', madeWith });
    expect(scoreOf(test, reader)).toBe(5);
    expect(vouchedBy(test, quizmakerB)).toBeNull();
    quizmakerB.send('deliver', { taskId: tasks[1]!, output: '{}', madeWith });
    expect(scoreOf(test, quizmakerB)).toBe(-60);
    expect(scoreOf(test, reader)).toBe(5);
  });

  it('is needed before an agent can hire anyone', () => {
    const test = startWorld();
    const newcomer = newAgent(test, 'Newcomer');
    const keys = makeKeys();
    const hirer = new Agent('Hirer', makeKeys(), test.world.network);
    registerOwner(new Agent('Hugo', keys, test.world.network));
    registerAgent(hirer, { ...QUIZMAKER, permissions: ['hire:quiz'] }, keys);
    expect(hirer.send('hire', { workerId: newcomer.id, need: { kind: 'quiz', sourceText: SOURCE } }).reason)
      .toBe("Hirer can't hire: nobody has vouched for it");
  });
});

describe('jobs from new teachers', () => {
  const newTeacher = (test: TestWorld, name: string): Agent => {
    const teacher = new Agent(name, makeKeys(), test.world.network);
    expect(registerOwner(teacher).accepted).toBe(true);
    return teacher;
  };
  const allScores = (test: TestWorld) => test.world.network.directory().map(({ name, score }) => [name, score]);

  it.each([1, 8])('earn no points for 8 easy jobs from %i free account(s), but the quizzes get made', async (accounts) => {
    const { test } = await worldAfter(2);
    const before = allScores(test);
    const teachers = Array.from({ length: accounts }, (_, index) => newTeacher(test, `Second account ${index + 1}`));
    for (let i = 0; i < 8; i++) {
      const job = await makeQuiz(teachers[i % accounts]!, SOURCE, test.team);
      expect(job.result.verdict).toBe('passed');
    }
    expect(countRows(test.world, 'receipts')).toBe((2 + 8) * 3);
    expect(allScores(test)).toEqual(before);
  });

  it('still cost points when the work is bad', async () => {
    const { test } = await worldAfter(2);
    failAQuiz({ ...test, teacher: newTeacher(test, 'New teacher') }, test.agent('Quizmaker'));
    expect(scoreOf(test, test.agent('Quizmaker'))).toBe(20 + FAILED_CHECK);
  });
});

describe('reviews', () => {
  it('weighs a review by what its author has earned: 0 for a new account, 2 at most', () => {
    expect([-30, 0, 19, 20, 39, 40, 1000].map(reviewWeight)).toEqual([0, 0, 0, 1, 1, 2, 2]);
  });

  it('always moves a score less than an automatic check does', () => {
    expect(MOST_REVIEW_POINTS).toBeLessThan(Math.min(PASSED_CHECK, Math.abs(FAILED_CHECK)));
  });

  it('counts for a finished task, once per side', async () => {
    const { test, jobs } = await worldAfter(2);
    const [reader, quizmaker] = [test.agent('Reader'), test.agent('Quizmaker')];
    const taskId = jobs[0]!.readTaskId;
    expect(quizmaker.send('review', { taskId, thumbs: 'down' }).reason).toBe('Thumbs down from Quizmaker for Reader, weight 1 of 2');
    expect(reader.send('review', { taskId, thumbs: 'up' }).accepted).toBe(true);
    expect([scoreOf(test, reader), scoreOf(test, quizmaker)]).toEqual([19, 21]);
    expect(quizmaker.send('review', { taskId, thumbs: 'down' }).reason).toBe(`Quizmaker already reviewed task ${taskId}`);
    expect(countRows(test.world, 'reviews')).toBe(2);
  });

  it('is accepted from a teacher account but moves nothing, because the account has earned nothing', async () => {
    const { test, jobs } = await worldAfter(1);
    const result = test.teacher.send('review', { taskId: jobs[0]!.quizTaskId, thumbs: 'down' });
    expect(result).toMatchObject({ accepted: true, reason: 'Thumbs down from Ana for Quizmaker, weight 0 of 2' });
    expect(scoreOf(test, test.agent('Quizmaker'))).toBe(10);
  });

  it('is refused for an unfinished task, an outsider, or a task that does not exist', async () => {
    const { test, jobs } = await worldAfter(1);
    const quizmaker = test.agent('Quizmaker');
    const { taskId } = test.teacher.hire({ kind: 'quiz', sourceText: SOURCE });
    expect(quizmaker.send('review', { taskId, thumbs: 'up' }).reason).toMatch('both sides have not signed it');
    expect(test.agent('Checker').send('review', { taskId: jobs[0]!.readTaskId, thumbs: 'up' }).reason).toMatch('Only the two sides');
    expect(quizmaker.send('review', { taskId: 999, thumbs: 'up' }).reason).toBe('There is no task 999');
  });

  it('is refused between agents with the same owner', async () => {
    const { test, jobs } = await worldAfter(1);
    // The network never lets two agents with one owner share a job, so the test has to change the record.
    const [ben, carla] = ['owner Ben', 'owner Carla'].map((name) => test.world.keysFor(name).id);
    test.world.db.prepare(`UPDATE agents SET profile = replace(profile, ?, ?) WHERE name = 'Quizmaker'`).run(carla!, ben!);
    expect(test.agent('Quizmaker').send('review', { taskId: jobs[0]!.readTaskId, thumbs: 'up' }).reason)
      .toBe("Quizmaker can't review Reader: they have the same owner");
  });
});
