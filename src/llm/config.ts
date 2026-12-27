import type { ModelChoice } from '../network/types.ts';

// Which AI each agent uses. This is the only place to change it. After a change, run "npm run record".

const GEMINI: ModelChoice = { provider: 'gemini', model: 'gemini-3.8-flash' };

/** The two Checkers use models from two other companies, so they are less likely to share the Quizmaker's mistakes. */
export const MODELS = {
  Reader: GEMINI,
  'Reader B': GEMINI,
  Quizmaker: GEMINI,
  'Quizmaker B': GEMINI,
  Checker: { provider: 'groq', model: 'openai/gpt-oss-120b' },
  'Checker B': { provider: 'groq', model: 'qwen/qwen3.8-27b' },
} satisfies Record<string, ModelChoice>;
