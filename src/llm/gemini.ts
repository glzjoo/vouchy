import type { Provider } from './live.ts';

interface GeminiReply {
  status?: string;
  steps?: { type: string; content?: { type: string; text?: string }[] }[];
}

export const gemini: Provider = {
  id: 'gemini',
  name: 'Gemini',
  url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
  keyName: 'GEMINI_API_KEY',
  headers: (apiKey) => ({ 'x-goog-api-key': apiKey }),

  body: (model, prompt, schema) => ({
    model,
    input: prompt,
    response_format: { type: 'text', mime_type: 'application/json', schema },
    generation_config: { thinking_level: 'low' },
    store: false, // Don't keep the conversation on Google's side.
  }),

  // The answer is the text of the "model_output" step. Other steps hold the model's thinking.
  readText(reply) {
    const { status, steps = [] } = reply as GeminiReply;
    const text = steps
      .filter((step) => step.type === 'model_output')
      .flatMap((step) => step.content ?? [])
      .map((part) => part.text ?? '')
      .join('');
    if (status !== 'completed' || !text) throw new Error(`Gemini gave no complete answer (status: ${status})`);
    return text;
  },
};
