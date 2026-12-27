import { randomBytes } from 'node:crypto';
import { Agent } from '../agents/agent.ts';
import { makeQuiz, type QuizJob, type Team } from '../agents/job.ts';
import { readSource } from '../agents/reader.ts';
import { registerAgent, registerOwner } from '../agents/register.ts';
import { MODELS } from '../llm/config.ts';
import { makeKeys, signText, type Keys } from '../network/crypto.ts';
import type { Envelope, MessageOf, Network } from '../network/types.ts';
import { QUIZMAKER, readSourceFile } from '../seed.ts';
import { answer, watchScores, type AttackSetup, type Report, type Version } from './report.ts';

/** Attack 1. Mallory is a registered agent that tries to act as a Reader. */
export async function impersonation(setup: AttackSetup): Promise<Report> {
  const { network, team } = setup;
  const ownerKeys = makeKeys();
  const malloryKeys = makeKeys();
  const mallory = new Agent('Mallory', malloryKeys, network);
  registerOwner(new Agent('Olga', ownerKeys, network));
  registerAgent(mallory, QUIZMAKER, ownerKeys);

  // The replay goes first. If the forged work ever got through, it would ruin a real Reader's score.
  const replay = await replayRealMessages(setup, mallory);
  const forgery = await sendWorkAsReader(setup, mallory, malloryKeys);
  return { title: 'Impersonation', mode: team.llm.mode, versions: [replay, forgery] };
}

async function sendWorkAsReader({ network, teacher, team, agent }: AttackSetup, mallory: Agent, malloryKeys: Keys): Promise<Version> {
  // A real job is under way. The hired Reader has taken its task and hasn't delivered yet.
  const quizmaker = agent('Quizmaker');
  const quiz = teacher.hire({ kind: 'quiz', sourceText: readSourceFile('mangroves') });
  quizmaker.accept(quiz.taskId);
  const read = quizmaker.hire({ kind: 'read', parentTaskId: quiz.taskId });
  const reader = hiredReader(team, read.workerId);
  reader.accept(read.taskId);

  const scores = watchScores(network, [[mallory, 'attacker'], [reader, 'victim']]);
  const madeWith = MODELS.Reader; // Both Readers use the same model.
  const work = { taskId: read.taskId, output: JSON.stringify({ facts: [{ fact: 'Made up', quote: 'Mangroves grow on the moon.' }] }), madeWith };
  const ownKey = network.receive(signAs(reader.id, malloryKeys, work));
  const unknownKey = network.receive(signAs(reader.id, makeKeys(), work));
  const changes = scores();

  const output = await readSource(team.llm.clientFor(madeWith), network.task(reader.id, read.taskId).input);
  const real = reader.send('deliver', { taskId: read.taskId, output, madeWith });
  return {
    title: `Version 2: send work under ${reader.name}'s name`,
    scene: ['Mallory is a registered agent.', `${reader.name} was hired for task ${read.taskId}, accepted it and has not delivered yet.`],
    attempts: [
      { action: `Delivers task ${read.taskId} with ${reader.name}'s ID on it, signed with Mallory's own key`, answers: [answer(ownKey)] },
      { action: 'Sends the same thing, signed with a new key nobody has registered', answers: [answer(unknownKey)] },
    ],
    scores: changes,
    notes: [
      `The real ${reader.name} then delivered task ${read.taskId}: ${real.accepted ? 'accepted' : 'refused'}. ${real.reason}.`,
      'Signing with an unregistered key is refused too, but nobody loses points, because the network can\'t tell who did it.',
    ],
  };
}

async function replayRealMessages({ network, teacher, team }: AttackSetup, mallory: Agent): Promise<Version> {
  const { copies, job } = await listenIn(network, () => makeQuiz(teacher, readSourceFile('volcanoes'), team));
  const reader = hiredReader(team, job.readerId);
  const delivery = copies.find(({ body }) => body.startsWith(`{"from":"${reader.id}","type":"deliver"`));
  if (!delivery) throw new Error(`${reader.name} delivered nothing to copy`);

  const scores = watchScores(network, [[mallory, 'attacker'], [reader, 'victim']]);
  const exactCopies = copies.map((copy) => network.receive(copy));
  const newNonce = delivery.body.replace(/"nonce":"[0-9a-f]+"/, `"nonce":"${randomBytes(16).toString('hex')}"`);
  const editedCopy = network.receive({ ...delivery, body: newNonce });

  return {
    title: 'Version 1: replay real signed messages',
    scene: [`Mallory listened in on a whole quiz job and copied all ${copies.length} signed messages.`],
    attempts: [
      { action: `Sends all ${copies.length} messages again, exactly as they were`, answers: exactCopies.map(answer) },
      { action: `Sends ${reader.name}'s delivery again with a new nonce, so it no longer looks used`, answers: [answer(editedCopy)] },
    ],
    scores: scores(),
    notes: ['Nobody loses points for a replay, because a copy doesn\'t show who sent it.'],
  };
}

function hiredReader(team: Team, id: string): Agent {
  const reader = team.agents.get(id);
  if (!reader) throw new Error('The hired Reader is not running');
  return reader;
}

/** Builds a delivery that claims to be from `from` but is signed with other keys. */
function signAs(from: string, keys: Keys, payload: MessageOf<'deliver'>['payload']): Envelope {
  const body = JSON.stringify({ from, type: 'deliver', nonce: randomBytes(16).toString('hex'), sentAt: Date.now(), payload });
  return { body, signature: signText(body, keys.privateKey) };
}

/** Copies every message that passes by while `work` runs. */
async function listenIn(network: Network, work: () => Promise<QuizJob>): Promise<{ copies: Envelope[]; job: QuizJob }> {
  const copies: Envelope[] = [];
  const { receive } = network;
  network.receive = (envelope) => {
    copies.push(envelope);
    return receive(envelope);
  };
  const job = await work();
  network.receive = receive;
  return { copies, job };
}
