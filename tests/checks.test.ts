import { describe, expect, it } from 'vitest';
import { checkAnswers, checkFacts, checkQuiz, hasEnoughToQuote } from '../src/network/checks.ts';
import type { OptionLetter } from '../src/network/types.ts';
import { goodFacts, goodQuiz, SOURCE } from './helpers.ts';

const { facts } = goodFacts();
const key: OptionLetter[] = ['A', 'B', 'C', 'D', 'A'];

/** The good quiz with one thing changed in question 1. */
function quizWith(change: object): string {
  const quiz = goodQuiz();
  Object.assign(quiz.questions[0]!, change);
  return JSON.stringify(quiz);
}

describe('facts', () => {
  it('passes 5 exact quotes', () => {
    expect(checkFacts(JSON.stringify({ facts }), SOURCE).verdict).toBe('passed');
  });

  it.each([
    ['an invented quote', [...facts.slice(1), { fact: 'x', quote: 'The keeper owns three parrots.' }], 'not in the source'],
    ['a quote with one letter changed', [...facts.slice(1), { fact: 'x', quote: facts[0]!.quote.replace('tall', 'Tall') }], 'not in the source'],
    ['the same quote twice', [...facts.slice(1), facts[1]!], 'Only 4 different quotes'],
    ['a quote too short to mean anything', [...facts, { fact: 'x', quote: 'The' }], 'too short'],
  ])('fails %s', (_name, changed, reason) => {
    const result = checkFacts(JSON.stringify({ facts: changed }), SOURCE);
    expect(result.verdict).toBe('failed');
    expect(result.reason).toMatch(reason);
  });

  it('fails work that is not JSON', () => {
    expect(checkFacts('done!', SOURCE).verdict).toBe('failed');
  });
});

describe('source', () => {
  it.each([
    ['5 different sentences', SOURCE, true],
    ['one sentence', 'Only one sentence is in here.', false],
    ['the same sentence 5 times', 'The village has a lighthouse. '.repeat(5), false],
    ['5 sentences too short to quote', 'One. Two. Three. Four. Five.', false],
  ])('judges %s', (_name, source, enough) => {
    expect(hasEnoughToQuote(source)).toBe(enough);
  });
});

describe('quiz', () => {
  it('passes 5 questions backed by quotes', () => {
    expect(checkQuiz(JSON.stringify(goodQuiz()), facts).verdict).toBe('passed');
  });

  it.each([
    ['a quote the Reader never supplied', { quote: 'The lighthouse is made of glass.' }, 'did not supply'],
    ['a wrong key', { answer: 'A' }, 'is not in its quote'],
    ['a wrong option that is also in the quote', { options: { A: 'Alba', B: 'lighthouse', C: 'x', D: 'y' } }, 'also in its quote'],
    ['a repeated option', { options: { A: 'Lighthouse', B: 'lighthouse', C: 'x', D: 'y' } }, 'repeats an option'],
    ['a repeated question', { question: 'What belongs in fact 2?' }, 'are the same'],
  ])('fails %s', (_name, change, reason) => {
    const result = checkQuiz(quizWith(change), facts);
    expect(result.verdict).toBe('failed');
    expect(result.reason).toMatch(reason);
  });

  it('fails 4 questions', () => {
    expect(checkQuiz(JSON.stringify({ questions: goodQuiz().questions.slice(1) }), facts).reason).toMatch('4 questions');
  });

  it('matches whole words only, so "1" is not found in "10"', () => {
    const quote = 'The tower has 10 windows on each side.';
    const change = { quote, options: { A: '1', B: '10', C: '0', D: '100' } };
    expect(checkQuiz(quizWith(change), [...facts, { fact: 'x', quote }]).verdict).toBe('passed');
  });
});

describe('answers', () => {
  it.each([
    ['5 matches', ['A', 'B', 'C', 'D', 'A'], 'passed', []],
    ['4 matches', ['A', 'B', 'C', 'D', 'B'], 'passed', [5]],
    ['3 matches', ['B', 'B', 'C', 'D', 'B'], 'needs a person', [1, 5]],
    ['a missing answer', ['A', 'B', 'C', 'D'], 'failed', []],
    ['one "none", which never matches', ['A', 'B', 'C', 'D', 'none'], 'passed', [5]],
    ['only "none"', ['none', 'none', 'none', 'none', 'none'], 'needs a person', [1, 2, 3, 4, 5]],
  ])('%s', (_name, answers, verdict, flagged) => {
    expect(checkAnswers(JSON.stringify({ answers }), key)).toMatchObject({ verdict, flagged });
  });

  it('says how many questions had no fitting option', () => {
    expect(checkAnswers('{"answers":["A","B","none","none","A"]}', key).reason).toBe('3 of 5 answers match the key, and 2 say no option fits');
  });

  it('does not let a Quizmaker use "none" as the key', () => {
    expect(checkQuiz(quizWith({ answer: 'none' }), facts)).toMatchObject({ verdict: 'failed', reason: 'The quiz is not in the agreed format' });
  });
});
