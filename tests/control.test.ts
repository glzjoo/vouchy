import { describe, expect, it } from 'vitest';
import { SOURCE, countRows, goodFacts, madeWith, startWorld } from './helpers.ts';

/** Ana's quiz is under way: the Quizmaker has hired a Reader, and the Reader has started. */
function readingUnderWay() {
  const test = startWorld();
  const { teacher, agent, world } = test;
  const quiz = teacher.hire({ kind: 'quiz', sourceText: SOURCE });
  agent('Quizmaker').accept(quiz.taskId);
  const read = agent('Quizmaker').hire({ kind: 'read', parentTaskId: quiz.taskId });
  agent('Reader').accept(read.taskId);
  const statusOf = (taskId: number) => world.db.prepare('SELECT status FROM tasks WHERE id = ?').get(taskId)?.status;
  const handIn = () => agent('Reader').send('deliver', { taskId: read.taskId, output: JSON.stringify(goodFacts()), madeWith });
  return { ...test, quiz, read, statusOf, handIn };
}

describe('a person\'s controls', () => {
  it('stops one agent, including the task it is doing, and leaves the others alone', () => {
    const { world, agent, read, quiz, statusOf, handIn } = readingUnderWay();
    world.stop(agent('Reader').id);
    expect(handIn()).toMatchObject({ accepted: false, reason: 'A person has stopped Reader' });
    expect(statusOf(read.taskId)).toBe('stopped');
    expect(statusOf(quiz.taskId)).toBe('accepted');
    expect(world.network.history(agent('Reader').id)).toEqual([]);
  });

  it('does not bring a stopped task back when the agent is resumed', () => {
    const { world, agent, read, handIn } = readingUnderWay();
    world.stop(agent('Reader').id);
    world.resume(agent('Reader').id);
    expect(handIn().reason).toBe(`Task ${read.taskId} can't be delivered: it is stopped`);
  });

  it('lets the job hire for that work again after a stop', () => {
    const { world, agent, quiz } = readingUnderWay();
    world.stop(agent('Reader').id);
    world.resume(agent('Reader').id);
    expect(agent('Quizmaker').hire({ kind: 'read', parentTaskId: quiz.taskId }).workerId).toBe(agent('Reader').id);
  });

  it('stops everything at once', () => {
    const { world, teacher, handIn, read, quiz, statusOf } = readingUnderWay();
    world.stopAll();
    expect(handIn().accepted).toBe(false);
    expect([statusOf(read.taskId), statusOf(quiz.taskId)]).toEqual(['stopped', 'stopped']);
    expect(() => teacher.hire({ kind: 'quiz', sourceText: SOURCE })).toThrow('found nobody');
  });

  it('logs every stop and resume', () => {
    const { world, agent } = startWorld();
    world.stop(agent('Reader').id);
    world.resume(agent('Reader').id);
    world.stopAll();
    const rows = world.db.prepare('SELECT action, agent_id FROM controls ORDER BY id').all().map((row) => ({ ...row }));
    expect(rows).toEqual([
      { action: 'stop', agent_id: agent('Reader').id },
      { action: 'resume', agent_id: agent('Reader').id },
      { action: 'stop', agent_id: null },
    ]);
  });

  it('only works on agents', () => {
    const { world, teacher } = startWorld();
    expect(() => world.stop(teacher.id)).toThrow('Only agents');
    expect(() => world.stop('nobody')).toThrow('no such member');
    expect(countRows(world, 'controls')).toBe(0);
  });
});
