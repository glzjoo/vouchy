import type { DashboardState } from '../src/stage.ts';

export async function getState(): Promise<DashboardState> {
  return read(await fetch('/api/state'));
}

/** Presses a button on the server. The server decides whether it is allowed. */
export async function press(path: string): Promise<void> {
  await read(await fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
}

async function read<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `The server answered ${response.status}`);
  return body;
}
