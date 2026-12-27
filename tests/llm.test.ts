import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeQuiz } from '../src/agents/job.ts';
import { answerQuiz } from '../src/agents/checker.ts';
import { chooseClients, clientSet } from '../src/llm/client.ts';
import { MODELS } from '../src/llm/config.ts';
import { gemini } from '../src/llm/gemini.ts';
import { groq } from '../src/llm/groq.ts';
import { createLiveClient, type LiveOptions } from '../src/llm/live.ts';
import { createRecordingClient, createReplayClient } from '../src/llm/replay.ts';
import { fakeLlm, goodAnswers, goodQuiz, SOURCE, startWorld } from './helpers.ts';

const answer = (text: string) =>
  Response.json({
    status: 'completed',
    steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text }] }],
  });

const groqAnswer = (content: string, finish_reason = 'stop') => Response.json({ choices: [{ finish_reason, message: { content } }] });
const createGeminiClient = (options: LiveOptions) => createLiveClient(gemini, 'test-model', options);
const createGroqClient = (options: LiveOptions, model = MODELS.Checker.model) => createLiveClient(groq, model, options);

describe('live calls', () => {
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  const limited = (retryAfter?: string) => new Response('slow down', { status: 429, headers: retryAfter ? { 'retry-after': retryAfter } : {} });

  it.each([
    ['as long as the provider asks', limited('7'), 7_000],
    ['30 seconds if it does not say', limited(), 30_000],
  ])('waits once after a rate limit, %s, then tries again', async (_name, first, expected) => {
    const replies = [first, answer('{"ok":true}')];
    const waits: number[] = [];
    const client = createGeminiClient({ apiKey: 'test', fetch: async () => replies.shift()!, wait: async (ms) => waits.push(ms) });
    expect(await client.complete('hi', {})).toBe('{"ok":true}');
    expect(waits).toEqual([expected]);
  });

  it.each([
    ['a second rate limit', async () => limited('7'), 2, 'Gemini answered 429 for test-model: slow down'],
    ['a daily limit, without waiting', async () => limited('3600'), 1, 'Gemini answered 429 for test-model: slow down'],
    ['a server error, without trying again', async () => new Response('broken', { status: 500 }), 1, 'Gemini answered 500 for test-model: broken'],
  ])('shows the error after %s', async (_name, reply, calls, message) => {
    const fetch = vi.fn(reply);
    await expect(createGeminiClient({ apiKey: 'test', fetch, wait: async () => {} }).complete('hi', {})).rejects.toThrow(message);
    expect(fetch).toHaveBeenCalledTimes(calls);
  });

  it('stops at once when the request itself is wrong', async () => {
    const fetch = vi.fn(async () => new Response('bad key', { status: 400 }));
    await expect(createGeminiClient({ apiKey: 'test', fetch }).complete('hi', {})).rejects.toThrow('Gemini answered 400 for test-model: bad key');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('sends one call at a time, and a failed call does not block the next', async () => {
    let running = 0;
    let most = 0;
    let calls = 0;
    const fetch = async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return ++calls === 1 ? new Response('no', { status: 400 }) : answer(`"${calls}"`);
    };
    const client = createGeminiClient({ apiKey: 'test', fetch });
    const results = await Promise.allSettled([client.complete('a', {}), client.complete('b', {}), client.complete('c', {})]);
    expect(most).toBe(1);
    expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
  });

  it('refuses to start without a key', () => {
    expect(() => createGeminiClient({ apiKey: '' })).toThrow('needs GEMINI_API_KEY');
    expect(() => createGroqClient({ apiKey: '' })).toThrow('needs GROQ_API_KEY');
  });
});

describe('the Checkers on Groq', () => {
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  it.each([
    ['openai/gpt-oss-120b', MODELS.Checker, undefined],
    ['qwen/qwen3.8-27b', MODELS['Checker B'], 'hidden'],
  ])('%s gets all 5 questions in one call, with a strict schema', async (name, { model }, reasoningFormat) => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    const fetch = async (url: unknown, init?: RequestInit) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return groqAnswer(JSON.stringify(goodAnswers));
    };
    const questions = goodQuiz().questions.map(({ question, options }) => ({ question, options }));
    const output = await answerQuiz(createGroqClient({ apiKey: 'test', fetch }, model), { sourceText: SOURCE, questions });

    expect(JSON.parse(output)).toEqual(goodAnswers);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(sent[0]!.body.model).toBe(name);
    expect(sent[0]!.body.reasoning_format).toBe(reasoningFormat);
    for (const { question } of questions) expect(JSON.stringify(sent[0]!.body.messages)).toContain(question);
    const { json_schema: format } = sent[0]!.body.response_format as { json_schema: { strict: boolean; schema: Record<string, unknown> } };
    expect(format.strict).toBe(true);
    expect(format.schema).toMatchObject({ required: ['answers'], additionalProperties: false });
    expect(format.schema).not.toHaveProperty('$schema');
  });

  it('is asked again when its answers do not fit, like any other model', async () => {
    const replies = [groqAnswer('{"answers":["A"]}'), groqAnswer(JSON.stringify(goodAnswers))];
    const questions = goodQuiz().questions.map(({ question, options }) => ({ question, options }));
    const output = await answerQuiz(createGroqClient({ apiKey: 'test', fetch: async () => replies.shift()! }), { sourceText: SOURCE, questions });
    expect(JSON.parse(output)).toEqual(goodAnswers);
  });

  it('refuses an answer that was cut off', async () => {
    const client = createGroqClient({ apiKey: 'test', fetch: async () => groqAnswer('{"answers":', 'length') });
    await expect(client.complete('hi', {})).rejects.toThrow('Groq gave no complete answer (finish_reason: length)');
  });

  it.each([
    ['its limit is reached', async () => new Response('limit reached', { status: 429 }), 'Groq answered 429 for openai/gpt-oss-120b: limit reached'],
    ['it is unreachable', async () => { throw new Error('offline'); }, 'Groq could not be reached: offline'],
  ])('stops the job with the Groq error when %s, and never asks another model instead', async (_name, fetch, message) => {
    const honest = fakeLlm();
    const asked: string[] = [];
    const llm = clientSet('live', (choice) => {
      const client = choice.provider === 'groq' ? createGroqClient({ apiKey: 'test', fetch, wait: async () => {} }, choice.model) : honest.clientFor(choice);
      return { ...client, complete: (prompt, schema) => (asked.push(choice.model), client.complete(prompt, schema)) };
    });
    const test = startWorld(llm);
    await expect(makeQuiz(test.teacher, SOURCE, test.team)).rejects.toThrow(message);
    expect(asked).toEqual([MODELS.Reader.model, MODELS.Quizmaker.model, MODELS.Checker.model]);
    expect(test.world.network.history(test.agent('Checker').id)).toEqual([]);
  });
});

