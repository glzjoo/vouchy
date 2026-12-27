import { createServer } from 'node:http';
import { join } from 'node:path';
import { createServer as createVite } from 'vite';
import { createApp } from './app.ts';
import { loadEnv } from './env.ts';
import { chooseClients } from './llm/client.ts';
import { Stage } from './stage.ts';

const ROOT = join(import.meta.dirname, '..');
const REPLAY_DELAY_MS = 2_500;

loadEnv();
const port = Number(process.env.PORT ?? 3000);
const llm = chooseClients();
const stage = new Stage({
  llm,
  replayDelayMs: REPLAY_DELAY_MS,
  dbPath: join(ROOT, 'data/dashboard.db'),
  keysFolder: join(ROOT, 'data/keys'),
});
await stage.ready;

const app = createApp(stage);
const server = createServer(app);
// Vite serves the dashboard from web/ on the same port, so there is one program to start and nothing to build.
const vite = await createVite({ configFile: join(ROOT, 'web/vite.config.ts'), server: { middlewareMode: true, ws: { server } } });
app.use(vite.middlewares);

server.on('error', (error: NodeJS.ErrnoException) => {
  const inUse = error.code === 'EADDRINUSE';
  console.error(inUse ? `Port ${port} is already in use. Close the other program, or set PORT to another number.` : error);
  process.exit(1);
});
// Only this computer can reach it. There is no login.
server.listen(port, '127.0.0.1', () => {
  console.log(`Dashboard: http://localhost:${port}  (${llm.mode} mode)`);
});
