import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { formatReport } from '../src/attacks/report.ts';
import { chooseClients } from '../src/llm/client.ts';
import { createWorld } from '../src/network/world.ts';
import { serveVisitors, type Answer } from '../src/online.ts';
import { runAttack } from '../src/run-attack.ts';

const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((close) => close()));

/** A real online server on a free port. Returns a function that opens the page once more. */
async function open(replayDelayMs = 0) {
  const server = createServer();
  serveVisitors(server, replayDelayMs);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closers.push(() => server.close());

  return async function visit() {
    const socket = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}`);
    await new Promise((resolve) => socket.once('open', resolve));
    closers.push(() => socket.terminate());
    const closed = new Promise<number>((resolve) => socket.once('close', resolve));

    let lastId = 0;
    const ask = (address: string) => new Promise<Answer>((resolve) => {
      const id = ++lastId;
      const listen = (data: unknown) => {
        const answer = JSON.parse(String(data)) as Answer;
        if (answer.id !== id) return;
        socket.off('message', listen);
        resolve(answer);
      };
      socket.on('message', listen);
      socket.send(JSON.stringify({ id, address }));
    });
    const state = async () => (await ask('state')).state!;
    const finished = async () => {
      for (;;) {
        const now = await state();
        if (now.run && now.run.status !== 'running') return now;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    };
    return { socket, ask, state, finished, closed };
  };
}

describe('the online copy', () => {
  it('gives every visitor a separate network', async () => {
    const visit = await open(20);
    const [ana, ben] = await Promise.all([visit(), visit()]);
    const before = await ben.state();

    await ana.ask('attacks/impersonation');
    await ana.finished();
    await ana.ask('start');
    await ana.ask('stop-all');
    expect((await ana.finished()).run?.status).toBe('stopped');

    expect(await ben.state()).toEqual(before);
    await ben.ask('start');
    expect((await ben.finished()).run).toMatchObject({ name: 'task', status: 'finished' });
  });

  it('always replays, even if the settings ask for live answers', async () => {
    process.env.LLM_MODE = 'live';
    closers.push(() => { delete process.env.LLM_MODE; });
    const { state } = await (await open())();
    expect((await state()).mode).toBe('replay');
  });

  it.each(['impersonation', 'fake-reviews', 'bad-work'] as const)('runs %s with the same result as the command', async (name) => {
    const { ask, finished } = await (await open())();
    await ask(`attacks/${name}`);
    const { run } = await finished();
    const report = await runAttack(name, createWorld({ llm: chooseClients('replay') }));
    expect(formatReport({ ...report, versions: run!.attack!.versions })).toBe(formatReport(report));
  });

  it('carries on for others when a visitor leaves in the middle of a job, and starts them fresh when they return', async () => {
    const visit = await open(20);
    const [leaver, stayer] = await Promise.all([visit(), visit()]);
    await leaver.ask('start');
    leaver.socket.terminate();
    await stayer.ask('start');
    expect((await stayer.finished()).run?.status).toBe('finished');
    expect(await (await visit()).state()).toMatchObject({ run: null, activity: [] });
  });

  it('answers a button that does not exist with an error', async () => {
    const { ask } = await (await open())();
    for (const address of ['nowhere', 'attacks/toString', 'agents/nobody/stop', 'messages']) {
      expect((await ask(address)).error).toBeTruthy();
    }
  });

  it.each([['nonsense', 1008], ['x'.repeat(2_000), 1009]])('closes the connection after a message it cannot read', async (message, code) => {
    const visit = await open();
    const [bad, good] = await Promise.all([visit(), visit()]);
    bad.socket.send(message);
    expect(await bad.closed).toBe(code);
    expect((await good.state()).run).toBeNull();
  });
});
