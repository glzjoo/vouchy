import { describe, expect, it } from 'vitest';
import { Agent } from '../src/agents/agent.ts';
import { makeQuiz } from '../src/agents/job.ts';
import { registerAgent, registerOwner } from '../src/agents/register.ts';
import { readSource } from '../src/agents/reader.ts';
import { writeQuiz } from '../src/agents/quizmaker.ts';
import { makeKeys, signText } from '../src/network/crypto.ts';
import { QUIZMAKER } from '../src/seed.ts';
import { countRows, envelope, fakeLlm, goodQuiz, madeWith, SOURCE, startWorld, type TestWorld } from './helpers.ts';

const quizNeed = { kind: 'quiz' as const, sourceText: SOURCE };

/** Runs a job up to the point where the quiz is delivered and waiting for a Checker. */
async function quizDelivered(test: TestWorld) {
  const quiz = test.teacher.hire(quizNeed);
  const quizmaker = test.agent('Quizmaker');
  const reader = test.agent('Reader');
  quizmaker.accept(quiz.taskId);
  const read = quizmaker.hire({ kind: 'read', parentTaskId: quiz.taskId });
  reader.accept(read.taskId);
  await reader.work(read.taskId, readSource, fakeLlm());
  quizmaker.confirm(read.taskId);
  await quizmaker.work(quiz.taskId, writeQuiz, fakeLlm());
  return { quizTaskId: quiz.taskId, quizmaker, reader };
}

describe('the door checks who sent a message', () => {
  it('refuses a message if one character changed after signing', () => {
    const { world } = startWorld();
    const keys = makeKeys();
    const sent = envelope(keys, 'register-owner', { name: 'Gina', publicKey: keys.publicKey });
    const result = world.network.receive({ ...sent, body: sent.body.replace('Gina', 'Gino') });
    expect(result).toEqual({ accepted: false, reason: "The signature does not match the new member's key" });
  });

  it('refuses a message signed with someone else\'s key', () => {
    const { world, agent } = startWorld();
    const mallory = makeKeys();
    const sent = envelope(mallory, 'accept', { taskId: 1 }, { from: agent('Reader').id });
    expect(world.network.receive(sent).reason).toBe("The signature does not match Reader's key");
  });

  it('refuses an unknown sender', () => {
    const { world } = startWorld();
    expect(world.network.receive(envelope(makeKeys(), 'accept', { taskId: 1 })).reason).toBe('The sender is not registered');
  });

  it('refuses an exact copy of an accepted message', () => {
    const { world } = startWorld();
    const sent = envelope(world.keysFor('owner Ana'), 'hire', { workerId: world.keysFor('agent Quizmaker').id, need: quizNeed });
    expect(world.network.receive(sent).accepted).toBe(true);
    expect(world.network.receive(sent)).toEqual({ accepted: false, reason: 'This message was already used' });
    expect(countRows(world, 'tasks')).toBe(1);
  });

  it('does not let a forged message use up a real nonce', () => {
    const { world } = startWorld();
    const sent = envelope(world.keysFor('owner Ana'), 'hire', { workerId: world.keysFor('agent Quizmaker').id, need: quizNeed });
    expect(world.network.receive({ ...sent, signature: signText(sent.body, makeKeys().privateKey) }).accepted).toBe(false);
    expect(world.network.receive(sent).accepted).toBe(true);
  });

  it('refuses a message older than 2 minutes, or dated in the future', () => {
    const { world } = startWorld();
    const keys = makeKeys();
    for (const minutes of [-3, 3]) {
      const sentAt = Date.now() + minutes * 60_000;
      const sent = envelope(keys, 'register-owner', { name: 'Gina', publicKey: keys.publicKey }, { sentAt });
      expect(world.network.receive(sent).reason).toBe('The message was not sent within the last 2 minutes');
    }
  });

  it('refuses a copy sent 3 minutes later', () => {
    let later = 0;
    const { world } = startWorld(fakeLlm(), () => Date.now() + later);
    const sent = envelope(world.keysFor('owner Ana'), 'hire', { workerId: world.keysFor('agent Quizmaker').id, need: quizNeed });
    expect(world.network.receive(sent).accepted).toBe(true);
    later = 3 * 60_000;
    expect(world.network.receive(sent).reason).toBe('The message was not sent within the last 2 minutes');
  });

  it('refuses text that is not a message, and logs it', () => {
    const { world } = startWorld();
    const before = countRows(world, 'messages');
    expect(world.network.receive({ body: 'hello', signature: '' }).accepted).toBe(false);
    expect(countRows(world, 'messages')).toBe(before + 1);
  });
});