it('shows the provider and model on the profile and in the log', async () => {
  const test = startWorld();
  await makeQuiz(test.teacher, SOURCE, test.team);
  expect(Object.fromEntries(test.world.network.directory().map(({ name, runsOn }) => [name, runsOn]))).toEqual(MODELS);
  const log = test.world.db.prepare(`SELECT reason FROM messages WHERE type = 'deliver' ORDER BY id`).all().map((row) => String(row.reason));
  expect(log.map((reason) => reason.split('It says it used ')[1])).toEqual([
    'gemini-3.8-flash (gemini)', 'gemini-3.8-flash (gemini)', 'openai/gpt-oss-120b (groq)',
  ]);
});

describe('recordings', () => {
  let folder: string;
  beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), 'vouchy-'))));
  afterEach(() => rmSync(folder, { recursive: true }));

  it('replays exactly what was recorded, and asks for each prompt only once', async () => {
    const live = fakeLlm();
    const recorder = createRecordingClient(live.clientFor(MODELS.Reader), folder);
    const first = await recorder.complete('Pull facts', {});
    await recorder.complete('Pull facts', {});
    expect(live.prompts).toHaveLength(1);
    expect(readdirSync(folder)).toHaveLength(1);
    expect(await createReplayClient(MODELS.Reader, folder).complete('Pull facts', {})).toBe(first);
  });

  it('never replays an answer from another provider or model', async () => {
    await createRecordingClient(fakeLlm().clientFor(MODELS.Reader), folder).complete('Pull facts', {});
    for (const choice of [MODELS.Checker, { ...MODELS.Reader, model: 'another-model' }]) {
      await expect(createReplayClient(choice, folder).complete('Pull facts', {})).rejects.toThrow(`from ${choice.model} (${choice.provider})`);
    }
  });

  it('keeps the two Checkers apart, even when they get the same prompt', async () => {
    for (const [choice, check] of [[MODELS.Checker, 'first'], [MODELS['Checker B'], 'second']] as const) {
      await createRecordingClient(fakeLlm({ check }).clientFor(choice), folder).complete('Answer', {});
    }
    expect(await createReplayClient(MODELS.Checker, folder).complete('Answer', {})).toBe('"first"');
    expect(await createReplayClient(MODELS['Checker B'], folder).complete('Answer', {})).toBe('"second"');
  });

  it('stops with a clear message when there is no recording', async () => {
    await expect(createReplayClient(MODELS.Reader, folder).complete('new', {})).rejects.toThrow('No recording for this prompt');
  });
});

it('uses replay unless live is asked for, even when there are keys', () => {
  vi.stubEnv('GEMINI_API_KEY', 'test');
  vi.stubEnv('GROQ_API_KEY', 'test');
  vi.stubEnv('LLM_MODE', undefined);
  expect(chooseClients().mode).toBe('replay');
  expect(chooseClients('live').mode).toBe('live');
  expect(() => chooseClients('liev')).toThrow('must be "live" or "replay"');
  vi.unstubAllEnvs();
});
