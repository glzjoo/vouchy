import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { modelLabel, type ModelChoice } from '../network/types.ts';
import type { LlmClient } from './client.ts';

export interface Recording extends ModelChoice {
  recordedAt: string;
  prompt: string;
  response: string;
}

const FIXTURES = join(import.meta.dirname, '../../fixtures');

/** Answers with real recorded responses. The same prompt always gets the same answer. */
export function createReplayClient(choice: ModelChoice, folder = FIXTURES): LlmClient {
  return {
    ...choice,
    mode: 'replay',
    async complete(prompt) {
      const recording = findRecording(choice, prompt, folder);
      if (recording) return recording.response;
      throw new Error(
        `No recording for this prompt from ${modelLabel(choice)}. Expected fixtures/${fileName(choice, prompt)}. ` +
          `If a prompt, source text or model changed, run "npm run record" with both API keys.\nPrompt starts: ${prompt.slice(0, 120)}`,
      );
    },
  };
}

/** Wraps a live client and saves each answer. Prompts already recorded are not asked again. */
export function createRecordingClient(live: LlmClient, folder = FIXTURES): LlmClient {
  const { provider, model } = live;
  return {
    provider,
    model,
    mode: 'live',
    async complete(prompt, schema) {
      const existing = findRecording(live, prompt, folder);
      if (existing) return existing.response;
      const response = await live.complete(prompt, schema);
      const recording: Recording = { provider, model, recordedAt: new Date().toISOString(), prompt, response };
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, fileName(live, prompt)), `${JSON.stringify(recording, null, 2)}\n`);
      return response;
    },
  };
}

/** A recording only counts if the same provider and model made it, so one can never stand in for another. */
function findRecording(choice: ModelChoice, prompt: string, folder: string): Recording | null {
  const path = join(folder, fileName(choice, prompt));
  if (!existsSync(path)) return null;
  const recording = JSON.parse(readFileSync(path, 'utf8')) as Recording;
  return recording.provider === choice.provider && recording.model === choice.model ? recording : null;
}

/** The model is in the name because both Checkers can get the same prompt. */
function fileName({ model }: ModelChoice, prompt: string): string {
  return `${model.split('/').at(-1)}-${createHash('sha256').update(prompt, 'utf8').digest('hex').slice(0, 16)}.json`;
}
