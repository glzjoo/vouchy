import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { formatReport } from '../src/attacks/report.ts';
import { chooseClients } from '../src/llm/client.ts';
import { makeKeys } from '../src/network/crypto.ts';
import { createWorld } from '../src/network/world.ts';
import { runAttack } from '../src/run-attack.ts';
import { Stage, type DashboardState } from '../src/stage.ts';
import { envelope } from './helpers.ts';

const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((close) => close()));

/** A real server on a free port, in replay mode. */
async function open(replayDelayMs = 0) {
  const stage = new Stage({ llm: chooseClients('replay'), replayDelayMs, dbPath: ':memory:' });
  const server = createApp(stage).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  closers.push(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

  const state = async () => (await (await fetch(`${url}/state`)).json()) as DashboardState;
  const post = async (path: string, body: unknown = {}, type = 'application/json') => {
    const response = await fetch(`${url}/${path}`, { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) });
    return { status: response.status, body: (await response.json()) as { error?: string; accepted?: boolean; reason?: string } };
  };
  const until = async (done: (state: DashboardState) => boolean) => {
    for (;;) {
      const now = await state();
      if (done(now)) return now;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };
  return { state, post, until, finished: () => until(({ run }) => run !== null && run.status !== 'running') };
}

const scores = ({ agents }: DashboardState) => Object.fromEntries(agents.map(({ name, score }) => [name, score]));
/** Everything a viewer reads, without times and random keys. */
const visible = (state: DashboardState) => ({
  run: state.run,
  agents: state.agents.map(({ name, score, status, events }) => ({ name, score, status, events })),
  activity: state.activity.map((item) => ({ ...item, at: 0 })),
});

describe('the dashboard server', () => {
  it('starts clean, runs the task and shows the quiz', async () => {
    const { state, post, finished } = await open();
    const start = await state();
    expect(start).toMatchObject({ mode: 'replay', run: null, activity: [] });
    expect(scores(start)).toEqual({ Reader: 20, Quizmaker: 60, Checker: 50, 'Quizmaker B': 0, 'Reader B': 40, 'Checker B': 10 });

    await post('start');
    const end = await finished();
    expect(end.run).toMatchObject({ name: 'task', status: 'finished', error: null });
    expect(end.run?.quiz?.questions).toHaveLength(5);
    expect(end.hires.map(({ kind }) => kind).sort()).toEqual(['check', 'quiz', 'read']);
    expect(end.activity.every((item) => item.kind === 'message' && item.signatureValid && item.reason)).toBe(true);
  });

  it('stops everything halfway, and the work in progress is refused', async () => {
    const { post, until, finished } = await open(60);
    await post('start');
    await until(({ agents }) => agents.some(({ name, openTask }) => name === 'Reader B' && openTask !== null));
    await post('stop-all');
    const end = await finished();
    expect(end.run).toMatchObject({ status: 'stopped', quiz: null });
    expect(end.activity[0]).toMatchObject({ sender: 'Reader B', type: 'deliver', accepted: false, reason: 'A person has stopped Reader B' });
    expect(end.activity[1]).toMatchObject({ kind: 'control', action: 'stop', agent: null });
    expect(end.agents.every(({ status }) => status === 'stopped')).toBe(true);
  });

  it('stops one agent, and the next job goes to someone else', async () => {
    const { state, post, finished } = await open();
    const checker = (await state()).agents.find(({ name }) => name === 'Checker')!;
    await post(`agents/${checker.agentId}/stop`);
    await post('start');
    const end = await finished();
    expect(end.hires.find(({ kind }) => kind === 'check')?.reason).toContain('Skipped Checker: a person has stopped it');
    expect(end.run?.status).toBe('finished');
  });

  it('keeps the message short when nobody can be hired among 40 fake accounts', async () => {
    const { state, post, finished } = await open();
    await post('attacks/fake-reviews');
    await finished();
    for (const { name, agentId } of (await state()).agents) {
      // Mallory ends the attack vouched for, so it would take the job.
      if (name.startsWith('Quizmaker') || name === 'Mallory') await post(`agents/${agentId}/stop`);
    }
    await post('start');
    const { run } = await finished();
    expect(run?.error).toMatch(/^Ana found nobody for the quiz task\. Skipped Quizmaker: .* Skipped Quizmaker B: /);
    expect(run?.error?.length).toBeLessThan(300);
  });

  it('resets to the same state, even in the middle of a job, and gives the same result again', async () => {
    const { state, post, finished } = await open(20);
    const clean = visible(await state());
    await post('start');
    const first = visible(await finished());
    await post('reset');
    expect(visible(await state())).toEqual(clean);
    await post('start');
    await post('reset');
    expect(visible(await state())).toEqual(clean);
    await post('start');
    expect(visible(await finished())).toEqual(first);
  });

  it.each(['impersonation', 'fake-reviews', 'bad-work'] as const)('runs %s with the same result as the command, even after other work', async (name) => {
    const { post, finished } = await open();
    await post('start');
    await finished();
    await post(`attacks/${name}`);
    const { run } = await finished();
    const report = await runAttack(name, createWorld({ llm: chooseClients('replay') }));
    expect(formatReport({ ...report, versions: run!.attack!.versions })).toBe(formatReport(report));
    // Useless questions with real quotes are a known failure. Everything else is blocked.
    const failed = run!.attack!.versions.filter(({ gotThrough }) => gotThrough.length > 0).map(({ title }) => title);
    expect(failed).toEqual(name === 'bad-work' ? ['Version 2, harder: real quotes with useless questions'] : []);
  });

  it('refuses a second job while one is running', async () => {
    const { post } = await open(50);
    await post('start');
    expect((await post('start')).status).toBe(409);
    expect((await post('attacks/bad-work')).status).toBe(409);
  });

  it('lets an outsider knock on the signed door, and shows the attempt', async () => {
    const { state, post } = await open();
    const keys = makeKeys();
    const good = envelope(keys, 'register-owner', { name: 'Judge', publicKey: keys.publicKey });
    expect((await post('messages', { ...good, body: good.body.replace('Judge', 'Fudge') })).status).toBe(403);
    expect((await post('messages', good)).body).toMatchObject({ accepted: true });
    expect((await post('messages', { nonsense: true })).status).toBe(403);
    expect((await state()).activity.map((item) => item.kind === 'message' && item.accepted)).toEqual([false, true, false]);
  });

  it('answers wrong requests with an error and carries on', async () => {
    const { state, post } = await open();
    expect((await post('attacks/toString')).status).toBe(404);
    expect((await post('agents/nobody/stop')).status).toBe(404);
    expect((await post('nowhere')).status).toBe(404);
    expect((await post('stop-all', {}, 'text/plain')).status).toBe(415);
    expect((await state()).agents.every(({ status }) => status === 'active')).toBe(true);
  });
});
