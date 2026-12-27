import { randomBytes } from 'node:crypto';
import type { LlmSet } from '../src/llm/client.ts';
import { MODELS } from '../src/llm/config.ts';
import { signText, type Keys } from '../src/network/crypto.ts';
import type { Envelope, Facts } from '../src/network/types.ts';
import { createWorld, type World } from '../src/network/world.ts';
import { registerEveryone, type Seeded } from '../src/seed.ts';

export const SOURCE = [
  'The village of Alba has a tall lighthouse.',
  'Its keeper is a woman called Benita.',
  'The lamp is powered by coconut oil.',
  'Ships can see the light from Cebu.',
  'The tower was painted orange last year.',
].join(' ');
const ANSWERS = ['lighthouse', 'Benita', 'coconut', 'Cebu', 'orange'];

export function goodFacts(source = SOURCE): Facts {
  const sentences = source.match(/[^.]+\./g)!.map((sentence) => sentence.trim());
  return { facts: sentences.map((quote) => ({ fact: `In short: ${quote}`, quote })) };
}

export function goodQuiz(source = SOURCE) {
  return {
    questions: goodFacts(source).facts.slice(0, 5).map(({ quote }, index) => ({
      question: `What belongs in fact ${index + 1}?`,
      options: { A: 'granite', B: ANSWERS[index]!, C: 'Zanzibar', D: 'a red kite' },
      answer: 'B' as const,
      quote,
    })),
  };
}

export const goodAnswers = { answers: ['B', 'B', 'B', 'B', 'B'] };

/** For deliveries a test builds by hand. */
export const madeWith = MODELS.Quizmaker;

/** A stand-in for the models, for tests only. The demo uses real recordings. */
export function fakeLlm(change: Partial<Record<'read' | 'quiz' | 'check', unknown>> = {}): LlmSet & { prompts: string[] } {
  const prompts: string[] = [];
  const complete = async (prompt: string) => {
    prompts.push(prompt);
    if (prompt.startsWith('Pull')) return JSON.stringify(change.read ?? goodFacts());
    if (prompt.startsWith('Write')) return JSON.stringify(change.quiz ?? goodQuiz());
    return JSON.stringify(change.check ?? goodAnswers);
  };
  return { mode: 'replay', clientFor: (choice) => ({ ...choice, mode: 'replay', complete }), prompts };
}

export interface TestWorld extends Seeded {
  world: World;
}

export function startWorld(llm: LlmSet = fakeLlm(), clock?: () => number): TestWorld {
  const world = createWorld({ llm, ...(clock && { clock }) });
  return { world, ...registerEveryone(world) };
}

/** Builds a signed message by hand, so a test can break any part of it. */
export function envelope(keys: Keys, type: string, payload: unknown, change: Record<string, unknown> = {}): Envelope {
  const body = JSON.stringify({
    from: keys.id,
    type,
    nonce: randomBytes(16).toString('hex'),
    sentAt: Date.now(),
    payload,
    ...change,
  });
  return { body, signature: signText(body, keys.privateKey) };
}

export function countRows(world: World, table: string): number {
  return Number(world.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n);
}