describe('an agent caught signing as someone else', () => {
  const score = ({ world, agent }: TestWorld, name: string) => world.network.history(agent(name).id).reduce((sum, event) => sum + event.points, 0);
  const forge = ({ world, agent }: TestWorld) =>
    envelope(world.keysFor('agent Reader B'), 'accept', { taskId: 1 }, { from: agent('Reader').id });

  it('loses 30 points, and the log shows who really signed', () => {
    const test = startWorld();
    expect(test.world.network.receive(forge(test)).reason).toBe("The signature does not match Reader's key. It was made with Reader B's key");
    expect([score(test, 'Reader B'), score(test, 'Reader')]).toEqual([-30, 0]);
    const row = test.world.db.prepare('SELECT claimed_sender, signed_by, signature_valid FROM messages ORDER BY id DESC').get();
    expect(row).toEqual({ claimed_sender: test.agent('Reader').id, signed_by: test.agent('Reader B').id, signature_valid: 0 });
  });

  it('is punished once per forged message, however often someone resends it', () => {
    const test = startWorld();
    const forged = forge(test);
    // Sending it first with a broken signature must not shield the forger either.
    test.world.network.receive({ ...forged, signature: 'x' });
    test.world.network.receive(forged);
    test.world.network.receive(forged);
    expect(score(test, 'Reader B')).toBe(-30);
    test.world.network.receive(forge(test));
    expect(score(test, 'Reader B')).toBe(-60);
  });
});

describe('registration', () => {
  it('refuses an ID that does not belong to the key', () => {
    const { world, agent } = startWorld();
    const keys = makeKeys();
    const sent = envelope(keys, 'register-owner', { name: 'Gina', publicKey: keys.publicKey }, { from: `${agent('Reader').id.slice(1)}0` });
    expect(world.network.receive(sent).reason).toBe('The ID does not belong to this key');
  });

  it("refuses an owner's signature copied from another agent", () => {
    const { world } = startWorld();
    const real = world.db.prepare(`SELECT profile, owner_signature FROM agents WHERE name = 'Reader'`).get()!;
    const keys = makeKeys();
    const sent = envelope(keys, 'register-agent', { publicKey: keys.publicKey, profile: real.profile, ownerSignature: real.owner_signature });
    expect(world.network.receive(sent).reason).toBe('The profile was signed for a different agent');
  });

  it('refuses a profile its owner did not sign', () => {
    const { world, teacher } = startWorld();
    const keys = makeKeys();
    const profile = JSON.stringify({ agentId: keys.id, ownerId: teacher.id, name: 'Mallory', description: '', skills: [], permissions: [], runsOn: madeWith });
    const sent = envelope(keys, 'register-agent', { publicKey: keys.publicKey, profile, ownerSignature: signText(profile, keys.privateKey) });
    expect(world.network.receive(sent).reason).toBe('Ana did not sign this profile');
  });

  it('refuses a name that is taken', () => {
    const { world } = startWorld();
    const keys = makeKeys();
    const sent = envelope(keys, 'register-owner', { name: 'Reader', publicKey: keys.publicKey });
    expect(world.network.receive(sent).reason).toBe('The name "Reader" is taken');
  });

  const plainOnly = 'A name can only have the letters A to Z, numbers and single spaces';
  it.each([
    ['other capitals', 'quizmaker', 'The name "quizmaker" is taken'],
    ['a space at the end', 'Quizmaker ', plainOnly],
    ['two spaces', 'Quizmaker  B', plainOnly],
    ['a Cyrillic letter', 'Quizm\u0430ker', plainOnly],
    ['a hidden character', 'Quiz\u200bmaker', plainOnly],
  ])('refuses a name that looks like another, for owners and agents: %s', (_, name, reason) => {
    const { world, teacher } = startWorld();
    const keys = makeKeys();
    expect(registerOwner(new Agent(name, keys, world.network))).toEqual({ accepted: false, reason });
    const lookalike = new Agent(name, keys, world.network);
    expect(registerAgent(lookalike, QUIZMAKER, world.keysFor(`owner ${teacher.name}`))).toEqual({ accepted: false, reason });
  });
});

