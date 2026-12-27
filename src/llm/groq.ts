import type { Provider } from './live.ts';

interface GroqReply {
  choices?: { finish_reason?: string; message?: { content?: string | null } }[];
}

/**
 * Our Groq plan lets Qwen write 1,000 tokens a minute, and counts this maximum before it starts.
 * Five answers need about 350. An answer that hits the maximum is an error (see readText).
 */
const MOST_OUTPUT_TOKENS = 900;

export const groq: Provider = {
  id: 'groq',
  name: 'Groq',
  url: 'https://api.groq.com/openai/v1/chat/completions',
  keyName: 'GROQ_API_KEY',
  headers: (apiKey) => ({ authorization: `Bearer ${apiKey}` }),

  body(model, prompt, schema) {
    // Zod adds a "$schema" label. Groq's docs don't list it as allowed in strict mode, so it is left out.
    const plainSchema = { ...schema, $schema: undefined };
    return {
      model,
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: plainSchema } },
      reasoning_effort: 'low',
      max_completion_tokens: MOST_OUTPUT_TOKENS,
      // Qwen refuses JSON output unless its thinking is hidden. GPT-OSS doesn't accept this setting.
      ...(model.startsWith('qwen/') && { reasoning_format: 'hidden' }),
    };
  },

  readText(reply) {
    const choice = (reply as GroqReply).choices?.[0];
    const text = choice?.message?.content;
    if (choice?.finish_reason !== 'stop' || !text) {
      throw new Error(`Groq gave no complete answer (finish_reason: ${choice?.finish_reason})`);
    }
    return text;
  },
};
