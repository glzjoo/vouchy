import { describe, expect, it } from 'vitest';
import { makeQuiz } from '../src/agents/job.ts';
import { chooseClients } from '../src/llm/client.ts';
import { directory, getDecision } from '../src/network/records.ts';
import { eventsOf } from '../src/network/reputation.ts';
import { quizWithBadReader, readSourceFile, runPastQuizzes, SOURCES } from '../src/seed.ts';
import { startWorld, type TestWorld } from './helpers.ts';

// These use the real recordings. If a prompt, source text or model changes, they fail until "npm run record" is run again.

const mangroves = readSourceFile('mangroves');
const scores = ({ world }: TestWorld) => Object.fromEntries(directory(world.db).map(({ name, score }) => [name, score]));

async function startDemo(): Promise<TestWorld> {
  const test = startWorld(chooseClients('replay'));
  await runPastQuizzes(test);
  return test;
}

describe('starting track records', () => {
  it('differ, and every point comes from a finished task that passed its check', async () => {
    const test = await startDemo();
    expect(scores(test)).toEqual({ Reader: 20, Quizmaker: 60, Checker: 50, 'Quizmaker B': 0, 'Reader B': 40, 'Checker B': 10 });
    for (const { agentId, score, finishedTasks } of directory(test.world.db)) {
      const events = eventsOf(test.world.db, agentId);
      expect(score).toBe(finishedTasks * 10);
      for (const { kind, taskId } of events) {
        expect(kind).toBe('check');
        expect(test.world.db.prepare('SELECT status FROM tasks WHERE id = ?').get(taskId)?.status).toBe('finished');
      }
    }
  });
});

describe('the demo', () => {
  it('part 1: finishes a quiz, with a real choice at every step', async () => {
    const test = await startDemo();
    const job = await makeQuiz(test.teacher, mangroves, test.team);
    expect(job.result.verdict).toBe('passed');
    const choices = [job.quizTaskId, job.readTaskId, job.checkTaskId].map((id) => getDecision(test.world.db, id).candidates);
    expect(choices.map((candidates) => candidates.map(({ name, score, reason }) => [name, score, reason]))).toEqual([
      [['Quizmaker', 60, 'highest score'], ['Quizmaker B', 0, 'lower score than Quizmaker (0 against 60)']],
      [['Reader B', 40, 'highest score'], ['Reader', 20, 'lower score than Reader B (20 against 40)']],
      [['Checker', 50, 'highest score'], ['Checker B', 10, 'lower score than Checker (10 against 50)']],
    ]);
  });

  it('part 2: bad work costs Reader B and its voucher, and the same task goes to someone else', async () => {
    const test = await startDemo();
    const { job, badTaskId } = await quizWithBadReader(test.world, test, mangroves);
    expect(getDecision(test.world.db, badTaskId).chosenId).toBe(test.agent('Reader B').id);
    expect(job.readerId).toBe(test.agent('Reader').id);
    expect(job.result.verdict).toBe('passed');
    expect(getDecision(test.world.db, job.readTaskId).candidates.find(({ name }) => name === 'Reader B')!.reason)
      .toBe('its voucher lost its stake on it; it already failed this task');
    // The Quizmaker loses its stake of 15, then earns 10 for the quiz.
    expect(scores(test)).toMatchObject({ 'Reader B': 10, Quizmaker: 55, Reader: 30 });

    // A later quiz is a new task that Reader B never failed. The lost trust alone rules it out.
    const later = await makeQuiz(test.teacher, mangroves, test.team);
    expect(getDecision(test.world.db, later.readTaskId).candidates.find(({ name }) => name === 'Reader B')!.reason)
      .toBe('its voucher lost its stake on it');
  });

  it.each(['Reader', 'Reader B', 'Quizmaker', 'Quizmaker B', 'Checker', 'Checker B'])('has recordings that let others replace %s, on every text', async (name) => {
    const test = await startDemo();
    test.world.stop(test.agent(name).id);
    for (const source of SOURCES) {
      expect((await makeQuiz(test.teacher, readSourceFile(source), test.team)).result.verdict).toBe('passed');
    }
  });
});
