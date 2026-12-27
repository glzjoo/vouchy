import { modelLabel, type ModelChoice } from '../network/types.ts';
import { MODELS } from './config.ts';
import { gemini } from './gemini.ts';
import { groq } from './groq.ts';
import { createLiveClient } from './live.ts';
import { createRecordingClient, createReplayClient } from './replay.ts';

export type Mode = 'live' | 'replay';

/** Every model call in the project goes through this. */
export interface LlmClient extends ModelChoice {
  mode: Mode;
  /** Returns JSON text shaped like `schema`. */
  complete(prompt: string, schema: object): Promise<string>;
}

/** Hands out the client for whichever model an agent runs on. */
export interface LlmSet {
  mode: Mode;
  clientFor(choice: ModelChoice): LlmClient;
}

const PROVIDERS = { gemini, groq };
const live = ({ provider, model }: ModelChoice) => createLiveClient(PROVIDERS[provider], model);

/** Replay unless LLM_MODE says live. Having an API key is never enough to switch it on. */
export function chooseClients(mode = process.env.LLM_MODE ?? 'replay'): LlmSet {
  if (mode === 'replay') return clientSet(mode, (choice) => createReplayClient(choice));
  if (mode === 'live') return clientSet(mode, live);
  throw new Error(`LLM_MODE must be "live" or "replay", not "${mode}"`);
}

/** Live clients that also save each answer in fixtures/. */
export function recordingClients(): LlmSet {
  return clientSet('live', (choice) => createRecordingClient(live(choice)));
}

/** Agents on the same model share one client, and so wait in the same queue. */
export function clientSet(mode: Mode, create: (choice: ModelChoice) => LlmClient): LlmSet {
  const clients = new Map<string, LlmClient>();
  const clientFor = (choice: ModelChoice) => {
    const client = clients.get(modelLabel(choice)) ?? create(choice);
    clients.set(modelLabel(choice), client);
    return client;
  };
  // Create them all now, so a missing key is reported before any work starts.
  Object.values(MODELS).forEach(clientFor);
  return { mode, clientFor };
}
