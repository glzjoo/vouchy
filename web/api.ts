import type { DashboardState } from '../src/stage.ts';
import { ask } from './online.ts';

/** True only in the copy built with "npm run build:online". */
export const ONLINE = import.meta.env.MODE === 'online';

export async function getState(): Promise<DashboardState> {
  if (ONLINE) return (await ask('state')).state!;
  return read(await fetch('/api/state'));
}

/** Presses a button on the server. The server decides whether it is allowed. */
export async function press(address: string): Promise<void> {
  if (ONLINE) await ask(address);
  else await read(await fetch(`/api/${address}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
}

async function read<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `The server answered ${response.status}`);
  return body;
}
