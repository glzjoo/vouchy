import type { z } from 'zod';
import { answersSchema, factsSchema, quizSchema, type CheckResult, type Facts, type OptionLetter } from './types.ts';

// The three automatic checks. Plain code, no model.

export const FACTS_NEEDED = 5;
const QUESTIONS_NEEDED = 5;
const MATCHES_NEEDED = 4;
/** Stops a Reader from passing off "" or "the" as a quote. */
const SHORTEST_QUOTE = 15;

const passed = (reason: string): CheckResult => ({ verdict: 'passed', reason, flagged: [] });
const failed = (reason: string): CheckResult => ({ verdict: 'failed', reason, flagged: [] });

/** Reads work handed in as JSON text. Returns null if it isn't in the agreed format. */
export function parseWork<T>(schema: z.ZodType<T>, output: string): T | null {
  try {
    return schema.safeParse(JSON.parse(output)).data ?? null;
  } catch {
    return null;
  }
}

/**
 * Whether a source has enough different sentences for a Reader to quote.
 * Without this, anyone could ruin an honest Reader's score by sending it an impossible job.
 */
export function hasEnoughToQuote(sourceText: string): boolean {
  const sentences = sourceText.split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim());
  const usable = new Set(sentences.filter((sentence) => sentence.length >= SHORTEST_QUOTE));
  return usable.size >= FACTS_NEEDED;
}

/** The Reader's work: at least 5 facts, each with a different, exact quote from the source. */
export function checkFacts(output: string, sourceText: string): CheckResult {
  const work = parseWork(factsSchema, output);
  if (!work) return failed('The facts are not in the agreed format');
  const quotes = new Set(work.facts.map((fact) => fact.quote));
  if (quotes.size < FACTS_NEEDED) return failed(`Only ${quotes.size} different quotes; ${FACTS_NEEDED} are needed`);
  for (const quote of quotes) {
    if (quote.length < SHORTEST_QUOTE) return failed(`This quote is too short to support a fact: "${quote}"`);
    if (!sourceText.includes(quote)) return failed(`This quote is not in the source: "${quote}"`);
  }
  return passed(`All ${quotes.size} quotes are in the source`);
}

/** The Quizmaker's work: 5 questions whose answers can be checked against the Reader's quotes. */
export function checkQuiz(output: string, facts: Facts['facts']): CheckResult {
  const work = parseWork(quizSchema, output);
  if (!work) return failed('The quiz is not in the agreed format');
  const { questions } = work;
  if (questions.length !== QUESTIONS_NEEDED) return failed(`${questions.length} questions; exactly ${QUESTIONS_NEEDED} are needed`);
  if (new Set(questions.map((q) => q.question)).size !== QUESTIONS_NEEDED) return failed('Two questions are the same');

  const quotes = new Set(facts.map((fact) => fact.quote));
  for (const [index, { options, answer, quote }] of questions.entries()) {
    const name = `Question ${index + 1}`;
    const texts = Object.values(options);
    if (new Set(texts.map((text) => text.trim().toLowerCase())).size !== 4) return failed(`${name} repeats an option`);
    if (!quotes.has(quote)) return failed(`${name} uses a quote the Reader did not supply: "${quote}"`);
    if (!containsPhrase(quote, options[answer])) {
      return failed(`${name}: the answer "${options[answer]}" is not in its quote`);
    }
    const wrongOption = texts.find((text) => text !== options[answer] && containsPhrase(quote, text));
    if (wrongOption) return failed(`${name}: the wrong option "${wrongOption}" is also in its quote`);
  }
  return passed('5 questions, and every answer is backed by its quote');
}

/** The Checker's work: 5 answers, compared with the Quizmaker's key. */
export function checkAnswers(output: string, key: OptionLetter[]): CheckResult {
  const work = parseWork(answersSchema, output);
  if (!work) return failed('The answers are not in the agreed format');
  const { answers } = work;
  if (answers.length !== key.length) return failed(`${answers.length} answers for ${key.length} questions`);

  const flagged = key.flatMap((letter, index) => (answers[index] === letter ? [] : [index + 1]));
  const matches = key.length - flagged.length;
  const noneFit = answers.filter((answer) => answer === 'none').length;
  const reason = `${matches} of ${key.length} answers match the key${noneFit > 0 ? `, and ${noneFit} say no option fits` : ''}`;
  // Below 4, code can't tell whether the quiz or the Checker is wrong, so a person decides.
  return { verdict: matches >= MATCHES_NEEDED ? 'passed' : 'needs a person', reason, flagged };
}

/** Whole words only, ignoring case, so "1" is not found in "10". */
function containsPhrase(text: string, phrase: string): boolean {
  const escaped = phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (escaped === '') return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').test(text);
}
