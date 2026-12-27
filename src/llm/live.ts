import { setTimeout as sleep } from 'node:timers/promises';
import type { ModelChoice } from '../network/types.ts';
import type { LlmClient } from './client.ts';

const TIMEOUT_MS = 60_000;
/** After a rate limit, wait as long as the provider asks, or this long if it doesn't say. */
const DEFAULT_WAIT_MS = 30_000;
/** A longer wait means a daily limit, so the error is shown straight away. */
const LONGEST_WAIT_MS = 60_000;

/** What differs from one provider to the next. Everything else about a live call is below. */
export interface Provider {
  id: ModelChoice['provider'];
  name: string;
  url: string;
  /** The name of the setting in .env that holds the key. */
  keyName: string;
  headers(apiKey: string): Record<string, string>;
  body(model: string, prompt: string, schema: object): object;
  /** Finds the answer in the reply. Throws if the answer is missing or was cut off. */
  readText(reply: unknown): string;
}

/** Tests pass their own, so they never touch the network or really wait. */
export interface LiveOptions {
  apiKey?: string | undefined;
  fetch?: typeof globalThis.fetch;
  wait?: (ms: number) => Promise<unknown>;
}

/**
 * Calls one model, one call at a time. After a rate limit it waits and tries the same model once more.
 * Any other error is thrown. There is deliberately no second model to fall back on.
 */
export function createLiveClient(provider: Provider, model: string, options: LiveOptions = {}): LlmClient {
  const { apiKey = process.env[provider.keyName], fetch = globalThis.fetch, wait = sleep } = options;
  if (!apiKey) throw new Error(`Live mode needs ${provider.keyName} in .env. The demo runs without a key in replay mode.`);
  const headers = { 'content-type': 'application/json', ...provider.headers(apiKey) };

  async function send(body: string): Promise<Response> {
    try {
      return await fetch(provider.url, { method: 'POST', headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new Error(`${provider.name} could not be reached: ${error instanceof Error ? error.message : error}`, { cause: error });
    }
  }

  async function ask(prompt: string, schema: object): Promise<string> {
    const body = JSON.stringify(provider.body(model, prompt, schema));
    let response = await send(body);

    if (response.status === 429) {
      const waitMs = Number(response.headers.get('retry-after')) * 1000 || DEFAULT_WAIT_MS;
      if (waitMs <= LONGEST_WAIT_MS) {
        console.error(`${await describe(response)}\nTrying ${model} once more in ${waitMs / 1000} seconds.`);
        await wait(waitMs);
        response = await send(body);
      }
    }
    if (!response.ok) throw new Error(await describe(response));
    return provider.readText(await response.json());
  }

  async function describe(response: Response): Promise<string> {
    return `${provider.name} answered ${response.status} for ${model}: ${(await response.text()).slice(0, 300)}`;
  }

  // The queue: each call starts only after the one before it has finished, whether or not it worked.
  let last: Promise<unknown> = Promise.resolve();
  return {
    mode: 'live',
    provider: provider.id,
    model,
    complete(prompt, schema) {
      const answer = last.then(() => ask(prompt, schema));
      last = answer.catch(() => {});
      return answer;
    },
  };
}
