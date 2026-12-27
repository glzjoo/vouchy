import { describe, expect, it } from 'vitest';
import { makeQuiz } from '../src/agents/job.ts';
import { sha256 } from '../src/network/crypto.ts';
import { directory, getDecision } from '../src/network/records.ts';
import { eventsOf } from '../src/network/reputation.ts';
import { turnBad } from '../src/seed.ts';
import { countRows, fakeLlm, madeWith, SOURCE, startWorld, type TestWorld } from './helpers.ts';

const scores = ({ world }: TestWorld) => Object.fromEntries(directory(world.db).map(({ name, score }) => [name, score]));
const run = (test: TestWorld) => makeQuiz(test.teacher, SOURCE, test.team);

describe('one quiz from start to finish', () => {
  it('is made by three agents who found each other, and each earns 10 points', async () => {
    const test = startWorld();
    const job = await run(test);
    expect(job.result).toEqual({ verdict: 'passed', reason: '5 of 5 answers match the key', flagged: [] });
    expect(scores(test)).toEqual({ Reader: 10, Quizmaker: 10, Checker: 10, 'Quizmaker B': 0, 'Reader B': 0, 'Checker B': 0 });
    expect(getDecision(test.world.db, job.readTaskId).reason).toBe(
      'Chose Reader (score 0, 0 finished), the only one who can take it. Skipped Reader B: nobody has vouched for it.',
    );
    expect(countRows(test.world, 'decisions')).toBe(3);
    expect(countRows(test.world, 'receipts')).toBe(3);
  });

  it('never puts an agent name in a prompt, so any agent can use the same recordings', async () => {
    const llm = fakeLlm();
    await run(startWorld(llm));
    expect(llm.prompts).toHaveLength(3);
    for (const prompt of llm.prompts) expect(prompt).not.toMatch(/\b(Reader|Quizmaker|Checker)\b/);
  });

  it('leaves a doubtful quiz to a person, and nobody gains or loses for it', async () => {
    const test = startWorld(fakeLlm({ check: { answers: ['A', 'A', 'A', 'B', 'B'] } }));
    const job = await run(test);
    expect(job.result).toMatchObject({ verdict: 'needs a person', flagged: [1, 2, 3] });
    expect(scores(test)).toMatchObject({ Quizmaker: 0, Checker: 0 });
  });
});

describe('a second Checker', () => {
  const allA = { answers: ['A', 'A', 'A', 'A', 'A'] };
  /** Checker answers "A" to everything, and Checker B is trusted enough to be asked. */
  function lazyChecker(llm = fakeLlm()) {
    const test = startWorld(llm);
    test.world.markFounding(test.agent('Checker B').id);
    turnBad(test.world, test, 'Checker', allA);
    return test;
  }
  const checks = ({ world }: TestWorld) => world.db.prepare(`SELECT status FROM tasks WHERE kind = 'check' ORDER BY id`).all().map((row) => row.status);

  it('settles it when the first one disagrees with the key: the careless one pays, the others are paid', async () => {
    const test = lazyChecker();
    const job = await run(test);
    expect(job.result.verdict).toBe('passed');
    expect(scores(test)).toMatchObject({ Checker: -30, 'Checker B': 10, Quizmaker: 10, Reader: 10 });
    expect(checks(test)).toEqual(['failed', 'finished']);
    expect(getDecision(test.world.db, job.checkTaskId).reason).toMatch('Skipped Checker: its owner is already on this job as the Checker');
  });

  it('catches a Checker that says "none" to an honest quiz, the same way', async () => {
    const test = lazyChecker();
    turnBad(test.world, test, 'Checker', { answers: ['none', 'none', 'none', 'none', 'none'] });
    expect((await run(test)).result.verdict).toBe('passed');
    expect(scores(test)).toMatchObject({ Checker: -30, 'Checker B': 10, Quizmaker: 10 });
  });

  it('agrees that no option fits, so the quiz is not signed off and nobody gains or loses', async () => {
    const test = startWorld(fakeLlm({ check: { answers: ['none', 'none', 'none', 'none', 'none'] } }));
    test.world.markFounding(test.agent('Checker B').id);
    const job = await run(test);
    expect(job.result).toMatchObject({ verdict: 'needs a person', flagged: [1, 2, 3, 4, 5] });
    expect(scores(test)).toMatchObject({ Checker: 0, 'Checker B': 0, Quizmaker: 0 });
    expect(checks(test)).toEqual(['delivered', 'delivered']);
    expect(test.world.network.task(test.teacher.id, job.quizTaskId).status).toBe('delivered');
  });

  it('leaves it to a person when both disagree with the key, and nobody asks a third', async () => {
    const test = lazyChecker(fakeLlm({ check: allA }));
    const job = await run(test);
    expect(job.result).toMatchObject({ verdict: 'needs a person', flagged: [1, 2, 3, 4, 5] });
    expect(scores(test)).toMatchObject({ Checker: 0, 'Checker B': 0, Quizmaker: 0 });
    expect(checks(test)).toEqual(['delivered', 'delivered']);
    const need = { kind: 'check' as const, parentTaskId: job.quizTaskId };
    expect(test.agent('Reader').send('hire', { workerId: test.agent('Checker').id, need }).reason).toMatch('already has someone for this');
  });

  it('is not asked when a person has stopped it, so the first result stands', async () => {
    const test = lazyChecker();
    test.world.stop(test.agent('Checker B').id);
    expect((await run(test)).result).toMatchObject({ verdict: 'needs a person', reason: '0 of 5 answers match the key' });
    expect(scores(test)).toMatchObject({ Checker: 0, Quizmaker: 0 });
  });

  it('pays for its own rubbish, and settles nothing with it', async () => {
    const test = lazyChecker();
    turnBad(test.world, test, 'Checker B', { answers: [] });
    expect((await run(test)).result.verdict).toBe('needs a person');
    expect(scores(test)).toMatchObject({ Checker: 0, 'Checker B': -30, Quizmaker: 0 });
  });
});

