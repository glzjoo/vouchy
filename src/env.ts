import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Reads .env if there is one. Replay mode works without it. */
export function loadEnv(): void {
  const file = join(import.meta.dirname, '../.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
