import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import { pressButton } from './buttons.ts';
import { chooseClients } from './llm/client.ts';
import { Stage, type DashboardState } from './stage.ts';

const MOST_BYTES = 1_000;
const question = z.object({ id: z.number(), address: z.string() });

/** The answer to one question from the page. It carries the same id, so the page knows which question it belongs to. */
export interface Answer {
  id: number;
  error?: string;
  state?: DashboardState;
}

/** The online copy. Every open page has its own connection, and every connection has its own network. */
export function serveVisitors(server: Server, replayDelayMs: number): void {
  new WebSocketServer({ server, maxPayload: MOST_BYTES }).on('connection', (socket) => serveVisitor(socket, replayDelayMs));
}

function serveVisitor(socket: WebSocket, replayDelayMs: number): void {
  // Always replay, whatever the settings say. The online copy must never call a paid AI.
  const stage = new Stage({ llm: chooseClients('replay'), replayDelayMs, dbPath: ':memory:' });

  socket.on('message', async (data) => {
    const asked = question.safeParse(readJson(String(data)));
    if (!asked.success) return socket.close(1008, 'Not a question this server knows');
    const { id, address } = asked.data;
    const answer = await answerTo(stage, address);
    socket.send(JSON.stringify({ id, ...answer } satisfies Answer));
  });
  // A message that is too big ends up here, and then the connection closes by itself.
  socket.on('error', (error) => console.error(error.message));
  socket.on('close', () => stage.close());
}

async function answerTo(stage: Stage, address: string): Promise<Omit<Answer, 'id'>> {
  try {
    await stage.ready;
    if (address === 'state') return { state: stage.state() };
    await pressButton(stage, address);
    return {};
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
