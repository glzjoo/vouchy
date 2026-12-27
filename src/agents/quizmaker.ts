import { z } from 'zod';
import { checkQuiz } from '../network/checks.ts';
import { quizSchema } from '../network/types.ts';
import { askUntilGood, type DoWork } from './agent.ts';

/** The Quizmaker turns the Reader's facts into 5 questions, each tied to one quote. */
export const writeQuiz: DoWork = (llm, { facts = [] }) => {
  const prompt = `Write a multiple-choice quiz for school students from the facts below.

Rules:
- Exactly 5 questions, each based on a different fact.
- Each question has 4 different options, A to D, and exactly one correct answer.
- "quote" is copied character for character from the fact the question is based on.
- The correct option is a short word or phrase that appears in the quote, word for word.
- No wrong option may appear anywhere in the quote.
- Wrong options are believable but clearly wrong.
- Don't put the correct answer under the same letter every time.
- Don't give the answer away in the question.

Facts:
${JSON.stringify(facts, null, 2)}`;
  return askUntilGood(llm, prompt, z.toJSONSchema(quizSchema), (output) => checkQuiz(output, facts));
};
