import type { Answer } from '../src/online.ts';

interface Waiting {
  resolve: (answer: Answer) => void;
  reject: (error: Error) => void;
}

let connection: Promise<WebSocket> | null = null;
let lastId = 0;
const waiting = new Map<number, Waiting>();

/**
 * Asks the online server over one connection that stays open. The server keeps this visitor's network
 * only as long as the connection lasts, so a new connection means a fresh start.
 */
export async function ask(address: string): Promise<Answer> {
  connection ??= connect();
  const socket = await connection;
  const id = ++lastId;
  const answer = await new Promise<Answer>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, address }));
  });
  if (answer.error) throw new Error(answer.error);
  return answer;
}

function connect(): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/online`);
    socket.onopen = () => resolve(socket);
    socket.onmessage = ({ data }) => {
      const answer = JSON.parse(data as string) as Answer;
      waiting.get(answer.id)?.resolve(answer);
      waiting.delete(answer.id);
    };
    socket.onclose = () => {
      connection = null; // The next question opens a new one.
      const lost = new Error('The connection was lost. Try again.');
      reject(lost);
      waiting.forEach((question) => question.reject(lost));
      waiting.clear();
    };
  });
}