describe('permissions and roles', () => {
  it('refuses a Checker that tries to hire', () => {
    const { agent } = startWorld();
    const result = agent('Checker').send('hire', { workerId: agent('Quizmaker').id, need: quizNeed });
    expect(result.reason).toBe('Checker does not have the permission "hire:quiz"');
  });

  it('refuses a Quizmaker that tries to pick its own Checker', async () => {
    const test = startWorld();
    const { quizTaskId, quizmaker } = await quizDelivered(test);
    const need = { kind: 'check' as const, parentTaskId: quizTaskId };
    expect(quizmaker.send('hire', { workerId: test.agent('Checker').id, need }).reason)
      .toBe('Quizmaker does not have the permission "hire:check"');
  });

  it('refuses a Reader that is not on the quiz', async () => {
    const test = startWorld();
    const { quizTaskId } = await quizDelivered(test);
    const need = { kind: 'check' as const, parentTaskId: quizTaskId };
    expect(test.agent('Reader B').send('hire', { workerId: test.agent('Checker').id, need }).reason)
      .toBe('Only the Reader on this quiz can hire its Checker');
  });

  it('refuses a second Checker for the same quiz', async () => {
    const test = startWorld();
    const { quizTaskId, reader } = await quizDelivered(test);
    const need = { kind: 'check' as const, parentTaskId: quizTaskId };
    reader.hire(need);
    expect(reader.send('hire', { workerId: test.agent('Checker').id, need }).reason).toMatch('already has someone for this');
  });

  it('refuses a worker that discovery would skip', () => {
    const { teacher, agent } = startWorld();
    expect(teacher.send('hire', { workerId: agent('Quizmaker B').id, need: quizNeed }).reason)
      .toBe("Quizmaker B can't be hired: nobody has vouched for it");
  });

  it("refuses to take or deliver someone else's task", () => {
    const { teacher, agent } = startWorld();
    const { taskId } = teacher.hire(quizNeed);
    expect(agent('Quizmaker B').send('accept', { taskId }).reason).toMatch('was given to someone else');
    agent('Quizmaker').accept(taskId);
    expect(agent('Quizmaker B').send('deliver', { taskId, output: '{}', madeWith }).reason).toMatch('was given to someone else');
  });

  it('refuses anything from a stopped agent, including work already in progress', () => {
    const { world, teacher, agent } = startWorld();
    const { taskId } = teacher.hire(quizNeed);
    agent('Quizmaker').accept(taskId);
    world.db.prepare(`UPDATE agents SET status = 'stopped' WHERE name = 'Quizmaker'`).run();
    expect(agent('Quizmaker').send('deliver', { taskId, output: JSON.stringify(goodQuiz()), madeWith }).reason)
      .toBe('A person has stopped Quizmaker');
  });

  it('refuses an impossible job, so a free teacher account cannot ruin the Reader', async () => {
    const { world, team, agent } = startWorld();
    const keys = makeKeys();
    const troll = new Agent('Troll', keys, world.network);
    expect(registerOwner(troll).accepted).toBe(true);
    await expect(makeQuiz(troll, 'Only one sentence is in here.', team)).rejects.toThrow('The source is too short for a quiz');
    expect(countRows(world, 'tasks')).toBe(0);
    expect(world.network.history(agent('Reader').id)).toEqual([]);
  });

  it('refuses to finish a quiz no Checker has answered', async () => {
    const test = startWorld();
    const { quizTaskId } = await quizDelivered(test);
    expect(test.teacher.send('confirm', { taskId: quizTaskId }).reason).toMatch('has not been answered by a Checker');
  });
});

describe('what a worker is shown', () => {
  it('gives the Checker the questions without the key or the quotes', async () => {
    const test = startWorld();
    const { quizTaskId, reader } = await quizDelivered(test);
    const { taskId } = reader.hire({ kind: 'check', parentTaskId: quizTaskId });
    const { input } = test.world.network.task(test.agent('Checker').id, taskId);
    expect(input.questions).toHaveLength(5);
    for (const question of input.questions!) expect(Object.keys(question)).toEqual(['question', 'options']);
    expect(Object.keys(input).sort()).toEqual(['questions', 'sourceText']);
  });

  it('does not show a task to anyone else', async () => {
    const test = startWorld();
    const { quizTaskId } = await quizDelivered(test);
    expect(() => test.world.network.task(test.agent('Checker').id, quizTaskId)).toThrow('belongs to other members');
  });
});