describe('bad work', () => {
  it('tells the agent why its answer was refused, then costs it 30 points after three tries', async () => {
    const llm = fakeLlm({ read: { facts: [] } });
    const test = startWorld(llm);
    await expect(run(test)).rejects.toThrow('Quizmaker found nobody for the read task');
    expect(llm.prompts).toHaveLength(3);
    expect(llm.prompts[1]).toMatch('This is attempt 2. The last answer was refused: Only 0 different quotes');
    expect(scores(test).Reader).toBe(-30);
  });

  it('moves on to the next agent when the first one fails', async () => {
    const test = startWorld();
    const { world, team, teacher, agent } = test;
    world.markFounding(agent('Quizmaker B').id);
    const { taskId } = teacher.hire({ kind: 'quiz', sourceText: SOURCE });
    agent('Quizmaker').accept(taskId);
    expect(agent('Quizmaker').send('deliver', { taskId, output: '{}', madeWith }).check?.verdict).toBe('failed');

    const job = await makeQuiz(teacher, SOURCE, team);
    expect(getDecision(world.db, job.quizTaskId).chosenId).toBe(agent('Quizmaker B').id);
    expect(scores(test)).toMatchObject({ Quizmaker: -30, 'Quizmaker B': 10 });
  });
});

describe('the record adds up', () => {
  it('has every score equal to the sum of its events', async () => {
    const test = startWorld();
    await run(test);
    for (const { agentId, score } of directory(test.world.db)) {
      expect(eventsOf(test.world.db, agentId).reduce((sum, event) => sum + event.points, 0)).toBe(score);
    }
  });

  it('traces every owner, agent, task and receipt to an accepted, signed message of the right type', async () => {
    const test = startWorld();
    await run(test);
    const sources = [
      ['owners', 'message_id', 'register-owner'],
      ['agents', 'message_id', 'register-agent'],
      ['tasks', 'hire_message_id', 'hire'],
      ['receipts', 'deliver_message_id', 'deliver'],
      ['receipts', 'confirm_message_id', 'confirm'],
    ];
    for (const [table, column, type] of sources) {
      const traced = test.world.db
        .prepare(`SELECT COUNT(*) AS n FROM ${table} JOIN messages ON messages.id = ${table}.${column}
                  WHERE messages.type = ? AND accepted = 1 AND signature_valid = 1`)
        .get(type!);
      expect(countRows(test.world, table!)).toBeGreaterThan(0);
      expect(traced?.n).toBe(countRows(test.world, table!));
    }
  });

  it('stores the hash of exactly what was handed in', async () => {
    const test = startWorld();
    await run(test);
    const rows = test.world.db.prepare('SELECT output, output_hash FROM tasks JOIN receipts ON task_id = tasks.id').all();
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row.output_hash).toBe(sha256(String(row.output)));
  });
});
